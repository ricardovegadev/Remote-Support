import {
  ACTIVE_STANDBY_SECONDS,
  RECOVERY_WINDOW_HOURS,
} from '../config/features';
import type { DiagnosticSnapshot, TicketStatus } from '../types/support';

export const PRIORITY_RETURN_WINDOW_SECONDS = 180; // 3 minutos para el especialista asignado
export const CLIENT_HEARTBEAT_INTERVAL_MS = 20_000;
export const CLIENT_HEARTBEAT_STALE_MS = 65_000;

export interface ReconnectableTicketLike {
  ticket_code: string;
  status: TicketStatus | string;
  category?: string | null;
  os_type?: string | null;
  service_tier?: string | null;
  problem_description?: string | null;
  rustdesk_id?: string | null;
  ai_diagnosis_summary?: string | null;
  resolution_notes?: string | null;
  assigned_technician_name?: string | null;
  paused_at?: string | null;
  reconnect_expires_at?: string | null;
  pause_reason?: string | null;
  disconnected_at?: string | null;
  reconnection_deadline_at?: string | null;
  recovery_email_sent_at?: string | null;
  recovery_token?: string | null;
  reconnection_attempts?: number | null;
  diagnostic_snapshot?: DiagnosticSnapshot | Record<string, unknown> | null;
}

export function isPausedOrReconnectingStatus(status: string | null | undefined): boolean {
  return (
    status === 'reconnecting_standby' ||
    status === 'paused_disconnected' ||
    status === 'paused_connection_lost'
  );
}

export function isClosedTicketStatus(status: string | null | undefined): boolean {
  return (
    status === 'resolved' ||
    status === 'closed_hardware_fault' ||
    status === 'closed_partial' ||
    status === 'refunded'
  );
}

export function sanitizeDiagnosticSnapshot(
  raw: unknown,
  fallbackCapturedAt: string
): DiagnosticSnapshot {
  const safe: DiagnosticSnapshot = { captured_at: fallbackCapturedAt };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return safe;
  }
  const src = raw as Record<string, unknown>;
  const pickStr = (key: string, maxLen: number): string | null | undefined => {
    const val = src[key];
    if (val === null) return null;
    if (typeof val !== 'string') return undefined;
    const trimmed = val.trim();
    return trimmed ? trimmed.slice(0, maxLen) : null;
  };
  const capturedAt = pickStr('captured_at', 64);
  if (capturedAt) safe.captured_at = capturedAt;
  const statusBefore = pickStr('status_before_disconnect', 64);
  if (statusBefore) safe.status_before_disconnect = statusBefore;
  const category = pickStr('category', 120);
  if (category) safe.category = category;
  const osType = pickStr('os_type', 60);
  if (osType) safe.os_type = osType;
  const tier = pickStr('service_tier', 80);
  if (tier) safe.service_tier = tier;
  const rustdeskId = pickStr('rustdesk_id', 32);
  if (rustdeskId !== undefined) safe.rustdesk_id = rustdeskId;
  const summary = pickStr('ai_diagnosis_summary', 600);
  if (summary !== undefined) safe.ai_diagnosis_summary = summary;
  const resNotes = pickStr('resolution_notes', 800);
  if (resNotes !== undefined) safe.resolution_notes = resNotes;
  const preview = pickStr('last_message_preview', 300);
  if (preview !== undefined) safe.last_message_preview = preview;
  const priorityUntil = pickStr('priority_return_until', 64);
  if (priorityUntil !== undefined) safe.priority_return_until = priorityUntil;
  const returnedAt = pickStr('client_returned_at', 64);
  if (returnedAt !== undefined) safe.client_returned_at = returnedAt;
  const notes = pickStr('notes', 600);
  if (notes !== undefined) safe.notes = notes;
  if (typeof src.message_count === 'number' && Number.isFinite(src.message_count)) {
    safe.message_count = Math.max(0, Math.min(10_000, Math.floor(src.message_count)));
  }
  return safe;
}

export function buildDiagnosticSnapshot(
  ticket: ReconnectableTicketLike,
  options?: {
    nowIso?: string;
    extra?: unknown;
    messageCount?: number;
    lastMessagePreview?: string | null;
  }
): DiagnosticSnapshot {
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const baseFromExtra = sanitizeDiagnosticSnapshot(options?.extra, nowIso);
  const existing = sanitizeDiagnosticSnapshot(ticket.diagnostic_snapshot, nowIso);

  return {
    ...existing,
    ...baseFromExtra,
    captured_at: nowIso,
    status_before_disconnect:
      baseFromExtra.status_before_disconnect ??
      existing.status_before_disconnect ??
      String(ticket.status),
    category: ticket.category ?? baseFromExtra.category ?? existing.category ?? undefined,
    os_type: ticket.os_type ?? baseFromExtra.os_type ?? existing.os_type ?? undefined,
    service_tier:
      ticket.service_tier ?? baseFromExtra.service_tier ?? existing.service_tier ?? undefined,
    rustdesk_id:
      ticket.rustdesk_id ?? baseFromExtra.rustdesk_id ?? existing.rustdesk_id ?? null,
    ai_diagnosis_summary:
      ticket.ai_diagnosis_summary ??
      baseFromExtra.ai_diagnosis_summary ??
      existing.ai_diagnosis_summary ??
      null,
    resolution_notes:
      ticket.resolution_notes ??
      baseFromExtra.resolution_notes ??
      existing.resolution_notes ??
      null,
    message_count:
      typeof options?.messageCount === 'number'
        ? options.messageCount
        : (baseFromExtra.message_count ?? existing.message_count),
    last_message_preview:
      options?.lastMessagePreview !== undefined
        ? options.lastMessagePreview
        : (baseFromExtra.last_message_preview ?? existing.last_message_preview ?? null),
  };
}

export function buildStandbyTransitionPatch(
  ticket: ReconnectableTicketLike,
  options?: {
    nowIso?: string;
    standbySeconds?: number;
    recoveryWindowHours?: number;
    reason?: string;
    diagnosticSnapshot?: unknown;
    messageCount?: number;
    lastMessagePreview?: string | null;
  }
): {
  status: 'reconnecting_standby';
  disconnected_at: string;
  reconnection_deadline_at: string;
  paused_at: string;
  reconnect_expires_at: string;
  auto_capture_at: null;
  pause_reason: string;
  diagnostic_snapshot: DiagnosticSnapshot;
} {
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const baseMs = Number.isFinite(Date.parse(nowIso)) ? Date.parse(nowIso) : Date.now();
  const standbySeconds = Math.max(
    15,
    Math.floor(options?.standbySeconds ?? ACTIVE_STANDBY_SECONDS)
  );
  const recoveryHours = Math.max(
    1,
    options?.recoveryWindowHours ?? RECOVERY_WINDOW_HOURS
  );
  const deadlineIso = new Date(baseMs + standbySeconds * 1000).toISOString();
  const expiresIso = new Date(baseMs + recoveryHours * 60 * 60 * 1000).toISOString();
  const pauseReason =
    String(options?.reason ?? '').trim().slice(0, 400) ||
    'Desconexión involuntaria detectada del lado del cliente. Espera activa iniciada con historial y diagnóstico respaldados.';

  return {
    status: 'reconnecting_standby',
    disconnected_at: nowIso,
    reconnection_deadline_at: deadlineIso,
    paused_at: nowIso,
    reconnect_expires_at: expiresIso,
    auto_capture_at: null,
    pause_reason: pauseReason,
    diagnostic_snapshot: buildDiagnosticSnapshot(ticket, {
      nowIso,
      extra: options?.diagnosticSnapshot,
      messageCount: options?.messageCount,
      lastMessagePreview: options?.lastMessagePreview,
    }),
  };
}

export function isStandbyExpired(
  ticket: Pick<ReconnectableTicketLike, 'status' | 'reconnection_deadline_at'>,
  nowMs: number = Date.now()
): boolean {
  if (ticket.status !== 'reconnecting_standby') return false;
  if (!ticket.reconnection_deadline_at) return false;
  const deadlineMs = Date.parse(ticket.reconnection_deadline_at);
  return Number.isFinite(deadlineMs) && nowMs >= deadlineMs;
}

export function isRecoveryWindowExpired(
  ticket: Pick<ReconnectableTicketLike, 'status' | 'reconnect_expires_at'>,
  nowMs: number = Date.now()
): boolean {
  if (
    ticket.status !== 'paused_disconnected' &&
    ticket.status !== 'paused_connection_lost'
  ) {
    return false;
  }
  if (!ticket.reconnect_expires_at) return false;
  const expiresMs = Date.parse(ticket.reconnect_expires_at);
  return Number.isFinite(expiresMs) && nowMs >= expiresMs;
}

export function evaluateHeartbeatRecovery(
  ticket: ReconnectableTicketLike,
  options?: {
    nowIso?: string;
    diagnosticSnapshot?: unknown;
  }
):
  | {
      resumed: true;
      expired: false;
      patch: {
        status: 'in_progress';
        reconnection_attempts: number;
        disconnected_at: null;
        reconnection_deadline_at: null;
        paused_at: null;
        pause_reason: null;
        diagnostic_snapshot: DiagnosticSnapshot;
      };
    }
  | {
      resumed: false;
      expired: boolean;
      status: string;
    } {
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const nowMs = Number.isFinite(Date.parse(nowIso)) ? Date.parse(nowIso) : Date.now();

  if (ticket.status !== 'reconnecting_standby') {
    return { resumed: false, expired: false, status: String(ticket.status) };
  }

  if (isStandbyExpired(ticket, nowMs)) {
    return { resumed: false, expired: true, status: 'reconnecting_standby' };
  }

  const nextAttempts = Math.max(0, Number(ticket.reconnection_attempts ?? 0)) + 1;
  const snapshot = buildDiagnosticSnapshot(ticket, {
    nowIso,
    extra: options?.diagnosticSnapshot,
  });

  return {
    resumed: true,
    expired: false,
    patch: {
      status: 'in_progress',
      reconnection_attempts: nextAttempts,
      disconnected_at: null,
      reconnection_deadline_at: null,
      paused_at: null,
      pause_reason: null,
      diagnostic_snapshot: {
        ...snapshot,
        client_returned_at: nowIso,
      },
    },
  };
}

export function evaluateRecoveryEmailTransition(
  ticket: ReconnectableTicketLike,
  options?: {
    nowIso?: string;
    recoveryWindowHours?: number;
  }
):
  | {
      alreadySent: true;
      shouldSend: false;
      recoveryEmailSentAt: string;
    }
  | {
      alreadySent: false;
      shouldSend: true;
      patch: {
        status: 'paused_disconnected';
        recovery_email_sent_at: string;
        paused_at: string;
        reconnect_expires_at: string;
        auto_capture_at: null;
        pause_reason: string;
      };
    } {
  if (ticket.recovery_email_sent_at) {
    return {
      alreadySent: true,
      shouldSend: false,
      recoveryEmailSentAt: ticket.recovery_email_sent_at,
    };
  }
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const baseMs = Number.isFinite(Date.parse(nowIso)) ? Date.parse(nowIso) : Date.now();
  const recoveryHours = Math.max(
    1,
    options?.recoveryWindowHours ?? RECOVERY_WINDOW_HOURS
  );
  const existingExpiresMs = ticket.reconnect_expires_at
    ? Date.parse(ticket.reconnect_expires_at)
    : Number.NaN;
  const reconnectExpiresAt =
    Number.isFinite(existingExpiresMs) && existingExpiresMs > baseMs
      ? ticket.reconnect_expires_at!
      : new Date(baseMs + recoveryHours * 60 * 60 * 1000).toISOString();

  return {
    alreadySent: false,
    shouldSend: true,
    patch: {
      status: 'paused_disconnected',
      recovery_email_sent_at: nowIso,
      paused_at: ticket.paused_at ?? nowIso,
      reconnect_expires_at: reconnectExpiresAt,
      auto_capture_at: null,
      pause_reason:
        'Tiempo de espera activa (5 min) agotado. Se envió correo automático de recuperación al cliente y el SLA/autocobro permanecen congelados.',
    },
  };
}

export function evaluateRecoveryResume(
  ticket: ReconnectableTicketLike,
  options: {
    tokenMatches: boolean;
    nowIso?: string;
    priorityWindowSeconds?: number;
  }
):
  | {
      ok: false;
      reason: 'closed' | 'invalid_token' | 'expired';
      error: string;
    }
  | {
      ok: true;
      priorityReturnUntil: string;
      diagnosticSnapshot: DiagnosticSnapshot;
      patch: {
        status: 'in_progress';
        reconnection_attempts: number;
        disconnected_at: null;
        reconnection_deadline_at: null;
        paused_at: null;
        pause_reason: null;
        diagnostic_snapshot: DiagnosticSnapshot;
      };
    } {
  if (isClosedTicketStatus(ticket.status)) {
    return {
      ok: false,
      reason: 'closed',
      error: 'Esta sesión ya fue cerrada y no puede reanudarse.',
    };
  }
  if (!options.tokenMatches) {
    return {
      ok: false,
      reason: 'invalid_token',
      error: 'El token de recuperación no es válido para este ticket.',
    };
  }

  const nowIso = options.nowIso ?? new Date().toISOString();
  const nowMs = Number.isFinite(Date.parse(nowIso)) ? Date.parse(nowIso) : Date.now();
  if (ticket.reconnect_expires_at) {
    const expiresMs = Date.parse(ticket.reconnect_expires_at);
    if (Number.isFinite(expiresMs) && nowMs > expiresMs) {
      return {
        ok: false,
        reason: 'expired',
        error: 'La ventana de recuperación de 24 horas expiró para este ticket.',
      };
    }
  }

  const prioritySeconds = Math.max(
    30,
    Math.floor(options.priorityWindowSeconds ?? PRIORITY_RETURN_WINDOW_SECONDS)
  );
  const priorityReturnUntil = new Date(nowMs + prioritySeconds * 1000).toISOString();
  const nextAttempts = Math.max(0, Number(ticket.reconnection_attempts ?? 0)) + 1;
  const diagnosticSnapshot: DiagnosticSnapshot = {
    ...buildDiagnosticSnapshot(ticket, { nowIso }),
    client_returned_at: nowIso,
    priority_return_until: priorityReturnUntil,
  };

  return {
    ok: true,
    priorityReturnUntil,
    diagnosticSnapshot,
    patch: {
      status: 'in_progress',
      reconnection_attempts: nextAttempts,
      disconnected_at: null,
      reconnection_deadline_at: null,
      paused_at: null,
      pause_reason: null,
      diagnostic_snapshot: diagnosticSnapshot,
    },
  };
}

export function buildPartialClosurePatch(
  ticket: ReconnectableTicketLike,
  options?: { nowIso?: string }
): {
  status: 'closed_partial';
  payment_status: 'voided';
  resolution_outcome: 'client_absent';
  auto_capture_at: null;
  resolved_at: string;
  resolution_notes: string;
} {
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const snapshot = sanitizeDiagnosticSnapshot(ticket.diagnostic_snapshot, nowIso);
  const savedSummary =
    snapshot.ai_diagnosis_summary ||
    ticket.ai_diagnosis_summary ||
    'Diagnóstico inicial registrado antes de la pérdida de conexión.';
  const priorNotes = snapshot.resolution_notes || ticket.resolution_notes || '';

  const reportLines = [
    `INFORME PARCIAL DE CIERRE POR DESCONEXIÓN PROLONGADA · ${ticket.ticket_code}`,
    `Fecha de cierre parcial: ${nowIso}`,
    `Motivo: Se superó la ventana de recuperación de ${RECOVERY_WINDOW_HOURS} horas tras el envío del correo automático sin reconexión del cliente.`,
    `Diagnóstico respaldado: ${savedSummary}`,
    ...(priorNotes ? [`Avance técnico registrado: ${priorNotes}`] : []),
    `Estado de pago: Pre-autorización anulada automáticamente ($0 USD) conforme a la garantía "Si no se resuelve, no pagas".`,
  ];

  return {
    status: 'closed_partial',
    payment_status: 'voided',
    resolution_outcome: 'client_absent',
    auto_capture_at: null,
    resolved_at: nowIso,
    resolution_notes: reportLines.join('\n'),
  };
}

export function formatCountdownMmSs(
  deadlineIso: string | null | undefined,
  nowMs: number = Date.now()
): { remainingSeconds: number; label: string; expired: boolean } {
  if (!deadlineIso) {
    return { remainingSeconds: 0, label: '00:00', expired: true };
  }
  const deadlineMs = Date.parse(deadlineIso);
  if (!Number.isFinite(deadlineMs)) {
    return { remainingSeconds: 0, label: '00:00', expired: true };
  }
  const remainingSeconds = Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
  const mm = String(Math.floor(remainingSeconds / 60)).padStart(2, '0');
  const ss = String(remainingSeconds % 60).padStart(2, '0');
  return {
    remainingSeconds,
    label: `${mm}:${ss}`,
    expired: remainingSeconds === 0,
  };
}

export function buildRecoveryRoomUrl(
  baseUrl: string,
  ticketCode: string,
  recoveryToken: string
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return `${cleanBase}/sesion/${encodeURIComponent(ticketCode)}?recovery_token=${encodeURIComponent(
    recoveryToken
  )}`;
}
