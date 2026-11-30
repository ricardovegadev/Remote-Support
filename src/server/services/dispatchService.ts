import { randomUUID } from 'node:crypto';
import {
  getDispatchExpiryMinutes,
  getDispatchReminderMinutes,
  getSupabaseAdmin,
  isProduction,
  isSandboxPaymentsEnabled,
  type ServerAppDeps,
} from '../core/config.ts';
import { sendTransactionalEmail } from '../transactionalEmailService.ts';
import {
  createStripeClient,
  fetchPayPalAccessToken,
  getPayPalBaseUrl,
  getPublicBaseUrl,
  normalizeSecret,
} from './paymentService.ts';
import {
  loadPayableTicket,
  sandboxAuditLogs,
  sandboxTickets,
  type PayableTicket,
} from './ticketService.ts';

export interface DispatchableTechnician {
  userId: string;
  email: string;
  fullName?: string;
  availabilityStatus: string;
  acceptingRequests: boolean;
  specialties: string[];
}

export const sandboxSchedulerRuns = new Set<string>();

export function isTechnicianCompatibleForTicket(
  tech: DispatchableTechnician,
  ticket: Pick<PayableTicket, 'os_type' | 'category'>
): boolean {
  if (tech.availabilityStatus !== 'available' || !tech.acceptingRequests) {
    return false;
  }
  const specs = Array.isArray(tech.specialties) ? tech.specialties : [];
  if (specs.length === 0) return true;

  if (ticket.os_type === 'Mac') {
    return specs.some(
      (s) => s === 'Soporte macOS' || s.toLowerCase().includes('mac')
    );
  }
  if (ticket.os_type === 'Linux') {
    return specs.some(
      (s) => s === 'Soporte Linux & Redes' || s.toLowerCase().includes('linux')
    );
  }
  return true;
}

async function resolveCompatibleTechnicians(
  ticket: Pick<PayableTicket, 'organization_id' | 'os_type' | 'category'>,
  deps?: ServerAppDeps
): Promise<DispatchableTechnician[]> {
  if (deps?.dispatchTechnicians) {
    return deps.dispatchTechnicians.filter((t) =>
      isTechnicianCompatibleForTicket(t, ticket)
    );
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) return [];

  const { data: members } = await supabase
    .from('organization_members')
    .select('user_id, availability_status, accepting_requests')
    .eq('organization_id', ticket.organization_id)
    .eq('status', 'active')
    .eq('availability_status', 'available')
    .eq('accepting_requests', true)
    .in('role', ['technician', 'supervisor', 'admin', 'owner'])
    .limit(50);

  if (!Array.isArray(members) || members.length === 0) return [];

  const userIds = members
    .map((m) => String(m.user_id ?? ''))
    .filter(Boolean);
  if (userIds.length === 0) return [];

  const [profilesRes, techProfilesRes] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, email, full_name, specialty')
      .in('id', userIds),
    supabase
      .from('technician_profiles')
      .select('user_id, specialties, availability_status, accepting_requests')
      .eq('organization_id', ticket.organization_id)
      .in('user_id', userIds),
  ]);

  const profileMap = new Map(
    (profilesRes.data ?? []).map((p) => [String(p.id), p])
  );
  const techProfileMap = new Map(
    (techProfilesRes.data ?? []).map((tp) => [String(tp.user_id), tp])
  );

  const candidates: DispatchableTechnician[] = [];
  for (const m of members) {
    const uid = String(m.user_id ?? '');
    const prof = profileMap.get(uid) as
      | { email?: string; full_name?: string; specialty?: string }
      | undefined;
    const tp = techProfileMap.get(uid) as
      | {
          specialties?: string[];
          availability_status?: string;
          accepting_requests?: boolean;
        }
      | undefined;
    const email = String(prof?.email ?? '').trim();
    if (!email) continue;

    const candidate: DispatchableTechnician = {
      userId: uid,
      email,
      fullName: prof?.full_name ?? undefined,
      availabilityStatus: String(
        tp?.availability_status ?? m.availability_status ?? 'available'
      ),
      acceptingRequests:
        typeof tp?.accepting_requests === 'boolean'
          ? tp.accepting_requests
          : Boolean(m.accepting_requests),
      specialties: Array.isArray(tp?.specialties)
        ? tp.specialties.map(String)
        : prof?.specialty
          ? [String(prof.specialty)]
          : [],
    };
    if (isTechnicianCompatibleForTicket(candidate, ticket)) {
      candidates.push(candidate);
    }
  }
  return candidates;
}

export async function notifyCompatibleTechnicians(
  ticket: PayableTicket,
  kind: 'initial' | 'reminder',
  deps?: ServerAppDeps
): Promise<{ notifiedCount: number }> {
  const compatible = await resolveCompatibleTechnicians(ticket, deps);
  const baseUrl = getPublicBaseUrl() ?? 'https://remotesupport365.com';
  const dashboardUrl = `${baseUrl}/dashboard`;
  const subject =
    kind === 'reminder'
      ? `Recordatorio urgente: solicitud ${ticket.ticket_code} esperando técnico (${ticket.os_type})`
      : `Nueva solicitud preautorizada ${ticket.ticket_code} (${ticket.os_type} · ${ticket.service_tier})`;
  // Cero PII del cliente: solo metadatos operativos
  const text = [
    `Ticket: ${ticket.ticket_code}`,
    `Categoría: ${ticket.category}`,
    `Sistema Operativo: ${ticket.os_type}`,
    `Plan: ${ticket.service_tier}`,
    `Prioridad: ${ticket.priority}`,
    `Aceptar en el panel: ${dashboardUrl}`,
  ].join('\n');
  const html = `<p><strong>${subject}</strong></p><ul><li>Código: <code>${ticket.ticket_code}</code></li><li>Categoría: ${ticket.category}</li><li>SO: ${ticket.os_type}</li><li>Plan: ${ticket.service_tier}</li></ul><p><a href="${dashboardUrl}">Ir al Centro de Operaciones</a></p>`;

  let notifiedCount = 0;
  for (const tech of compatible) {
    await sendTransactionalEmail({
      to: tech.email,
      subject,
      html,
      text,
    });
    deps?.onDispatchEmailSent?.({
      kind,
      to: tech.email,
      ticketCode: ticket.ticket_code,
      subject,
      text,
    });
    notifiedCount += 1;
  }

  const nowIso = new Date(deps?.dispatchNowFn ? deps.dispatchNowFn() : Date.now()).toISOString();
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const patch =
      kind === 'reminder'
        ? { dispatch_reminder_sent_at: nowIso }
        : { dispatch_notified_at: nowIso };
    await supabase.from('tickets').update(patch).eq('id', ticket.id);
  } else {
    const stored = sandboxTickets.get(ticket.ticket_code.toUpperCase());
    if (stored) {
      if (kind === 'reminder') {
        stored.dispatch_reminder_sent_at = nowIso;
      } else {
        stored.dispatch_notified_at = nowIso;
      }
    }
  }

  return { notifiedCount };
}

export async function voidGatewayAuthorizationForExpiredTicket(
  ticket: PayableTicket
): Promise<void> {
  const gateway = String(ticket.payment_gateway ?? '').toLowerCase();
  const authorizationId = String(ticket.payment_authorization_id ?? '').trim();
  if (!authorizationId || isSandboxPaymentsEnabled()) return;

  const stripeKey = normalizeSecret(process.env.STRIPE_SECRET_KEY);
  const paypalClientId = normalizeSecret(process.env.PAYPAL_CLIENT_ID);
  const paypalClientSecret = normalizeSecret(process.env.PAYPAL_CLIENT_SECRET);

  if (
    (gateway === 'stripe' || gateway === 'google_pay') &&
    stripeKey &&
    authorizationId.startsWith('pi_')
  ) {
    const stripe = await createStripeClient(stripeKey);
    await stripe.paymentIntents.cancel(authorizationId);
    return;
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
    await fetch(
      `${getPayPalBaseUrl()}/v2/payments/authorizations/${encodeURIComponent(authorizationId)}/void`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
      }
    );
  }
}

export async function runDispatchSweep(params?: {
  deps?: ServerAppDeps;
  nowMs?: number;
  idempotencyKey?: string;
}): Promise<{
  scanned: number;
  remindersSent: number;
  expiredVoided: number;
  skippedIdempotent: boolean;
}> {
  const deps = params?.deps;
  const nowMs =
    params?.nowMs ??
    (deps?.dispatchNowFn ? deps.dispatchNowFn() : Date.now());
  const nowIso = new Date(nowMs).toISOString();
  const reminderMs = getDispatchReminderMinutes() * 60_000;
  const expiryMs = getDispatchExpiryMinutes() * 60_000;
  const cleanIdempotencyKey = params?.idempotencyKey?.trim() || '';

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
          remindersSent: 0,
          expiredVoided: 0,
          skippedIdempotent: true,
        };
      }
    } else if (sandboxSchedulerRuns.has(cleanIdempotencyKey)) {
      return {
        scanned: 0,
        remindersSent: 0,
        expiredVoided: 0,
        skippedIdempotent: true,
      };
    }
  }

  let candidates: PayableTicket[] = [];
  if (supabase) {
    const { data } = await supabase
      .from('tickets')
      .select('ticket_code')
      .eq('payment_status', 'authorized')
      .eq('status', 'ready_to_connect')
      .is('assigned_to', null)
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
        t.payment_status === 'authorized' &&
        t.status === 'ready_to_connect' &&
        !t.assigned_to
    );
  }

  let remindersSent = 0;
  let expiredVoided = 0;

  for (const ticket of candidates) {
    const anchorMs = Date.parse(ticket.authorized_at ?? ticket.created_at);
    if (Number.isNaN(anchorMs)) continue;
    const elapsedMs = nowMs - anchorMs;

    if (elapsedMs >= expiryMs && !ticket.dispatch_expired_at) {
      try {
        await voidGatewayAuthorizationForExpiredTicket(ticket);
      } catch (voidErr) {
        console.error('[dispatch-sweep] gateway void warning:', voidErr);
        continue;
      }

      let claimedBeforeVoid = false;
      if (supabase) {
        const { data: updated } = await supabase
          .from('tickets')
          .update({
            payment_status: 'voided',
            status: 'refunded',
            dispatch_expired_at: nowIso,
            resolution_outcome: 'client_absent',
          })
          .eq('id', ticket.id)
          .eq('payment_status', 'authorized')
          .is('assigned_to', null)
          .select('id')
          .maybeSingle();
        if (!updated) {
          claimedBeforeVoid = true;
        } else {
          await supabase.from('audit_logs').insert({
            organization_id: ticket.organization_id,
            actor_type: 'system',
            actor_label: 'Cloud Scheduler (ADR-08)',
            action: `Expiró solicitud ${ticket.ticket_code} sin cobertura tras ${getDispatchExpiryMinutes()} min — retención anulada a $0`,
            target_ref: ticket.ticket_code,
          });
        }
      } else {
        const stored = sandboxTickets.get(ticket.ticket_code.toUpperCase());
        if (
          !stored ||
          stored.assigned_to ||
          stored.payment_status !== 'authorized'
        ) {
          claimedBeforeVoid = true;
        } else {
          stored.payment_status = 'voided';
          stored.status = 'refunded';
          stored.dispatch_expired_at = nowIso;
          sandboxAuditLogs.unshift({
            id: randomUUID(),
            organization_id: stored.organization_id,
            actor_type: 'system',
            actor_label: 'Cloud Scheduler (ADR-08)',
            action: `Expiró solicitud ${stored.ticket_code} sin cobertura tras ${getDispatchExpiryMinutes()} min — retención anulada a $0`,
            target_ref: stored.ticket_code,
            created_at: nowIso,
          });
        }
      }

      if (!claimedBeforeVoid) {
        const baseUrl = getPublicBaseUrl() ?? 'https://remotesupport365.com';
        const roomUrl = `${baseUrl}/sesion/${encodeURIComponent(ticket.ticket_code)}`;
        const clientSubject = `Solicitud ${ticket.ticket_code} expirada sin cargo ($0)`;
        const clientText = `No hubo un especialista disponible para tu solicitud ${ticket.ticket_code}. Tu retención fue anulada a $0 USD. Puedes reintentar aquí: ${roomUrl}`;
        await sendTransactionalEmail({
          to: ticket.client_email,
          subject: clientSubject,
          html: `<p>${clientText}</p>`,
          text: clientText,
        });
        deps?.onDispatchEmailSent?.({
          kind: 'expired_client',
          to: ticket.client_email,
          ticketCode: ticket.ticket_code,
          subject: clientSubject,
          text: clientText,
        });
        expiredVoided += 1;
      }
      continue;
    }

    if (
      elapsedMs >= reminderMs &&
      !ticket.dispatch_reminder_sent_at &&
      !ticket.dispatch_expired_at
    ) {
      if (supabase) {
        const { data: claimReminder } = await supabase
          .from('tickets')
          .update({ dispatch_reminder_sent_at: nowIso })
          .eq('id', ticket.id)
          .is('dispatch_reminder_sent_at', null)
          .is('assigned_to', null)
          .select('id')
          .maybeSingle();
        if (!claimReminder) continue;
      } else {
        const stored = sandboxTickets.get(ticket.ticket_code.toUpperCase());
        if (!stored || stored.dispatch_reminder_sent_at || stored.assigned_to) {
          continue;
        }
        stored.dispatch_reminder_sent_at = nowIso;
      }
      await notifyCompatibleTechnicians(ticket, 'reminder', deps);
      remindersSent += 1;
    }
  }

  const summary = {
    scanned: candidates.length,
    remindersSent,
    expiredVoided,
    skippedIdempotent: false,
  };

  if (cleanIdempotencyKey) {
    if (supabase) {
      await supabase.from('scheduler_job_runs').upsert(
        {
          job_name: 'dispatch_sweep',
          idempotency_key: cleanIdempotencyKey,
          summary,
        },
        { onConflict: 'idempotency_key' }
      );
    } else {
      sandboxSchedulerRuns.add(cleanIdempotencyKey);
    }
  }

  return summary;
}
