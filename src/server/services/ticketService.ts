import { randomUUID } from 'node:crypto';
import {
  buildServerBusinessConfig,
  computeNetCommissionBreakdown,
  getConfiguredCommissionTier,
  getConfiguredTierPriceUsd,
} from '../../config/businessConfig.ts';
import type {
  DiagnosticSnapshot,
  HardwareDiagnosisReport,
  PriceAdjustmentProposal,
} from '../../types/support.ts';
import { getSupabaseAdmin, isProduction } from '../core/config.ts';

export type PayableTicket = {
  id: string;
  organization_id: string;
  organization_name: string;
  ticket_code: string;
  category: string;
  os_type: string;
  client_name: string;
  client_email: string;
  client_birth_date: string | null;
  is_adult_verified: boolean;
  terms_accepted_at: string | null;
  terms_version: string | null;
  marketing_opt_in: boolean;
  client_session_token: string;
  service_tier: string;
  billing_mode: 'one_time' | 'pyme_monthly';
  subscription_status: 'none' | 'active' | 'past_due' | 'canceled';
  priority: 'high' | 'medium' | 'low';
  problem_description: string;
  ai_diagnosis: unknown;
  ai_diagnosis_summary: string | null;
  human_reviewed_at?: string | null;
  human_reviewed_by?: string | null;
  payment_status: 'pending' | 'authorized' | 'paid' | 'voided' | 'refunded';
  payment_gateway?: 'stripe' | 'google_pay' | 'paypal' | 'sandbox' | null;
  payment_authorization_id?: string | null;
  authorized_at?: string | null;
  payment_authorization_expires_at?: string | null;
  status:
    | 'waiting_payment'
    | 'ready_to_connect'
    | 'in_progress'
    | 'reconnecting_standby'
    | 'paused_disconnected'
    | 'paused_connection_lost'
    | 'pending_client_confirmation'
    | 'resolved'
    | 'closed_hardware_fault'
    | 'closed_partial'
    | 'refunded';
  payment_reference: string | null;
  paid_at: string | null;
  auto_capture_at?: string | null;
  stripe_subscription_id: string | null;
  assigned_to: string | null;
  assigned_technician_id: string | null;
  assigned_technician_name: string | null;
  assigned_technician_specialty: string | null;
  claimed_at?: string | null;
  rustdesk_id: string | null;
  agent_type: 'temporary' | 'installed';
  agent_downloaded: boolean;
  consent_accepted: boolean;
  consent_accepted_at: string | null;
  anonymized_at: string | null;
  client_rating?: number | null;
  client_feedback?: string | null;
  client_confirmed_at?: string | null;
  resolution_outcome?: 'resolved' | 'software_unresolved' | 'hardware_fault' | 'client_absent' | null;
  dispute_reason?: string | null;
  disputed_at?: string | null;
  resolution_notes?: string | null;
  price_adjustment_proposal?: PriceAdjustmentProposal | null;
  hardware_diagnosis_report?: HardwareDiagnosisReport | null;
  paused_at?: string | null;
  reconnect_expires_at?: string | null;
  pause_reason?: string | null;
  disconnected_at?: string | null;
  reconnection_deadline_at?: string | null;
  recovery_email_sent_at?: string | null;
  recovery_token?: string | null;
  reconnection_attempts?: number;
  diagnostic_snapshot?: DiagnosticSnapshot | null;
  dispatch_notified_at?: string | null;
  dispatch_reminder_sent_at?: string | null;
  dispatch_expired_at?: string | null;
  retried_from_ticket_id?: string | null;
  client_first_heartbeat_at?: string | null;
  client_last_heartbeat_at?: string | null;
  technician_first_heartbeat_at?: string | null;
  technician_last_heartbeat_at?: string | null;
  closure_evidence_verified_at?: string | null;
  no_show_marked_at?: string | null;
  no_show_marked_by?: string | null;
  no_show_reason?: string | null;
  client_no_show_count?: number;
  is_repeat_no_show?: boolean;
  auto_captured_at?: string | null;
  payout_available_at?: string | null;
  created_at: string;
};

export const clientHeartbeatRegistry = new Map<
  string,
  {
    ticketCode: string;
    ticketId: string;
    lastClientHeartbeatMs: number;
    lastTechnicianHeartbeatMs?: number;
  }
>();

export const sandboxTickets = new Map<string, PayableTicket>();
export const sandboxMessages = new Map<
  string,
  Array<{ id: string; ticket_id: string; sender_role: string; message: string; created_at: string }>
>();
export const sandboxPayments = new Map<
  string,
  {
    id: string;
    organization_id: string;
    ticket_id: string;
    technician_id: string | null;
    provider: 'stripe' | 'paypal' | 'sandbox';
    provider_reference: string;
    amount_usd: number;
    commission_percent: number;
    technician_payout_usd: number;
    platform_fee_usd: number;
    status: 'paid' | 'refunded' | 'disputed';
    created_at: string;
  }
>();
export const sandboxAuditLogs: Array<{
  id: string;
  organization_id: string;
  actor_type: string;
  actor_label: string;
  action: string;
  target_ref: string;
  created_at: string;
}> = [];
export const sandboxNoShowRecords = new Map<
  string,
  {
    id: string;
    client_email: string;
    organization_id: string | null;
    ticket_id: string;
    ticket_code: string;
    marked_by: string | null;
    reason: string | null;
    created_at: string;
  }
>();
export const sandboxPayouts = new Map<
  string,
  {
    id: string;
    organization_id: string;
    ticket_id: string;
    technician_id: string;
    payment_gateway: string;
    gross_amount_usd: number;
    gateway_fee_usd: number;
    net_amount_usd: number;
    commission_percent: number;
    payout_amount_usd: number;
    platform_net_usd: number;
    status: 'pending' | 'scheduled' | 'paid' | 'paid_out' | 'reversed' | 'cancelled';
    available_at: string;
    created_at: string;
  }
>();

export function findSandboxTicketById(ticketId: string): PayableTicket | null {
  for (const ticket of sandboxTickets.values()) {
    if (ticket.id === ticketId) return ticket;
  }
  return null;
}

export async function loadPayableTicket(ticketCode: string): Promise<PayableTicket | null> {
  const cleanCode = ticketCode.trim().toUpperCase();
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    if (isProduction) return null;
    return sandboxTickets.get(cleanCode) ?? null;
  }
  const baseCols =
    'id,organization_id,organization_name,ticket_code,category,os_type,client_name,client_email,client_birth_date,is_adult_verified,terms_accepted_at,terms_version,marketing_opt_in,client_session_token,service_tier,billing_mode,subscription_status,priority,problem_description,ai_diagnosis,ai_diagnosis_summary,payment_status,status,payment_reference,paid_at,stripe_subscription_id,assigned_to,assigned_technician_id,assigned_technician_name,assigned_technician_specialty,rustdesk_id,agent_type,agent_downloaded,consent_accepted,consent_accepted_at,anonymized_at,created_at';
  const extendedCols = `${baseCols},claimed_at,human_reviewed_at,human_reviewed_by,payment_gateway,payment_authorization_id,auto_capture_at,client_confirmed_at,client_rating,client_feedback,dispute_reason,disputed_at,resolution_outcome,resolution_notes,price_adjustment_proposal,hardware_diagnosis_report,paused_at,reconnect_expires_at,pause_reason,disconnected_at,reconnection_deadline_at,recovery_email_sent_at,recovery_token,reconnection_attempts,diagnostic_snapshot,dispatch_notified_at,dispatch_reminder_sent_at,dispatch_expired_at,retried_from_ticket_id,client_first_heartbeat_at,client_last_heartbeat_at,technician_first_heartbeat_at,technician_last_heartbeat_at,closure_evidence_verified_at,no_show_marked_at,no_show_marked_by,no_show_reason,client_no_show_count,is_repeat_no_show,auto_captured_at,payout_available_at`;
  const { data, error } = await supabase
    .from('tickets')
    .select(extendedCols)
    .eq('ticket_code', cleanCode)
    .maybeSingle();
  if (error) {
    const code = (error as { code?: string }).code;
    const msg = String(error.message ?? '');
    if (
      code === '42703' ||
      code === 'PGRST204' ||
      msg.includes('human_reviewed_') ||
      msg.includes('payment_gateway') ||
      msg.includes('payment_authorization_id') ||
      msg.includes('auto_capture_at') ||
      msg.includes('client_rating') ||
      msg.includes('dispute_reason') ||
      msg.includes('price_adjustment_proposal') ||
      msg.includes('hardware_diagnosis_report') ||
      msg.includes('paused_at') ||
      msg.includes('reconnect_expires_at') ||
      msg.includes('disconnected_at') ||
      msg.includes('reconnection_deadline_at') ||
      msg.includes('recovery_email_sent_at') ||
      msg.includes('recovery_token') ||
      msg.includes('reconnection_attempts') ||
      msg.includes('diagnostic_snapshot') ||
      msg.includes('dispatch_') ||
      msg.includes('retried_from_ticket_id')
    ) {
      const fallback = await supabase
        .from('tickets')
        .select(baseCols)
        .eq('ticket_code', cleanCode)
        .maybeSingle();
      if (fallback.error) throw new Error('No se pudo validar el ticket en el servidor.');
      return (fallback.data as PayableTicket | null) ?? null;
    }
    throw new Error('No se pudo validar el ticket en el servidor.');
  }
  return (data as PayableTicket | null) ?? null;
}

export function roundServerUsd(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function estimateServerGatewayFeeUsd(grossUsd: number, gateway: string): number {
  if (!Number.isFinite(grossUsd) || grossUsd <= 0) return 0;
  const norm = gateway.toLowerCase();
  if (norm === 'stripe' || norm === 'google_pay') {
    return roundServerUsd(grossUsd * 0.029 + 0.3);
  }
  if (norm === 'paypal') {
    return roundServerUsd(grossUsd * 0.054 + 0.3);
  }
  return roundServerUsd(grossUsd * 0.045 + 0.3);
}

export function calculateServerNetPayout(
  grossUsd: number,
  monthlyResolvedCount: number,
  gateway: 'stripe' | 'google_pay' | 'paypal' | 'sandbox'
) {
  const safeGross = roundServerUsd(Math.max(0, grossUsd));
  const gatewayFeeUsd = estimateServerGatewayFeeUsd(safeGross, gateway);
  const netAmountUsd = Math.max(0, roundServerUsd(safeGross - gatewayFeeUsd));
  const tier = getConfiguredCommissionTier(monthlyResolvedCount, buildServerBusinessConfig());
  const technicianNetUsd = roundServerUsd((netAmountUsd * tier.commissionPercent) / 100);
  const platformNetUsd = roundServerUsd(netAmountUsd - technicianNetUsd);
  return {
    grossUsd: safeGross,
    gateway,
    gatewayFeeUsd,
    netAmountUsd,
    commissionPercent: tier.commissionPercent,
    technicianNetUsd,
    platformNetUsd,
  };
}

export async function markTicketAuthorized(
  ticket: PayableTicket,
  authorizationId: string,
  gateway: 'stripe' | 'google_pay' | 'paypal' | 'sandbox',
  paymentReference: string,
  meta?: {
    authorizedAt?: string | null;
    authorizationExpiresAt?: string | null;
  }
): Promise<boolean> {
  const authorizedAtIso = meta?.authorizedAt ?? new Date().toISOString();
  const expiresAtIso = meta?.authorizationExpiresAt ?? null;
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    if (isProduction) return false;
    const stored = sandboxTickets.get(ticket.ticket_code.toUpperCase());
    if (!stored) return false;
    if (stored.payment_status === 'paid') {
      return true;
    }
    stored.payment_status = 'authorized';
    stored.payment_gateway = gateway;
    stored.payment_authorization_id = authorizationId;
    stored.payment_reference = paymentReference;
    stored.authorized_at = authorizedAtIso;
    stored.payment_authorization_expires_at = expiresAtIso;
    if (stored.status === 'waiting_payment') {
      stored.status = 'ready_to_connect';
    }
    return true;
  }

  const nextStatus =
    ticket.status === 'waiting_payment' ? 'ready_to_connect' : ticket.status;
  const { error } = await supabase
    .from('tickets')
    .update({
      payment_status: 'authorized',
      payment_gateway: gateway,
      payment_authorization_id: authorizationId,
      payment_reference: paymentReference,
      status: nextStatus,
    })
    .eq('id', ticket.id);

  if (error) {
    const fallback = await supabase
      .from('tickets')
      .update({
        payment_status: 'authorized',
        payment_reference: paymentReference,
        status: nextStatus,
      })
      .eq('id', ticket.id);
    return !fallback.error;
  }
  return true;
}

export function getAuthoritativePrice(
  ticket: Pick<PayableTicket, 'service_tier' | 'billing_mode'>
): number | null {
  const config = buildServerBusinessConfig();
  return getConfiguredTierPriceUsd(ticket.service_tier, ticket.billing_mode, config);
}

export async function markTicketPaid(
  ticket: PayableTicket,
  paymentReference: string,
  stripeSubscriptionId: string | null = null,
  paymentMeta: {
    provider: 'stripe' | 'paypal' | 'sandbox';
    amountUsd: number;
  } = { provider: 'stripe', amountUsd: getAuthoritativePrice(ticket) ?? 0 }
): Promise<boolean> {
  const businessConfig = buildServerBusinessConfig();
  const baseCommissionTier = getConfiguredCommissionTier(0, businessConfig);
  const commissionPercent = baseCommissionTier.commissionPercent;
  const amountUsd = Math.max(0, Number(paymentMeta.amountUsd.toFixed(2)));
  const netBreakdown = computeNetCommissionBreakdown({
    grossUsd: amountUsd,
    commissionPercent,
    feeConfig: businessConfig.feeConfig,
  });
  const technicianPayoutUsd = netBreakdown.technicianPayoutUsd;
  const platformFeeUsd = Number((amountUsd - technicianPayoutUsd).toFixed(2));
  const nowIso = new Date().toISOString();

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    if (isProduction) return false;
    const stored = sandboxTickets.get(ticket.ticket_code.toUpperCase());
    if (!stored) return false;
    if (stored.payment_status === 'paid') {
      return stored.payment_reference === paymentReference;
    }
    if (stored.payment_status !== 'pending' || stored.status === 'resolved') {
      return false;
    }
    const nextStatus = stored.status === 'in_progress' ? 'in_progress' : 'ready_to_connect';
    stored.payment_status = 'paid';
    stored.payment_reference = paymentReference;
    stored.paid_at = nowIso;
    stored.subscription_status = stored.billing_mode === 'pyme_monthly' ? 'active' : 'none';
    stored.stripe_subscription_id = stripeSubscriptionId;
    stored.status = nextStatus;

    const paymentKey = `${paymentMeta.provider}:${paymentReference}`;
    if (!sandboxPayments.has(paymentKey)) {
      sandboxPayments.set(paymentKey, {
        id: randomUUID(),
        organization_id: stored.organization_id,
        ticket_id: stored.id,
        technician_id: stored.assigned_to ?? null,
        provider: paymentMeta.provider,
        provider_reference: paymentReference,
        amount_usd: amountUsd,
        commission_percent: commissionPercent,
        technician_payout_usd: technicianPayoutUsd,
        platform_fee_usd: platformFeeUsd,
        status: 'paid',
        created_at: nowIso,
      });
    }
    return true;
  }

  if (ticket.payment_status === 'paid') {
    return ticket.payment_reference === paymentReference;
  }
  if (ticket.payment_status !== 'pending' || ticket.status === 'resolved') return false;
  const nextStatus = ticket.status === 'in_progress' ? 'in_progress' : 'ready_to_connect';
  const { data, error } = await supabase
    .from('tickets')
    .update({
      payment_status: 'paid',
      payment_reference: paymentReference,
      paid_at: nowIso,
      subscription_status: ticket.billing_mode === 'pyme_monthly' ? 'active' : 'none',
      stripe_subscription_id: stripeSubscriptionId,
      status: nextStatus,
    })
    .eq('id', ticket.id)
    .eq('payment_status', 'pending')
    .select('id')
    .maybeSingle();

  let updatedOk = Boolean(!error && data);
  if (!updatedOk) {
    const { data: current } = await supabase
      .from('tickets')
      .select('payment_status,payment_reference')
      .eq('id', ticket.id)
      .maybeSingle();
    updatedOk =
      current?.payment_status === 'paid' && current.payment_reference === paymentReference;
  }

  if (!updatedOk) return false;

  const { error: paymentErr } = await supabase.from('payments').upsert(
    {
      organization_id: ticket.organization_id,
      ticket_id: ticket.id,
      technician_id: ticket.assigned_to ?? null,
      provider: paymentMeta.provider,
      provider_reference: paymentReference,
      amount_usd: amountUsd,
      commission_percent: commissionPercent,
      technician_payout_usd: technicianPayoutUsd,
      platform_fee_usd: platformFeeUsd,
      status: 'paid',
    },
    { onConflict: 'provider,provider_reference' }
  );
  if (paymentErr) {
    console.error('[payments] upsert ledger error:', paymentErr.message);
  }
  return true;
}
