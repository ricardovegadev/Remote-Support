import { randomUUID } from 'node:crypto';
import {
  getNoShowRepeatThreshold,
  getSupabaseAdmin,
  isProduction,
} from '../core/config.ts';
import {
  sandboxNoShowRecords,
  type PayableTicket,
} from './ticketService.ts';
import { voidGatewayAuthorizationForExpiredTicket } from './dispatchService.ts';

const HEARTBEAT_DB_PERSIST_MIN_INTERVAL_MS = 60_000;

export async function recordTicketHeartbeatTimestamps(
  ticket: PayableTicket,
  role: 'client' | 'technician',
  nowIso: string
): Promise<void> {
  const prevFirst =
    role === 'client'
      ? ticket.client_first_heartbeat_at
      : ticket.technician_first_heartbeat_at;
  const prevLast =
    role === 'client'
      ? ticket.client_last_heartbeat_at
      : ticket.technician_last_heartbeat_at;

  const nowMs = Date.parse(nowIso);
  const prevLastMs = prevLast ? Date.parse(prevLast) : Number.NaN;
  const shouldPersistToDb =
    !prevFirst ||
    !Number.isFinite(prevLastMs) ||
    !Number.isFinite(nowMs) ||
    nowMs - prevLastMs >= HEARTBEAT_DB_PERSIST_MIN_INTERVAL_MS;

  const patch: Record<string, unknown> =
    role === 'client'
      ? {
          client_first_heartbeat_at: prevFirst ?? nowIso,
          client_last_heartbeat_at: nowIso,
        }
      : {
          technician_first_heartbeat_at: prevFirst ?? nowIso,
          technician_last_heartbeat_at: nowIso,
        };

  Object.assign(ticket, patch);
  const supabase = getSupabaseAdmin();
  if (supabase && shouldPersistToDb) {
    await supabase.from('tickets').update(patch).eq('id', ticket.id);
  }
}

export async function getClientNoShowSummary(clientEmail: string): Promise<{
  noShowCount: number;
  isRepeatNoShow: boolean;
  threshold: number;
}> {
  const threshold = getNoShowRepeatThreshold();
  const normalizedEmail = clientEmail.trim().toLowerCase();
  if (!normalizedEmail) {
    return { noShowCount: 0, isRepeatNoShow: false, threshold };
  }

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { count, error } = await supabase
      .from('client_no_show_records')
      .select('id', { count: 'exact', head: true })
      .ilike('client_email', normalizedEmail);
    if (!error && typeof count === 'number') {
      return {
        noShowCount: count,
        isRepeatNoShow: count >= threshold,
        threshold,
      };
    }
    return { noShowCount: 0, isRepeatNoShow: false, threshold };
  }

  if (isProduction) {
    return { noShowCount: 0, isRepeatNoShow: false, threshold };
  }

  let noShowCount = 0;
  for (const record of sandboxNoShowRecords.values()) {
    if (record.client_email.trim().toLowerCase() === normalizedEmail) {
      noShowCount += 1;
    }
  }
  return {
    noShowCount,
    isRepeatNoShow: noShowCount >= threshold,
    threshold,
  };
}

export async function recordClientNoShow(input: {
  ticket: PayableTicket;
  actorUserId: string | null;
  reason?: string | null;
  nowIso?: string;
}): Promise<{
  noShowCount: number;
  isRepeatNoShow: boolean;
  threshold: number;
  alreadyRecorded: boolean;
  voided: boolean;
}> {
  const { ticket, actorUserId } = input;
  const nowIso = input.nowIso ?? new Date().toISOString();
  const cleanReason =
    typeof input.reason === 'string' && input.reason.trim()
      ? input.reason.trim().slice(0, 300)
      : 'Cliente no se presentó a la sesión remota.';
  const normalizedEmail = String(ticket.client_email ?? '').trim().toLowerCase();
  const supabase = getSupabaseAdmin();
  let alreadyRecorded = false;

  if (supabase) {
    const { data: existing } = await supabase
      .from('client_no_show_records')
      .select('id')
      .eq('ticket_id', ticket.id)
      .maybeSingle();

    if (existing) {
      alreadyRecorded = true;
    } else if (normalizedEmail) {
      const { error: insertErr } = await supabase
        .from('client_no_show_records')
        .insert({
          client_email: normalizedEmail,
          organization_id: ticket.organization_id || null,
          ticket_id: ticket.id,
          ticket_code: ticket.ticket_code,
          marked_by: actorUserId,
          reason: cleanReason,
          created_at: nowIso,
        });
      if (insertErr && String(insertErr.code ?? '') === '23505') {
        alreadyRecorded = true;
      }
    }
  } else if (!isProduction) {
    if (sandboxNoShowRecords.has(ticket.id)) {
      alreadyRecorded = true;
    } else if (normalizedEmail) {
      sandboxNoShowRecords.set(ticket.id, {
        id: randomUUID(),
        client_email: normalizedEmail,
        organization_id: ticket.organization_id || null,
        ticket_id: ticket.id,
        ticket_code: ticket.ticket_code,
        marked_by: actorUserId,
        reason: cleanReason,
        created_at: nowIso,
      });
    }
  }

  let voided = false;
  if (ticket.payment_status === 'authorized') {
    try {
      await voidGatewayAuthorizationForExpiredTicket(ticket);
    } catch (err) {
      console.error('[no-show] gateway void warning:', err);
    }
    voided = true;
  }

  const summary = await getClientNoShowSummary(normalizedEmail);
  const ticketPatch: Record<string, unknown> = {
    no_show_marked_at: ticket.no_show_marked_at ?? nowIso,
    no_show_marked_by: ticket.no_show_marked_by ?? actorUserId,
    no_show_reason: ticket.no_show_reason ?? cleanReason,
    resolution_outcome: 'client_absent',
    client_no_show_count: summary.noShowCount,
    is_repeat_no_show: summary.isRepeatNoShow,
  };
  if (voided) {
    ticketPatch.payment_status = 'voided';
    ticketPatch.status = 'refunded';
    ticketPatch.auto_capture_at = null;
  }

  Object.assign(ticket, ticketPatch);
  if (supabase) {
    await supabase.from('tickets').update(ticketPatch).eq('id', ticket.id);
  }

  return {
    ...summary,
    alreadyRecorded,
    voided,
  };
}
