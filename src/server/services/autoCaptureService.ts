import { randomUUID } from 'node:crypto';
import {
  getClosureMinPresenceMinutes,
  getPayoutReleaseHoldHours,
  getSupabaseAdmin,
  isProduction,
  isSandboxPaymentsEnabled,
  type ServerAppDeps,
} from '../core/config.ts';
import {
  createStripeClient,
  fetchPayPalAccessToken,
  getPayPalBaseUrl,
  normalizeSecret,
} from './paymentService.ts';
import {
  calculateServerNetPayout,
  getAuthoritativePrice,
  loadPayableTicket,
  sandboxAuditLogs,
  sandboxPayouts,
  sandboxTickets,
  type PayableTicket,
} from './ticketService.ts';
import { sandboxSchedulerRuns } from './dispatchService.ts';
import { evaluateAutoCaptureCandidate } from '../../utils/ticketLogic.ts';

async function captureGatewayForAutoCapture(
  ticket: PayableTicket,
  amountUsd: number
): Promise<{ ok: true } | { ok: false; error: string }> {
  const gateway = String(ticket.payment_gateway ?? 'stripe').toLowerCase();
  const authorizationId = String(ticket.payment_authorization_id ?? '').trim();

  if (isSandboxPaymentsEnabled()) {
    return { ok: true };
  }
  if (!authorizationId) {
    return { ok: false, error: 'Missing payment_authorization_id for live capture.' };
  }

  const stripeKey = normalizeSecret(process.env.STRIPE_SECRET_KEY);
  const paypalClientId = normalizeSecret(process.env.PAYPAL_CLIENT_ID);
  const paypalClientSecret = normalizeSecret(process.env.PAYPAL_CLIENT_SECRET);

  if (
    (gateway === 'stripe' || gateway === 'google_pay') &&
    stripeKey &&
    authorizationId.startsWith('pi_')
  ) {
    const stripe = await createStripeClient(stripeKey);
    const intent = await stripe.paymentIntents.capture(authorizationId);
    if (intent.status !== 'succeeded') {
      return { ok: false, error: 'Stripe capture did not succeed.' };
    }
    return { ok: true };
  }

  if (
    gateway === 'paypal' &&
    paypalClientId &&
    paypalClientSecret &&
    !authorizationId.startsWith('PAYPAL_SANDBOX_') &&
    !authorizationId.startsWith('auth_demo_')
  ) {
    const accessToken = await fetchPayPalAccessToken(
      paypalClientId,
      paypalClientSecret
    );
    const capRes = await fetch(
      `${getPayPalBaseUrl()}/v2/payments/authorizations/${encodeURIComponent(authorizationId)}/capture`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          final_capture: true,
          amount: { currency_code: 'USD', value: amountUsd.toFixed(2) },
        }),
      }
    );
    const capData = (await capRes.json().catch(() => null)) as { status?: string } | null;
    if (!capRes.ok || capData?.status !== 'COMPLETED') {
      return { ok: false, error: 'PayPal capture did not complete.' };
    }
    return { ok: true };
  }

  return { ok: true };
}

export async function runAutoCaptureSweep(params?: {
  deps?: ServerAppDeps;
  nowMs?: number;
  idempotencyKey?: string;
}): Promise<{
  scanned: number;
  captured: number;
  blockedDisputed: number;
  blockedIncompleteEvidence: number;
  blockedNotDue: number;
  blockedExpiredGateway: number;
  payoutsReleased: number;
  errors: number;
  skippedIdempotent: boolean;
}> {
  const deps = params?.deps;
  const nowMs =
    params?.nowMs ??
    (deps?.autoCaptureNowFn ? deps.autoCaptureNowFn() : Date.now());
  const nowIso = new Date(nowMs).toISOString();
  const holdHours = getPayoutReleaseHoldHours();
  const availableAtIso = new Date(nowMs + holdHours * 3600 * 1000).toISOString();
  const minPresenceMinutes = getClosureMinPresenceMinutes();
  const cleanIdempotencyKey = params?.idempotencyKey?.trim()
    ? `autocapture:${params.idempotencyKey.trim()}`
    : '';

  const supabase = getSupabaseAdmin();
  if (cleanIdempotencyKey) {
    if (supabase) {
      const { data: existingRun } = await supabase
        .from('scheduler_job_runs')
        .select('id')
        .eq('idempotency_key', cleanIdempotencyKey)
        .maybeSingle();
      if (existingRun) {
        return {
          scanned: 0,
          captured: 0,
          blockedDisputed: 0,
          blockedIncompleteEvidence: 0,
          blockedNotDue: 0,
          blockedExpiredGateway: 0,
          payoutsReleased: 0,
          errors: 0,
          skippedIdempotent: true,
        };
      }
    } else if (sandboxSchedulerRuns.has(cleanIdempotencyKey)) {
      return {
        scanned: 0,
        captured: 0,
        blockedDisputed: 0,
        blockedIncompleteEvidence: 0,
        blockedNotDue: 0,
        blockedExpiredGateway: 0,
        payoutsReleased: 0,
        errors: 0,
        skippedIdempotent: true,
      };
    }
  }

  let candidates: PayableTicket[] = [];
  if (supabase) {
    const { data } = await supabase
      .from('tickets')
      .select('ticket_code')
      .eq('status', 'pending_client_confirmation')
      .eq('payment_status', 'authorized')
      .limit(100);
    if (Array.isArray(data)) {
      for (const row of data) {
        const loaded = await loadPayableTicket(String(row.ticket_code ?? ''));
        if (loaded) candidates.push(loaded);
      }
    }
  } else if (!isProduction) {
    candidates = Array.from(sandboxTickets.values()).filter(
      (t) =>
        t.status === 'pending_client_confirmation' &&
        t.payment_status === 'authorized'
    );
  }

  let captured = 0;
  let blockedDisputed = 0;
  let blockedIncompleteEvidence = 0;
  let blockedNotDue = 0;
  let blockedExpiredGateway = 0;
  let errors = 0;

  for (const ticket of candidates) {
    const evaluation = evaluateAutoCaptureCandidate(ticket, {
      authoritativeAmountUsd: getAuthoritativePrice(ticket),
      minPresenceMinutes,
      nowMs,
    });

    if (!evaluation.eligible) {
      if (evaluation.reason === 'disputed') blockedDisputed += 1;
      else if (evaluation.reason === 'incomplete_evidence') blockedIncompleteEvidence += 1;
      else if (evaluation.reason === 'not_due') blockedNotDue += 1;
      else if (evaluation.reason === 'gateway_window_expired') blockedExpiredGateway += 1;
      continue;
    }

    try {
      const capRes = await captureGatewayForAutoCapture(ticket, evaluation.amountUsd);
      if (!capRes.ok) {
        errors += 1;
        continue;
      }

      const rawGateway = String(ticket.payment_gateway ?? 'stripe').toLowerCase();
      const gateway: 'stripe' | 'google_pay' | 'paypal' | 'sandbox' =
        rawGateway === 'paypal'
          ? 'paypal'
          : rawGateway === 'google_pay'
          ? 'google_pay'
          : rawGateway === 'sandbox'
          ? 'sandbox'
          : 'stripe';

      let monthlyResolvedCount = 0;
      const techId = ticket.assigned_technician_id ?? ticket.assigned_to ?? null;
      if (techId) {
        const monthStart = new Date(nowMs);
        monthStart.setUTCDate(1);
        monthStart.setUTCHours(0, 0, 0, 0);
        const monthStartIso = monthStart.toISOString();
        if (supabase) {
          const { count } = await supabase
            .from('tickets')
            .select('id', { count: 'exact', head: true })
            .eq('assigned_to', techId)
            .eq('status', 'resolved')
            .gte('resolved_at', monthStartIso);
          monthlyResolvedCount = Math.max(0, Number(count ?? 0));
        } else {
          for (const t of sandboxTickets.values()) {
            if (
              (t.assigned_technician_id === techId || t.assigned_to === techId) &&
              t.status === 'resolved' &&
              t.paid_at &&
              Date.parse(t.paid_at) >= monthStart.getTime()
            ) {
              monthlyResolvedCount += 1;
            }
          }
        }
      }

      const breakdown = calculateServerNetPayout(
        evaluation.amountUsd,
        monthlyResolvedCount,
        gateway
      );

      if (supabase) {
        const { data: updatedRow, error: updErr } = await supabase
          .from('tickets')
          .update({
            status: 'resolved',
            payment_status: 'paid',
            payment_gateway: gateway,
            paid_at: nowIso,
            resolved_at: nowIso,
            auto_capture_at: null,
            auto_captured_at: nowIso,
            payout_available_at: availableAtIso,
            resolution_outcome: 'resolved',
          })
          .eq('id', ticket.id)
          .eq('payment_status', 'authorized')
          .eq('status', 'pending_client_confirmation')
          .is('disputed_at', null)
          .select('id')
          .maybeSingle();

        if (updErr || !updatedRow) continue;

        if (techId) {
          await supabase.from('technician_payouts').upsert(
            {
              organization_id: ticket.organization_id,
              ticket_id: ticket.id,
              technician_id: techId,
              payment_gateway: gateway,
              gross_amount_usd: breakdown.grossUsd,
              gateway_fee_usd: breakdown.gatewayFeeUsd,
              net_amount_usd: breakdown.netAmountUsd,
              commission_percent: breakdown.commissionPercent,
              payout_amount_usd: breakdown.technicianNetUsd,
              platform_net_usd: breakdown.platformNetUsd,
              status: 'pending',
              available_at: availableAtIso,
            },
            { onConflict: 'ticket_id', ignoreDuplicates: true }
          );
        }

        await supabase.from('audit_logs').insert({
          organization_id: ticket.organization_id,
          actor_type: 'system',
          actor_label: 'AutoCapture48hScheduler',
          action: `Autocaptura 48h completada ($${breakdown.grossUsd} USD · liberación técnica a ${holdHours}h)`,
          target_ref: ticket.ticket_code,
        });
      } else {
        const stored = sandboxTickets.get(ticket.ticket_code.toUpperCase());
        if (!stored || stored.payment_status !== 'authorized') continue;
        stored.status = 'resolved';
        stored.payment_status = 'paid';
        stored.paid_at = nowIso;
        stored.auto_capture_at = null;
        stored.auto_captured_at = nowIso;
        stored.payout_available_at = availableAtIso;
        stored.resolution_outcome = 'resolved';

        if (techId && !sandboxPayouts.has(ticket.id)) {
          sandboxPayouts.set(ticket.id, {
            id: randomUUID(),
            organization_id: ticket.organization_id,
            ticket_id: ticket.id,
            technician_id: techId,
            payment_gateway: gateway,
            gross_amount_usd: breakdown.grossUsd,
            gateway_fee_usd: breakdown.gatewayFeeUsd,
            net_amount_usd: breakdown.netAmountUsd,
            commission_percent: breakdown.commissionPercent,
            payout_amount_usd: breakdown.technicianNetUsd,
            platform_net_usd: breakdown.platformNetUsd,
            status: 'pending',
            available_at: availableAtIso,
            created_at: nowIso,
          });
        }

        sandboxAuditLogs.unshift({
          id: randomUUID(),
          organization_id: ticket.organization_id,
          actor_type: 'system',
          actor_label: 'AutoCapture48hScheduler',
          action: `Autocaptura 48h completada ($${breakdown.grossUsd} USD · liberación técnica a ${holdHours}h)`,
          target_ref: ticket.ticket_code,
          created_at: nowIso,
        });
      }

      captured += 1;
    } catch {
      errors += 1;
    }
  }

  // Promote mature pending payouts (available_at <= nowIso and ticket not disputed) -> scheduled
  let payoutsReleased = 0;
  if (supabase) {
    const { data: pendingPayouts } = await supabase
      .from('technician_payouts')
      .select('id,ticket_id,available_at')
      .eq('status', 'pending')
      .lte('available_at', nowIso)
      .limit(100);

    if (Array.isArray(pendingPayouts)) {
      for (const payout of pendingPayouts) {
        if (payout.ticket_id) {
          const { data: tRow } = await supabase
            .from('tickets')
            .select('disputed_at,payment_status')
            .eq('id', payout.ticket_id)
            .maybeSingle();
          if (tRow?.disputed_at || tRow?.payment_status !== 'paid') continue;
        }
        const { error: relErr } = await supabase
          .from('technician_payouts')
          .update({ status: 'scheduled' })
          .eq('id', payout.id)
          .eq('status', 'pending');
        if (!relErr) payoutsReleased += 1;
      }
    }
  } else if (!isProduction) {
    for (const payout of sandboxPayouts.values()) {
      if (payout.status !== 'pending') continue;
      if (Date.parse(payout.available_at) > nowMs) continue;
      const linkedTicket = Array.from(sandboxTickets.values()).find(
        (t) => t.id === payout.ticket_id
      );
      if (linkedTicket && (linkedTicket.disputed_at || linkedTicket.payment_status !== 'paid')) {
        continue;
      }
      payout.status = 'scheduled';
      payoutsReleased += 1;
    }
  }

  const summary = {
    scanned: candidates.length,
    captured,
    blockedDisputed,
    blockedIncompleteEvidence,
    blockedNotDue,
    blockedExpiredGateway,
    payoutsReleased,
    errors,
    skippedIdempotent: false,
  };

  if (cleanIdempotencyKey) {
    if (supabase) {
      await supabase.from('scheduler_job_runs').insert({
        job_name: 'auto-capture-48h',
        idempotency_key: cleanIdempotencyKey,
        summary,
      });
    } else {
      sandboxSchedulerRuns.add(cleanIdempotencyKey);
    }
  }

  return summary;
}
