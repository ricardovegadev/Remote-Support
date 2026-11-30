import type { SupabaseClient } from '@supabase/supabase-js';

export type PaymentProvider = 'stripe' | 'paypal' | 'sandbox';
export type PaymentLedgerStatus = 'paid' | 'refunded' | 'disputed';
export type CommissionPercent = 65 | 75 | 80 | 85;

export interface PaymentSplit {
  amountUsd: number;
  commissionPercent: CommissionPercent;
  technicianPayoutUsd: number;
  platformFeeUsd: number;
}

/**
 * Resolves the technician commission percentage (65/75/80/85%) from monthly
 * resolved+paid ticket count, matching the SQL constraint on `public.payments`.
 */
export function getCommissionPercentForMonthlyCount(
  monthlyResolvedCount: number
): CommissionPercent {
  const safeCount = Number.isFinite(monthlyResolvedCount)
    ? Math.max(0, Math.floor(monthlyResolvedCount))
    : 0;
  if (safeCount >= 251) return 85;
  if (safeCount >= 101) return 80;
  if (safeCount >= 26) return 75;
  return 65;
}

/**
 * Computes deterministic 2-decimal USD payout and platform fee split such that
 * `technicianPayoutUsd + platformFeeUsd === amountUsd`.
 */
export function calculatePaymentSplit(
  rawAmountUsd: number,
  commissionPercent: CommissionPercent
): PaymentSplit {
  const safeAmount =
    Number.isFinite(rawAmountUsd) && rawAmountUsd >= 0
      ? Number(rawAmountUsd.toFixed(2))
      : 0;
  const technicianPayoutUsd = Number(
    ((safeAmount * commissionPercent) / 100).toFixed(2)
  );
  const platformFeeUsd = Number((safeAmount - technicianPayoutUsd).toFixed(2));
  return {
    amountUsd: safeAmount,
    commissionPercent,
    technicianPayoutUsd,
    platformFeeUsd,
  };
}

/**
 * Queries the technician's resolved+paid count for the current UTC month to
 * determine their active commission tier. Defaults to 65% when unassigned.
 */
export async function resolveTechnicianCommissionPercent(
  supabase: SupabaseClient,
  technicianId: string | null
): Promise<CommissionPercent> {
  if (!technicianId) return 65;

  const now = new Date();
  const monthStartIso = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0)
  ).toISOString();

  const { count, error } = await supabase
    .from('tickets')
    .select('id', { count: 'exact', head: true })
    .eq('assigned_technician_id', technicianId)
    .eq('status', 'resolved')
    .eq('payment_status', 'paid')
    .gte('resolved_at', monthStartIso);

  if (error || typeof count !== 'number') {
    return 65;
  }
  return getCommissionPercentForMonthlyCount(count);
}

/**
 * Inserts an immutable payment record into `public.payments` idempotently
 * using the `(provider, provider_reference)` unique constraint.
 */
export async function recordPaymentLedgerEntry(
  supabase: SupabaseClient,
  params: {
    organizationId: string;
    ticketId: string;
    technicianId: string | null;
    provider: PaymentProvider;
    providerReference: string;
    amountUsd: number;
  }
): Promise<void> {
  const commissionPercent = await resolveTechnicianCommissionPercent(
    supabase,
    params.technicianId
  );
  const split = calculatePaymentSplit(params.amountUsd, commissionPercent);

  const { error } = await supabase.from('payments').upsert(
    {
      organization_id: params.organizationId,
      ticket_id: params.ticketId,
      technician_id: params.technicianId,
      provider: params.provider,
      provider_reference: params.providerReference,
      amount_usd: split.amountUsd,
      commission_percent: split.commissionPercent,
      technician_payout_usd: split.technicianPayoutUsd,
      platform_fee_usd: split.platformFeeUsd,
      status: 'paid',
    },
    {
      onConflict: 'provider,provider_reference',
      ignoreDuplicates: true,
    }
  );

  if (error) {
    console.error('[payments-ledger] Failed to record payment:', error.message);
  }
}

/**
 * Updates `public.payments.status` (e.g. 'refunded' or 'disputed') by
 * provider reference or ticket ID.
 */
export async function updatePaymentLedgerStatus(
  supabase: SupabaseClient,
  params: {
    status: Extract<PaymentLedgerStatus, 'refunded' | 'disputed'>;
    provider?: PaymentProvider;
    providerReference?: string | null;
    ticketId?: string | null;
    ticketCode?: string | null;
  }
): Promise<void> {
  if (params.provider && params.providerReference) {
    const { error } = await supabase
      .from('payments')
      .update({ status: params.status })
      .eq('provider', params.provider)
      .eq('provider_reference', params.providerReference);
    if (error) {
      console.error('[payments-ledger] Failed to update status by reference:', error.message);
    }
    return;
  }

  let targetTicketId = params.ticketId ?? null;
  if (!targetTicketId && params.ticketCode) {
    const { data } = await supabase
      .from('tickets')
      .select('id')
      .eq('ticket_code', params.ticketCode)
      .maybeSingle();
    targetTicketId = (data?.id as string | undefined) ?? null;
  }

  if (!targetTicketId) return;

  const { error } = await supabase
    .from('payments')
    .update({ status: params.status })
    .eq('ticket_id', targetTicketId)
    .eq('status', 'paid');

  if (error) {
    console.error('[payments-ledger] Failed to update status by ticket:', error.message);
  }
}
