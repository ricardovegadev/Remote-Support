import { getSupabaseClient } from '../lib/supabaseClient';
import { supportAdapter } from './supportAdapter';
import type {
  AiReceptionistTriage,
  IssueCategory,
  OperatingSystem,
  ServiceTier,
  SupportedLanguage,
  SupportTicket,
} from '../types/support';
import {
  buildStandardizedTechnicalReport,
  getOsCompatibleCategory,
  getSuggestedTierForCategory,
} from '../utils/ticketLogic';

async function buildOperatorAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const supabase = getSupabaseClient();
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }
    }
  } catch {
    // Fallback sin cabecera Authorization en modo local
  }
  return headers;
}

function buildHonestBasicFallbackTriage(input: {
  category: IssueCategory;
  osType: OperatingSystem;
  lang?: SupportedLanguage;
}): AiReceptionistTriage {
  const lang: SupportedLanguage = input.lang === 'en' ? 'en' : 'es';
  const suggestedCategory = getOsCompatibleCategory(input.category, input.osType);
  return {
    followUpQuestions:
      lang === 'en'
        ? [
            'How often does the problem happen?',
            'Did it start after a recent update or change?',
            'Is this a personal or work device?',
          ]
        : [
            '¿Con qué frecuencia ocurre el problema?',
            '¿Empezó después de una actualización o cambio reciente?',
            '¿Es un equipo personal o de trabajo?',
          ],
    selfServiceSteps: [],
    needsRemoteSpecialist: true,
    preDiagnosis:
      lang === 'en'
        ? 'Basic pre-diagnosis: we could not reach the AI assistant right now. To protect your device, we never guess causes or improvise steps; you can continue directly with a verified specialist.'
        : 'Pre-diagnóstico básico: no pudimos conectar con el asistente IA en este instante. Para proteger tu equipo, no adivinamos causas ni improvisamos pasos; puedes continuar directamente con un especialista verificado.',
    suggestedCategory,
    suggestedTier: getSuggestedTierForCategory(suggestedCategory) as ServiceTier,
    estimatedMinutes: 0,
    confidenceNote:
      lang === 'en'
        ? 'Basic pre-diagnosis (no improvised automated steps).'
        : 'Pre-diagnóstico básico (sin pasos automáticos inventados).',
    source: 'fallback',
    lang,
    quotaConsumed: false,
    fallbackMode: 'basic_prediagnosis',
    activeGuideId: null,
    activeStep: null,
    quickReplies: [lang === 'en' ? 'Talk to a specialist' : 'Hablar con especialista'],
  };
}

export async function runAiReceptionistTriage(input: {
  category: IssueCategory;
  osType: OperatingSystem;
  description: string;
  lang?: SupportedLanguage;
  navigationMode?: 'model' | 'local_step';
  sessionId?: string;
  guideId?: string;
  stepIndex?: number;
  followUpAnswers?: Array<{ question: string; answer: string }>;
  organizationId?: string;
}): Promise<AiReceptionistTriage> {
  try {
    const res = await fetch('/api/ai/receptionist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = (await res.json()) as AiReceptionistTriage & {
      creditsCharged?: number;
    };
    if (data.source === 'gemini' || data.creditsCharged) {
      supportAdapter.incrementAiAgentCredits(
        input.organizationId,
        'ai_receptionist',
        data.creditsCharged ?? 1
      );
    }
    return data;
  } catch {
    return buildHonestBasicFallbackTriage(input);
  }
}

export async function runAiReportGenerator(
  ticket: SupportTicket,
  rawNotes: string,
  options?: { includePreventive?: boolean }
): Promise<{ report: string; source: 'gemini' | 'fallback' }> {
  const includePreventive = options?.includePreventive !== false;
  try {
    const headers = await buildOperatorAuthHeaders();
    const res = await fetch('/api/ai/report', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        organizationId: ticket.organization_id,
        ticketCode: ticket.ticket_code,
        clientName: ticket.client_name,
        category: ticket.category,
        osType: ticket.os_type,
        serviceTier: ticket.service_tier,
        problemDescription: ticket.problem_description,
        aiDiagnosis: ticket.ai_diagnosis_summary,
        rawNotes,
        includePreventive,
      }),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      report: string;
      source: 'gemini' | 'fallback';
      creditsCharged?: number;
    };
    if (data.source === 'gemini' || data.creditsCharged) {
      supportAdapter.incrementAiAgentCredits(
        ticket.organization_id,
        'ai_report_generator',
        data.creditsCharged ?? 1
      );
    }
    const rawReport = String(data.report ?? '').trim();
    const hasSlaMetrics =
      /Tiempo de respuesta SLA:/i.test(rawReport) &&
      /Duración de sesión:/i.test(rawReport);
    const standardizedReport = hasSlaMetrics
      ? rawReport
      : buildStandardizedTechnicalReport({
          ticket,
          rootCause: ticket.ai_diagnosis_summary || ticket.problem_description,
          actionsTaken: rawReport || rawNotes,
          preventiveRecommendations: includePreventive
            ? undefined
            : 'N/A (regla preventiva desactivada por gobernanza).',
        });
    return { report: standardizedReport, source: data.source };
  } catch {
    return {
      report: buildStandardizedTechnicalReport({
        ticket,
        rootCause: ticket.ai_diagnosis_summary || ticket.problem_description,
        actionsTaken: rawNotes.trim() || undefined,
        preventiveRecommendations: includePreventive
          ? undefined
          : 'N/A (regla preventiva desactivada por gobernanza).',
      }),
      source: 'fallback',
    };
  }
}

export async function runAiTechnicianAssistant(ticket: SupportTicket): Promise<{
  checklist: string[];
  diagnosticSummary: string;
  source: 'gemini' | 'fallback';
}> {
  try {
    const headers = await buildOperatorAuthHeaders();
    const res = await fetch('/api/ai/assistant', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        organizationId: ticket.organization_id,
        category: ticket.category,
        osType: ticket.os_type,
        problemDescription: ticket.problem_description,
      }),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      checklist: string[];
      diagnosticSummary: string;
      source: 'gemini' | 'fallback';
      creditsCharged?: number;
    };
    if (data.source === 'gemini' || data.creditsCharged) {
      supportAdapter.incrementAiAgentCredits(
        ticket.organization_id,
        'ai_technician_assistant',
        data.creditsCharged ?? 1
      );
    }
    return {
      checklist: data.checklist,
      diagnosticSummary: data.diagnosticSummary,
      source: data.source,
    };
  } catch {
    return {
      checklist: [
        'Validar estado de servicios críticos y registros recientes del sistema.',
        'Comprobar conectividad de red, DNS y credenciales activas.',
        'Ejecutar prueba de verificación en vivo junto al cliente antes de cerrar.',
      ],
      diagnosticSummary: ticket.ai_diagnosis_summary,
      source: 'fallback',
    };
  }
}
