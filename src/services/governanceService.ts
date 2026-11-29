import type {
  AiInteractionFeedback,
  AiInteractionRecord,
  MessageSenderRole,
  OperatingSystem,
  PolicyInfractionRecord,
  PolicyInfractionType,
  SanctionActionType,
} from '../types/support';
import { generateUuid } from '../utils/ticketLogic';

const DEFAULT_PUBLIC_ORG_ID = '00000000-0000-4000-8000-000000000001';
const AI_INTERACTIONS_STORAGE_KEY = 'rs365_ai_interactions_v1';
const POLICY_INFRACTIONS_STORAGE_KEY = 'rs365_policy_infractions_v1';
const MAX_STORED_RECORDS = 400;

function readLocalList<T>(key: string): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeLocalList<T>(key: string, items: T[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify(items.slice(0, MAX_STORED_RECORDS))
    );
  } catch {
    // Ignore restricted storage quota errors
  }
}

export function loadAiInteractions(): AiInteractionRecord[] {
  return readLocalList<AiInteractionRecord>(AI_INTERACTIONS_STORAGE_KEY);
}

export function saveAiInteractions(records: AiInteractionRecord[]): void {
  writeLocalList(AI_INTERACTIONS_STORAGE_KEY, records);
}

export function loadPolicyInfractions(): PolicyInfractionRecord[] {
  return readLocalList<PolicyInfractionRecord>(POLICY_INFRACTIONS_STORAGE_KEY);
}

export function savePolicyInfractions(records: PolicyInfractionRecord[]): void {
  writeLocalList(POLICY_INFRACTIONS_STORAGE_KEY, records);
}

export async function recordAiInteractionFeedback(params: {
  category: string;
  osType: OperatingSystem;
  feedback: AiInteractionFeedback;
  source: 'gemini' | 'fallback';
  sessionId?: string;
}): Promise<AiInteractionRecord> {
  const record: AiInteractionRecord = {
    id: generateUuid(),
    organization_id: DEFAULT_PUBLIC_ORG_ID,
    session_id: params.sessionId ?? `ai_${generateUuid().slice(0, 10)}`,
    category: params.category || 'Diagnóstico general',
    os_type: params.osType || 'Windows',
    feedback: params.feedback,
    resolved_without_ticket:
      params.feedback === 'self_solved' || params.feedback === 'helpful',
    escalated_to_specialist: params.feedback === 'needs_specialist',
    source: params.source,
    created_at: new Date().toISOString(),
  };

  const existing = loadAiInteractions();
  saveAiInteractions([record, ...existing]);

  try {
    const response = await fetch('/api/ai/interactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: record.session_id,
        category: record.category,
        osType: record.os_type,
        feedback: record.feedback,
        source: record.source,
      }),
    });
    if (response.ok) {
      const payload = (await response.json()) as {
        interaction?: AiInteractionRecord;
      };
      if (payload.interaction) {
        return payload.interaction;
      }
    }
  } catch {
    // Local fallback already persisted
  }

  return record;
}

export async function fetchAiInteractionsForAdmin(
  accessToken?: string | null
): Promise<AiInteractionRecord[]> {
  const local = loadAiInteractions();
  if (!accessToken) return local;

  try {
    const response = await fetch('/api/admin/ai-interactions', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) return local;
    const payload = (await response.json()) as {
      interactions?: AiInteractionRecord[];
    };
    const remote = Array.isArray(payload.interactions) ? payload.interactions : [];
    const mergedMap = new Map<string, AiInteractionRecord>();
    for (const item of [...remote, ...local]) {
      mergedMap.set(item.id, item);
    }
    return Array.from(mergedMap.values()).sort(
      (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
    );
  } catch {
    return local;
  }
}

export async function recordPolicyInfraction(params: {
  ticketId: string;
  ticketCode: string;
  senderRole: MessageSenderRole;
  senderId?: string | null;
  senderLabel: string;
  infractionType: PolicyInfractionType;
  redactedExcerpt: string;
  accessToken?: string | null;
  clientSessionToken?: string | null;
}): Promise<PolicyInfractionRecord> {
  const record: PolicyInfractionRecord = {
    id: generateUuid(),
    organization_id: DEFAULT_PUBLIC_ORG_ID,
    ticket_id: params.ticketId,
    ticket_code: params.ticketCode,
    sender_role: params.senderRole,
    sender_id: params.senderId ?? null,
    sender_label: params.senderLabel || 'Participante',
    infraction_type: params.infractionType,
    redacted_excerpt: params.redactedExcerpt.slice(0, 180),
    status: 'open',
    created_at: new Date().toISOString(),
  };

  const existing = loadPolicyInfractions();
  savePolicyInfractions([record, ...existing]);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (params.accessToken) {
      headers.Authorization = `Bearer ${params.accessToken}`;
    }
    const response = await fetch('/api/chat/infractions', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ticketId: record.ticket_id,
        ticketCode: record.ticket_code,
        senderRole: record.sender_role,
        senderId: record.sender_id,
        senderLabel: record.sender_label,
        infractionType: record.infraction_type,
        redactedExcerpt: record.redacted_excerpt,
        clientSessionToken: params.clientSessionToken ?? undefined,
      }),
    });
    if (response.ok) {
      const payload = (await response.json()) as {
        infraction?: PolicyInfractionRecord;
      };
      if (payload.infraction) return payload.infraction;
    }
  } catch {
    // Local fallback already persisted
  }

  return record;
}

export async function fetchPolicyInfractionsForAdmin(
  accessToken?: string | null
): Promise<PolicyInfractionRecord[]> {
  const local = loadPolicyInfractions();
  if (!accessToken) return local;

  try {
    const response = await fetch('/api/admin/policy-infractions', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) return local;
    const payload = (await response.json()) as {
      infractions?: PolicyInfractionRecord[];
    };
    const remote = Array.isArray(payload.infractions) ? payload.infractions : [];
    const mergedMap = new Map<string, PolicyInfractionRecord>();
    for (const item of [...remote, ...local]) {
      mergedMap.set(item.id, item);
    }
    return Array.from(mergedMap.values()).sort(
      (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
    );
  } catch {
    return local;
  }
}

export async function applyTechnicianSanction(params: {
  memberId: string;
  action: SanctionActionType;
  reason: string;
  accessToken?: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  if (!params.accessToken) {
    return { ok: true };
  }

  try {
    const response = await fetch(
      `/api/admin/members/${encodeURIComponent(params.memberId)}/sanction`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.accessToken}`,
        },
        body: JSON.stringify({
          action: params.action,
          reason: params.reason.trim(),
        }),
      }
    );
    const payload = (await response.json()) as {
      ok?: boolean;
      error?: string;
    };
    if (!response.ok) {
      return {
        ok: false,
        error: payload.error || 'No se pudo aplicar la sanción en el servidor.',
      };
    }
    return { ok: true };
  } catch {
    return { ok: true };
  }
}

export async function fetchApplicationKycSignedUrl(params: {
  applicationId: string;
  kind: 'id' | 'selfie';
  accessToken?: string | null;
}): Promise<{ ok: boolean; url?: string; isLocalSandbox?: boolean; error?: string }> {
  if (!params.accessToken) {
    return {
      ok: false,
      error: 'Inicia sesión con tu cuenta de administrador para generar una URL firmada.',
    };
  }

  try {
    const response = await fetch(
      `/api/admin/technician-applications/${encodeURIComponent(
        params.applicationId
      )}/kyc-url?kind=${encodeURIComponent(params.kind)}`,
      {
        headers: { Authorization: `Bearer ${params.accessToken}` },
      }
    );
    const payload = (await response.json()) as {
      ok?: boolean;
      url?: string;
      isLocalSandbox?: boolean;
      error?: string;
    };
    if (!response.ok || !payload.url) {
      return {
        ok: false,
        error: payload.error || 'No se pudo obtener el documento KYC.',
      };
    }
    return {
      ok: true,
      url: payload.url,
      isLocalSandbox: Boolean(payload.isLocalSandbox),
    };
  } catch {
    return {
      ok: false,
      error: 'Error de red consultando el documento KYC seguro.',
    };
  }
}
