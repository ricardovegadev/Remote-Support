import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Bot,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  DollarSign,
  ExternalLink,
  FileText,
  Loader2,
  Mail,
  PauseCircle,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import { getSupabaseClient, isSupabaseConfigured } from '../../lib/supabaseClient';
import {
  buildRecoveryRoomUrl,
  formatCountdownMmSs,
  isPausedOrReconnectingStatus,
} from '../../utils/reconnectionLogic';
import {
  runAiReportGenerator,
  runAiTechnicianAssistant,
} from '../../services/aiService';
import type {
  AiAgentConfig,
  ClosureChecklistKey,
  ClosureChecklistState,
  OrganizationMember,
  ResolutionOutcome,
  SupportTicket,
  TicketMessage,
  TicketStatus,
} from '../../types/support';
import type { OrganizationRole } from '../../utils/rbac';
import {
  buildRustDeskDeepLink,
  buildStandardizedTechnicalReport,
  canReassignOrEscalateTicket,
  createInitialClosureChecklist,
  deriveTicketPriority,
  formatCategoryForOs,
  formatRustDeskId,
  getInitials,
  getPaymentStatusLabel,
  getPriorityMeta,
  getServiceTierPriceUsd,
  getStatusBadgeClass,
  getTicketStatusLabel,
  isClosureChecklistComplete,
  MANDATORY_CLOSURE_CHECKLIST_ITEMS,
  sortTicketsByUrgencyAndSla,
} from '../../utils/ticketLogic';
import { TicketChatPanel } from '../TicketChatPanel';
import {
  HardwareFaultCloseModal,
  PriceAdjustmentProposalModal,
  type ContingencyActionResult,
  type HardwareFaultPayload,
  type PriceAdjustmentPayload,
} from './TicketContingencyModals';
import {
  TicketReassignModal,
  type TicketReassignPayload,
  type TicketReassignResult,
} from './TicketReassignModal';

interface TicketsInboxViewProps {
  organizationId?: string;
  tickets: SupportTicket[];
  messages: TicketMessage[];
  members?: OrganizationMember[];
  aiAgents?: AiAgentConfig[];
  operatorRole?: OrganizationRole;
  currentOperatorUserId?: string | null;
  selectedTicketId: string | null;
  externalSearchQuery?: string;
  onSelectTicket: (ticketId: string) => void;
  onStartSession: (ticketId: string) => Promise<void>;
  onMarkPaymentPaid: (ticketId: string) => Promise<boolean | void>;
  onMarkHumanReviewed?: (ticketId: string) => Promise<void>;
  onResolveTicket: (ticketId: string, resolutionNotes: string) => Promise<void>;
  onAutoCaptureTicket?: (ticketId: string) => Promise<void>;
  onVoidAuthorizationTicket?: (
    ticketId: string,
    outcome: Exclude<ResolutionOutcome, 'resolved'>
  ) => Promise<void>;
  onMarkClientNoShow?: (ticketId: string, reason?: string) => Promise<void>;
  onReassignTicket?: (
    payload: TicketReassignPayload
  ) => Promise<TicketReassignResult>;
  onProposePriceAdjustment?: (
    payload: PriceAdjustmentPayload
  ) => Promise<ContingencyActionResult>;
  onCloseHardwareFault?: (
    payload: HardwareFaultPayload
  ) => Promise<ContingencyActionResult>;
  onTogglePauseConnection?: (
    ticketId: string,
    action: 'pause' | 'resume',
    reason?: string
  ) => Promise<ContingencyActionResult>;
  onReopenTicket: (ticketId: string) => Promise<void>;
  onSendTechnicianMessage: (ticketId: string, text: string) => Promise<void>;
  onInspectConnectionRoom: (ticket: SupportTicket) => void;
}

export function TicketsInboxView({
  organizationId,
  tickets,
  messages,
  members = [],
  aiAgents = [],
  operatorRole = 'technician',
  currentOperatorUserId = null,
  selectedTicketId,
  externalSearchQuery = '',
  onSelectTicket,
  onStartSession,
  onMarkPaymentPaid,
  onMarkHumanReviewed,
  onResolveTicket,
  onAutoCaptureTicket,
  onVoidAuthorizationTicket,
  onMarkClientNoShow,
  onReassignTicket,
  onProposePriceAdjustment,
  onCloseHardwareFault,
  onTogglePauseConnection,
  onReopenTicket,
  onSendTechnicianMessage,
  onInspectConnectionRoom,
}: TicketsInboxViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | TicketStatus>('all');
  const [searchQuery, setSearchQuery] = useState(externalSearchQuery);
  const [copiedId, setCopiedId] = useState(false);
  const [resolutionDraft, setResolutionDraft] = useState('');
  const [closureChecklist, setClosureChecklist] = useState<ClosureChecklistState>(
    createInitialClosureChecklist
  );
  const [closureError, setClosureError] = useState<string | null>(null);
  const [confirmingClosure, setConfirmingClosure] = useState(false);
  const [isMutatingTicket, setIsMutatingTicket] = useState(false);
  const [voidOutcome, setVoidOutcome] =
    useState<Exclude<ResolutionOutcome, 'resolved'>>('software_unresolved');
  const [isProcessingPaymentAction, setIsProcessingPaymentAction] = useState(false);
  const [reassignModalOpen, setReassignModalOpen] = useState(false);
  const [priceModalOpen, setPriceModalOpen] = useState(false);
  const [hardwareModalOpen, setHardwareModalOpen] = useState(false);
  const [isTogglingPause, setIsTogglingPause] = useState(false);
  const [reassignToast, setReassignToast] = useState<string | null>(null);
  const [copiedRecoveryUrl, setCopiedRecoveryUrl] = useState(false);
  const [isReleasingPriorityQueue, setIsReleasingPriorityQueue] = useState(false);
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const autoEmailTriggeredTicketRef = useRef<string | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [assistantData, setAssistantData] = useState<{
    checklist: string[];
    diagnosticSummary: string;
  } | null>(null);
  const isAdminOrOwner = operatorRole === 'owner' || operatorRole === 'admin';

  useEffect(() => {
    setSearchQuery(externalSearchQuery);
  }, [externalSearchQuery]);

  useEffect(() => {
    setStatusFilter('all');
    setSearchQuery(externalSearchQuery);
    setConfirmingClosure(false);
    setClosureError(null);
    setAssistantData(null);
  }, [organizationId]);

  const filteredTickets = sortTicketsByUrgencyAndSla(
    tickets.filter((ticket) => {
      const matchesStatus =
        statusFilter === 'all' ||
        ticket.status === statusFilter ||
        (statusFilter === 'paused_connection_lost' &&
          isPausedOrReconnectingStatus(ticket.status));
      const q = searchQuery.trim().toLowerCase();
      const matchesQuery =
        !q ||
        ticket.ticket_code.toLowerCase().includes(q) ||
        ticket.client_name.toLowerCase().includes(q) ||
        ticket.category.toLowerCase().includes(q) ||
        ticket.problem_description.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    })
  );

  const activeTicket = selectedTicketId
    ? tickets.find((t) => t.id === selectedTicketId) ?? null
    : null;

  useEffect(() => {
    if (!activeTicket) {
      setResolutionDraft('');
      setClosureChecklist(createInitialClosureChecklist());
      setClosureError(null);
      setConfirmingClosure(false);
      setAssistantData(null);
      return;
    }
    setResolutionDraft(activeTicket.resolution_notes ?? '');
    setClosureChecklist(createInitialClosureChecklist());
    setClosureError(null);
    setConfirmingClosure(false);
    setCopiedId(false);
    setCopiedRecoveryUrl(false);
    setAssistantData(null);
  }, [activeTicket?.id]);

  const activePriorityReturnUntil =
    activeTicket?.diagnostic_snapshot?.priority_return_until ?? null;
  const isPriorityReturnActive = Boolean(
    activeTicket?.status === 'in_progress' &&
      activePriorityReturnUntil &&
      Date.parse(activePriorityReturnUntil) > nowTickMs
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const needsTick =
      activeTicket?.status === 'reconnecting_standby' ||
      Boolean(
        activeTicket?.status === 'in_progress' &&
          activePriorityReturnUntil &&
          Date.parse(activePriorityReturnUntil) > Date.now()
      );
    if (!needsTick) return;
    setNowTickMs(Date.now());
    const interval = window.setInterval(() => setNowTickMs(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [activeTicket?.id, activeTicket?.status, activeTicket?.reconnection_deadline_at, activePriorityReturnUntil]);

  useEffect(() => {
    if (!activeTicket || activeTicket.status !== 'reconnecting_standby') return;
    if (activeTicket.recovery_email_sent_at) return;
    if (!activeTicket.reconnection_deadline_at) return;
    const countdown = formatCountdownMmSs(activeTicket.reconnection_deadline_at, nowTickMs);
    if (!countdown.expired) return;
    if (autoEmailTriggeredTicketRef.current === activeTicket.id) return;
    autoEmailTriggeredTicketRef.current = activeTicket.id;

    void (async () => {
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (isSupabaseConfigured()) {
          const client = getSupabaseClient();
          const sessionRes = client ? await client.auth.getSession() : null;
          const token = sessionRes?.data.session?.access_token;
          if (token) headers.Authorization = `Bearer ${token}`;
        }
        await fetch(
          `/api/tickets/${encodeURIComponent(activeTicket.ticket_code)}/send-recovery-email`,
          { method: 'POST', headers }
        );
      } catch {
        // El barrido del servidor también cubre el disparo idempotente
      }
    })();
  }, [
    activeTicket?.id,
    activeTicket?.ticket_code,
    activeTicket?.status,
    activeTicket?.reconnection_deadline_at,
    activeTicket?.recovery_email_sent_at,
    nowTickMs,
  ]);

  const handleCopyRecoveryLink = async (ticket: SupportTicket) => {
    let urlToCopy =
      typeof window !== 'undefined' && ticket.recovery_token
        ? buildRecoveryRoomUrl(window.location.origin, ticket.ticket_code, ticket.recovery_token)
        : typeof window !== 'undefined'
          ? `${window.location.origin}/sesion/${ticket.ticket_code}`
          : `/sesion/${ticket.ticket_code}`;

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (isSupabaseConfigured()) {
        const client = getSupabaseClient();
        const sessionRes = client ? await client.auth.getSession() : null;
        const token = sessionRes?.data.session?.access_token;
        if (token) headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch(
        `/api/tickets/${encodeURIComponent(ticket.ticket_code)}/send-recovery-email`,
        { method: 'POST', headers }
      );
      if (res.ok) {
        const json = (await res.json()) as { recoveryUrl?: string };
        if (json.recoveryUrl) urlToCopy = json.recoveryUrl;
      }
    } catch {
      // Usa el enlace local ya construido
    }

    try {
      await navigator.clipboard.writeText(urlToCopy);
    } catch {
      // Fallback silencioso
    }
    setCopiedRecoveryUrl(true);
    setReassignToast(`Enlace directo de recuperación copiado para #${ticket.ticket_code}.`);
    window.setTimeout(() => setCopiedRecoveryUrl(false), 2600);
  };

  const handleReleaseToPriorityQueue = async (ticket: SupportTicket) => {
    if (!onReassignTicket || isReleasingPriorityQueue) return;
    setIsReleasingPriorityQueue(true);
    try {
      const snapshotSummary =
        ticket.diagnostic_snapshot?.ai_diagnosis_summary ||
        ticket.ai_diagnosis_summary ||
        ticket.problem_description;
      const handoverNotes = `Cliente regresó tras reconexión automática (#${ticket.ticket_code}). Especialista original ocupado; se libera a cola prioritaria con diagnostic_snapshot íntegro: ${String(
        snapshotSummary ?? ''
      ).slice(0, 260)}`;
      const res = await onReassignTicket({
        ticketId: ticket.id,
        nextTechId: null,
        nextTechName: null,
        nextTechSpecialty: null,
        handoverNotes,
      });
      if (res.ok) {
        setReassignToast(
          res.summary ||
            `Ticket #${ticket.ticket_code} liberado a cola prioritaria con historial completo y sin doble cobro.`
        );
      }
    } finally {
      setIsReleasingPriorityQueue(false);
    }
  };

  const activeTicketMessages = activeTicket
    ? messages.filter((m) => m.ticket_id === activeTicket.id)
    : [];

  const formattedRustDesk = activeTicket?.rustdesk_id
    ? formatRustDeskId(activeTicket.rustdesk_id)
    : null;
  const rustdeskDeepLink = buildRustDeskDeepLink(activeTicket?.rustdesk_id);

  const assistantAgent = aiAgents.find(
    (a) => a.agent_key === 'ai_technician_assistant'
  );
  const assistantEnabled = assistantAgent ? assistantAgent.is_enabled : true;

  const reportAgent = aiAgents.find(
    (a) => a.agent_key === 'ai_report_generator'
  );
  const reportGeneratorEnabled = reportAgent ? reportAgent.is_enabled : true;
  const includePreventiveRule =
    reportAgent?.governance_rules.find((r) => r.id === 'r-rep-1')?.enabled ??
    true;

  const handleCopyRustDeskId = async (rawId: string) => {
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(rawId);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied && typeof document !== 'undefined') {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = rawId;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }

    setCopiedId(true);
    window.setTimeout(() => setCopiedId(false), 2200);
  };

  const handleGenerateAiReport = async () => {
    if (!activeTicket) return;
    setReportLoading(true);
    setClosureError(null);
    try {
      if (!reportGeneratorEnabled) {
        setResolutionDraft(
          buildStandardizedTechnicalReport({
            ticket: activeTicket,
            rootCause: activeTicket.ai_diagnosis_summary || activeTicket.problem_description,
            actionsTaken: resolutionDraft.trim() || undefined,
            preventiveRecommendations: includePreventiveRule
              ? undefined
              : 'N/A (regla preventiva desactivada por gobernanza).',
          })
        );
        return;
      }
      const res = await runAiReportGenerator(activeTicket, resolutionDraft, {
        includePreventive: includePreventiveRule,
      });
      setResolutionDraft(res.report);
    } finally {
      setReportLoading(false);
    }
  };

  const handleAskTechnicianAssistant = async () => {
    if (!activeTicket || !assistantEnabled) return;
    setAssistantLoading(true);
    try {
      const res = await runAiTechnicianAssistant(activeTicket);
      setAssistantData({
        checklist: res.checklist,
        diagnosticSummary: res.diagnosticSummary,
      });
    } finally {
      setAssistantLoading(false);
    }
  };

  const checklistReady = isClosureChecklistComplete(closureChecklist);
  const completedChecklistCount = MANDATORY_CLOSURE_CHECKLIST_ITEMS.filter(
    (item) => closureChecklist[item.key]
  ).length;

  const toggleChecklistItem = (key: ClosureChecklistKey) => {
    setClosureChecklist((prev) => ({ ...prev, [key]: !prev[key] }));
    if (closureError) setClosureError(null);
  };

  const handleRequestClosureConfirmation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket) return;
    if (!checklistReady) {
      setClosureError(
        'Completa los 4 puntos obligatorios del checklist de calidad antes de cerrar el ticket.'
      );
      return;
    }
    if (resolutionDraft.trim().length < 10) {
      setClosureError(
        'Describe brevemente qué se reparó o genera el informe con AI Report Generator.'
      );
      return;
    }
    setClosureError(null);
    setConfirmingClosure(true);
  };

  const handleConfirmCloseTicket = async () => {
    if (!activeTicket || !checklistReady) return;
    setIsMutatingTicket(true);
    try {
      let finalReport = resolutionDraft.trim();
      if (
        !finalReport.includes('INFORME TÉCNICO') ||
        !/Tiempo de respuesta SLA:/i.test(finalReport)
      ) {
        if (!reportGeneratorEnabled) {
          finalReport = buildStandardizedTechnicalReport({
            ticket: activeTicket,
            rootCause: activeTicket.ai_diagnosis_summary || activeTicket.problem_description,
            actionsTaken: finalReport,
            preventiveRecommendations: includePreventiveRule
              ? undefined
              : 'N/A (regla preventiva desactivada por gobernanza).',
          });
        } else {
          const aiRes = await runAiReportGenerator(activeTicket, finalReport, {
            includePreventive: includePreventiveRule,
          });
          finalReport = aiRes.report;
        }
        setResolutionDraft(finalReport);
      }
      await onResolveTicket(activeTicket.id, finalReport);
      setConfirmingClosure(false);
    } finally {
      setIsMutatingTicket(false);
    }
  };

  return (
    <div data-testid="tickets-inbox-view" className="space-y-6">
      {/* Page Intro + Filter Bar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Filtrar solicitudes por estado"
          className="flex flex-wrap items-center gap-2"
        >
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'ready_to_connect', label: 'Listos para conectar' },
              { id: 'in_progress', label: 'En curso' },
              { id: 'paused_connection_lost', label: 'Pausados' },
              { id: 'pending_client_confirmation', label: 'Esperando confirmación' },
              { id: 'waiting_payment', label: 'Pendiente' },
              { id: 'resolved', label: 'Resueltos' },
              { id: 'closed_hardware_fault', label: 'Fallo Hardware' },
              { id: 'refunded', label: 'Anulados' },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStatusFilter(tab.id)}
                className={`min-h-[44px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 text-xs font-semibold rounded-full border transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#2563EB] text-white border-[#2563EB] shadow-sm'
                    : 'bg-white text-[#64748B] border-[#E5E9F2] hover:text-[#0F172A] hover:border-slate-300'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full xl:w-80">
          <Search
            className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Filtrar solicitudes por código, cliente o falla"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filtrar RS-XXXX, cliente o falla..."
            className="w-full min-h-[44px] sm:min-h-0 rounded-full border border-[#E5E9F2] bg-white pl-10 pr-4 py-2 text-xs text-[#0F172A] placeholder:text-slate-500 focus:border-[#2563EB] focus:outline-none"
          />
        </div>
      </div>

      {/* Master-Detail Split View */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left List */}
        <div className="xl:col-span-5 space-y-3">
          <div className="flex items-center justify-between px-1 text-[11px] text-[#64748B]">
            <span className="font-semibold text-[#0F172A]">
              Cola priorizada por urgencia y SLA
            </span>
            <span className="tabular-nums">{filteredTickets.length} solicitudes</span>
          </div>
          {filteredTickets.length === 0 ? (
            <div className="bg-white border border-[#E5E9F2] rounded-xl p-8 text-center text-xs text-[#64748B] shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
              No hay solicitudes que coincidan con este filtro.
            </div>
          ) : (
            filteredTickets.map((ticket) => {
              const isSelected = activeTicket?.id === ticket.id;
              const priorityMeta = getPriorityMeta(
                deriveTicketPriority(ticket)
              );
              return (
                <button
                  key={ticket.id}
                  type="button"
                  onClick={() => onSelectTicket(ticket.id)}
                  className={`w-full text-left rounded-xl border p-4 space-y-3 transition-all shadow-[0_1px_3px_rgba(15,23,42,0.03)] ${
                    isSelected
                      ? 'bg-white border-[#2563EB] ring-2 ring-[#2563EB]/15'
                      : 'bg-white border-[#E5E9F2] hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-9 h-9 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#1D4ED8] text-xs font-bold flex items-center justify-center shrink-0">
                        {getInitials(ticket.client_name)}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0F172A] truncate">
                          {ticket.client_name}
                        </p>
                        <p className="text-[11px] font-medium text-[#64748B]">
                          <span className="font-mono font-semibold text-[#0F172A]">
                            {ticket.ticket_code}
                          </span>{' '}
                          · {ticket.os_type}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide shrink-0 ${priorityMeta.badgeClass}`}
                    >
                      {priorityMeta.label}
                    </span>
                  </div>

                  <p className="text-xs text-[#475569] line-clamp-2 leading-relaxed">
                    {ticket.problem_description}
                  </p>

                  <div className="pt-2.5 border-t border-[#E5E9F2] flex items-center justify-between gap-2 text-[11px]">
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-semibold ${getStatusBadgeClass(
                        ticket.status
                      )}`}
                    >
                      {getTicketStatusLabel(ticket.status)}
                    </span>
                    <span
                      className={
                        ticket.rustdesk_id
                          ? 'font-mono tabular-nums text-[#475569]'
                          : 'text-[#64748B]'
                      }
                    >
                      {ticket.rustdesk_id
                        ? formatRustDeskId(ticket.rustdesk_id)
                        : 'Sin ID RustDesk'}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Workspace */}
        {!activeTicket ? (
          <div
            data-testid="ticket-empty-selection"
            className="xl:col-span-7 bg-white border border-dashed border-[#CBD5E1] rounded-xl p-8 text-center space-y-2 shadow-[0_1px_3px_rgba(15,23,42,0.03)]"
          >
            <p className="text-sm font-bold text-[#0F172A]">
              Selecciona un ticket para ver su detalle
            </p>
            <p className="text-xs text-[#64748B]">
              Elige una solicitud de la lista o abre la bandeja con{' '}
              <code className="font-mono text-[#2563EB]">?ticket=RS-XXXX</code>.
            </p>
          </div>
        ) : (
          <div className="xl:col-span-7 space-y-6">
            <div className="bg-white border border-[#E5E9F2] rounded-xl p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-[#E5E9F2]">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono tabular-nums text-xs font-bold text-[#2563EB]">
                      {activeTicket.ticket_code}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        getPriorityMeta(deriveTicketPriority(activeTicket))
                          .badgeClass
                      }`}
                    >
                      {
                        getPriorityMeta(deriveTicketPriority(activeTicket))
                          .label
                      }
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${getStatusBadgeClass(
                        activeTicket.status
                      )}`}
                    >
                      {getTicketStatusLabel(activeTicket.status)}
                    </span>
                    {activeTicket.is_repeat_no_show ? (
                      <span
                        data-testid="repeat-no-show-badge"
                        className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300"
                      >
                        No-show repetido ({activeTicket.client_no_show_count ?? 2})
                      </span>
                    ) : (activeTicket.client_no_show_count ?? 0) > 0 ? (
                      <span
                        data-testid="prior-no-show-badge"
                        className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-800 border border-slate-300"
                      >
                        {activeTicket.client_no_show_count} no-show previo
                      </span>
                    ) : null}
                  </div>

                  <h2 className="text-xl font-bold text-[#0F172A]">
                    {activeTicket.client_name}
                  </h2>

                  <p className="text-xs text-[#64748B]">
                    {activeTicket.client_email} · {activeTicket.os_type} ·{' '}
                    {formatCategoryForOs(activeTicket.category, activeTicket.os_type)} ·{' '}
                    {activeTicket.service_tier} ($
                    {getServiceTierPriceUsd(activeTicket.service_tier)} USD ·{' '}
                    {getPaymentStatusLabel(activeTicket.payment_status)})
                    {activeTicket.assigned_technician_name
                      ? ` · Técnico: ${activeTicket.assigned_technician_name}`
                      : ''}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onInspectConnectionRoom(activeTicket)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F172A] bg-[#F8FAFC] border border-[#E5E9F2] hover:border-[#2563EB] rounded-lg transition-colors self-start whitespace-nowrap"
                >
                  <span>Sala /sesion/{activeTicket.ticket_code}</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <h3 className="text-xs font-semibold text-[#64748B] uppercase tracking-wider">
                    Problema reportado
                  </h3>
                  <p className="text-sm text-[#0F172A] mt-1 leading-relaxed">
                    {activeTicket.problem_description}
                  </p>
                </div>

                {/* AI Receptionist + Technician Assistant Box */}
                <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E5E9F2] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#0F172A]">
                      <span className="inline-flex items-center gap-1.5">
                        <Sparkles
                          className="w-3.5 h-3.5 text-[#2563EB]"
                          aria-hidden="true"
                        />
                        <span>Diagnóstico AI Receptionist</span>
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[10px] font-semibold text-[#1D4ED8]">
                        ✦ Generado por IA
                      </span>
                      {activeTicket.human_reviewed_at && activeTicket.human_reviewed_by && (
                        <span
                          data-testid="inbox-human-reviewed-badge"
                          className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-800"
                        >
                          Revisado por {activeTicket.human_reviewed_by}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      {onMarkHumanReviewed && !activeTicket.human_reviewed_at && (
                        <button
                          type="button"
                          data-testid="mark-human-reviewed-btn"
                          onClick={() => void onMarkHumanReviewed(activeTicket.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-900"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Marcar como revisado</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={assistantLoading || !assistantEnabled}
                        onClick={() => void handleAskTechnicianAssistant()}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] disabled:text-slate-500"
                      >
                        {assistantLoading ? (
                          <Loader2
                            className="w-3.5 h-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <Bot className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {assistantEnabled
                            ? 'AI Technician Assistant'
                            : 'Asistente IA pausado'}
                        </span>
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-[#475569] leading-relaxed">
                    {activeTicket.ai_diagnosis_summary}
                  </p>

                  {assistantData && (
                    <div className="mt-2 pt-2.5 border-t border-[#E5E9F2] space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-[#0F172A]">
                          Checklist sugerido:
                        </p>
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 text-[10px] font-semibold text-[#1D4ED8]">
                          ✦ Generado por IA
                        </span>
                      </div>
                      <ul className="space-y-1 text-xs text-[#475569] list-disc pl-4">
                        {assistantData.checklist.map((step, i) => (
                          <li key={i}>{step}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>

              {/* Soft-Blue RustDesk 9-Digit Connection Box (Dashboard V1 Style) */}
              <div className="p-5 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#1E40AF]">
                      ID de RustDesk del Cliente (
                      {activeTicket.agent_type === 'installed'
                        ? 'Host Instalado'
                        : 'Agente Temporal'}
                      )
                    </p>
                    <p className="font-mono tabular-nums text-2xl font-bold tracking-wider text-[#0F172A] mt-0.5">
                      {formattedRustDesk ?? 'Pendiente de registro'}
                    </p>
                  </div>

                  <span
                    className={`px-3 py-1 rounded-full text-xs font-semibold ${getStatusBadgeClass(
                      activeTicket.status
                    )}`}
                  >
                    {getTicketStatusLabel(activeTicket.status)}
                  </span>
                </div>

                {formattedRustDesk && rustdeskDeepLink ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyRustDeskId(activeTicket.rustdesk_id ?? '')
                        }
                        className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#0F172A] bg-white hover:bg-slate-50 border border-[#BFDBFE] rounded-xl transition-colors whitespace-nowrap"
                      >
                        <Copy className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                        <span>
                          {copiedId ? '¡Copiado!' : 'Copiar ID'}
                        </span>
                      </button>

                      <a
                        href={rustdeskDeepLink}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl transition-colors whitespace-nowrap shadow-sm"
                      >
                        <ExternalLink className="w-4 h-4" aria-hidden="true" />
                        <span>Conectar vía RustDesk</span>
                      </a>
                    </div>
                    <p className="text-[11px] text-[#1E3A8A]">
                      ¿Sin cliente RustDesk en este navegador o en móvil? Usa «Copiar ID» y pégalo manualmente en la app oficial de RustDesk.
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-[#1E3A8A]">
                    El cliente aún no vincula su ID de 9 dígitos en{' '}
                    <span className="font-mono font-semibold">
                      /sesion/{activeTicket.ticket_code}
                    </span>
                    .
                  </p>
                )}

                <div className="pt-3 border-t border-[#BFDBFE] flex flex-wrap items-center gap-2.5">
                  {activeTicket.payment_status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => void onMarkPaymentPaid(activeTicket.id)}
                      className="px-3 py-1.5 text-xs font-semibold text-[#0F172A] bg-white border border-[#BFDBFE] hover:bg-blue-50 rounded-lg transition-colors"
                    >
                      Verificar estado de pago
                    </button>
                  )}
                  {activeTicket.status !== 'in_progress' &&
                    !isPausedOrReconnectingStatus(activeTicket.status) &&
                    activeTicket.status !== 'pending_client_confirmation' &&
                    activeTicket.status !== 'resolved' &&
                    activeTicket.status !== 'closed_hardware_fault' &&
                    activeTicket.status !== 'closed_partial' &&
                    activeTicket.status !== 'refunded' && (
                      <button
                        type="button"
                        onClick={() => void onStartSession(activeTicket.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#059669] bg-[#D1FAE5] hover:bg-emerald-200/70 rounded-lg transition-colors"
                      >
                        <Play className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Iniciar Sesión Activa</span>
                      </button>
                    )}
                  {onReassignTicket &&
                    canReassignOrEscalateTicket(
                      activeTicket,
                      operatorRole,
                      currentOperatorUserId
                    ) && (
                      <button
                        type="button"
                        data-testid="open-reassign-ticket-btn"
                        onClick={() => setReassignModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] bg-white hover:bg-blue-50 border border-[#BFDBFE] rounded-lg transition-colors cursor-pointer"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Reasignar / Escalar</span>
                      </button>
                    )}
                  {onProposePriceAdjustment &&
                    canReassignOrEscalateTicket(
                      activeTicket,
                      operatorRole,
                      currentOperatorUserId
                    ) &&
                    getServiceTierPriceUsd(activeTicket.service_tier) < 39 &&
                    activeTicket.price_adjustment_proposal?.status !== 'pending' && (
                      <button
                        type="button"
                        data-testid="open-price-adjustment-btn"
                        onClick={() => setPriceModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B1528] bg-white hover:bg-slate-50 border border-[#BFDBFE] rounded-lg transition-colors cursor-pointer"
                      >
                        <DollarSign className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                        <span>Proponer ajuste de tarifa</span>
                      </button>
                    )}
                  {onTogglePauseConnection &&
                    canReassignOrEscalateTicket(
                      activeTicket,
                      operatorRole,
                      currentOperatorUserId
                    ) && (
                      <button
                        type="button"
                        disabled={isTogglingPause}
                        data-testid="toggle-pause-connection-btn"
                        onClick={async () => {
                          setIsTogglingPause(true);
                          try {
                            const action = isPausedOrReconnectingStatus(activeTicket.status)
                              ? 'resume'
                              : 'pause';
                            const res = await onTogglePauseConnection(
                              activeTicket.id,
                              action
                            );
                            if (res.ok && res.summary) {
                              setReassignToast(res.summary);
                            }
                          } finally {
                            setIsTogglingPause(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {isPausedOrReconnectingStatus(activeTicket.status) ? (
                          <Play className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {isPausedOrReconnectingStatus(activeTicket.status)
                            ? 'Reanudar sesión'
                            : 'Pausar por interrupción de red/energía'}
                        </span>
                      </button>
                    )}
                  {onCloseHardwareFault &&
                    canReassignOrEscalateTicket(
                      activeTicket,
                      operatorRole,
                      currentOperatorUserId
                    ) && (
                      <button
                        type="button"
                        data-testid="open-hardware-fault-btn"
                        onClick={() => setHardwareModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors cursor-pointer"
                      >
                        <Cpu className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Cerrar por Fallo de Hardware</span>
                      </button>
                    )}
                </div>

                {activeTicket.price_adjustment_proposal && (
                  <div
                    role="status"
                    data-testid="inbox-price-adjustment-banner"
                    className={`rounded-xl border px-3.5 py-2.5 text-xs space-y-1 ${
                      activeTicket.price_adjustment_proposal.status === 'approved'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                        : activeTicket.price_adjustment_proposal.status === 'rejected'
                          ? 'border-slate-300 bg-slate-100 text-slate-800'
                          : 'border-blue-200 bg-white text-[#0B1528]'
                    }`}
                  >
                    <p className="font-semibold">
                      {activeTicket.price_adjustment_proposal.status === 'pending'
                        ? `Propuesta de ajuste enviada al cliente: ${activeTicket.price_adjustment_proposal.current_tier} → ${activeTicket.price_adjustment_proposal.proposed_tier} (esperando autorización)`
                        : activeTicket.price_adjustment_proposal.status === 'approved'
                          ? `Ajuste autorizado por el cliente: nueva tarifa ${activeTicket.price_adjustment_proposal.proposed_tier}`
                          : `El cliente rechazó el ajuste a ${activeTicket.price_adjustment_proposal.proposed_tier} y mantiene ${activeTicket.service_tier}`}
                    </p>
                    <p className="text-[11px] opacity-85">
                      Justificación: {activeTicket.price_adjustment_proposal.justification}
                    </p>
                  </div>
                )}

                {/* Estado reconnecting_standby: banner ámbar con cuenta regresiva en vivo MM:SS */}
                {activeTicket.status === 'reconnecting_standby' && (
                  <div
                    role="status"
                    data-testid="inbox-standby-banner"
                    className="rounded-xl border-2 border-amber-400 bg-amber-50 px-4 py-3 text-xs text-amber-950 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 font-bold text-amber-950">
                        <WifiOff className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                        <span>Cliente desconectado — Espera activa</span>
                      </span>
                      <span
                        data-testid="standby-countdown-badge"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-amber-300 font-mono font-bold text-amber-950 tabular-nums"
                      >
                        <Clock className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                        <span>
                          {formatCountdownMmSs(activeTicket.reconnection_deadline_at, nowTickMs).label}
                        </span>
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-900 leading-relaxed">
                      Historial del chat y diagnóstico guardados en <span className="font-mono">diagnostic_snapshot</span>. Si el cliente recupera red antes de que venza el contador, la sesión se reanudará automáticamente; al vencer los 5 min se enviará el correo automático de recuperación.
                    </p>
                  </div>
                )}

                {/* Estado paused_disconnected (> 5 min): correo enviado y especialista libre */}
                {activeTicket.status === 'paused_disconnected' && (
                  <div
                    role="status"
                    data-testid="inbox-paused-disconnected-banner"
                    className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 space-y-2"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <p className="font-bold flex items-center gap-1.5">
                          <Mail className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                          <span>Sesión en pausa · Correo de recuperación enviado al cliente</span>
                        </p>
                        <p className="text-[11px] text-amber-900 leading-relaxed">
                          SLA y autocobro congelados por 24 h sin doble cobro. Puedes atender otros tickets libremente; recibirás una alerta prioritaria de 3 min en cuanto el cliente regrese.
                        </p>
                      </div>
                      <button
                        type="button"
                        data-testid="copy-recovery-link-btn"
                        onClick={() => void handleCopyRecoveryLink(activeTicket)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-[11px] font-semibold text-[#0B1528] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                        <span>
                          {copiedRecoveryUrl
                            ? '¡Enlace copiado!'
                            : 'Copiar enlace de recuperación'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Retorno del cliente tras recuperación: ventana prioritaria 3 minutos + liberación 1 clic */}
                {isPriorityReturnActive && (
                  <div
                    role="status"
                    data-testid="inbox-client-returned-banner"
                    className="rounded-xl border-2 border-emerald-400 bg-emerald-50 px-4 py-3 text-xs text-emerald-950 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 font-bold text-emerald-950">
                        <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" aria-hidden="true" />
                        <span>
                          ¡Cliente de vuelta! Sesión reanudada (reconexión #{activeTicket.reconnection_attempts ?? 1})
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white border border-emerald-300 font-mono font-bold text-emerald-900 tabular-nums">
                        <Clock className="w-3.5 h-3.5 text-[#10B981]" aria-hidden="true" />
                        <span>
                          Ventana prioritaria {formatCountdownMmSs(activePriorityReturnUntil, nowTickMs).label}
                        </span>
                      </span>
                    </div>
                    <p className="text-[11px] text-emerald-900 leading-relaxed">
                      El cliente restauró el chat y el contexto previo del diagnóstico. Retoma el chat/RustDesk ahora o libera el ticket en 1 clic a la cola prioritaria si estás atendiendo otra sesión.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {rustdeskDeepLink && (
                        <a
                          href={rustdeskDeepLink}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[11px] font-semibold transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Retomar RustDesk</span>
                        </a>
                      )}
                      {onReassignTicket && (
                        <button
                          type="button"
                          disabled={isReleasingPriorityQueue}
                          data-testid="release-priority-queue-btn"
                          onClick={() => void handleReleaseToPriorityQueue(activeTicket)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-950 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-60"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5 text-[#10B981]" aria-hidden="true" />
                          <span>
                            {isReleasingPriorityQueue
                              ? 'Liberando a cola prioritaria...'
                              : 'Liberar a cola prioritaria (1 clic)'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {activeTicket.status === 'paused_connection_lost' && (
                  <div
                    role="status"
                    data-testid="inbox-paused-banner"
                    className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 space-y-1"
                  >
                    <p className="font-semibold">
                      Sesión pausada por interrupción de red/energía · SLA y pre-autorización congelados
                    </p>
                    <p className="text-[11px] text-amber-900">
                      El cliente puede reconectar sin doble cobro desde{' '}
                      <span className="font-mono font-semibold">
                        /sesion/{activeTicket.ticket_code}
                      </span>
                      {activeTicket.reconnect_expires_at
                        ? ` hasta ${new Date(activeTicket.reconnect_expires_at).toLocaleString(
                            'es-EC',
                            { dateStyle: 'short', timeStyle: 'short' }
                          )}`
                        : ' durante las próximas 24 horas'}
                      .
                    </p>
                  </div>
                )}

                {activeTicket.status === 'closed_partial' && (
                  <div
                    role="status"
                    data-testid="inbox-closed-partial-banner"
                    className="rounded-xl border border-slate-300 bg-slate-100 px-3.5 py-2.5 text-xs text-slate-800 space-y-1"
                  >
                    <p className="font-semibold text-[#0B1528]">
                      Cierre parcial automático · Ventana de 24 h superada sin reconexión ($0 USD)
                    </p>
                    <p className="text-[11px] text-slate-700">
                      Pre-autorización anulada automáticamente e informe parcial archivado en las notas de resolución.
                    </p>
                  </div>
                )}

                {reassignToast && (
                  <div
                    role="status"
                    data-testid="reassign-toast"
                    className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900"
                  >
                    <span className="flex items-center gap-2 font-medium">
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-[#10B981]" aria-hidden="true" />
                      <span>{reassignToast}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setReassignToast(null)}
                      aria-label="Cerrar notificación"
                      className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}

                {activeTicket.dispute_reason && (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-950"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" aria-hidden="true" />
                    <div>
                      <p className="font-semibold">Garantía / Disputa reportada por el cliente</p>
                      <p className="mt-0.5 text-amber-900">{activeTicket.dispute_reason}</p>
                    </div>
                  </div>
                )}

                {/* Controles administrativos de Pre-Autorización / Captura 48 h / Void (ADR-06) */}
                {isAdminOrOwner &&
                  (activeTicket.payment_status === 'authorized' ||
                    activeTicket.status === 'pending_client_confirmation') &&
                  activeTicket.status !== 'resolved' &&
                  activeTicket.status !== 'refunded' && (
                    <div
                      data-testid="admin-payment-hold-controls"
                      className="pt-3 border-t border-[#BFDBFE] space-y-2.5"
                    >
                      <p className="text-[11px] font-bold uppercase tracking-wide text-[#1E40AF]">
                        Gestión de retención pre-autorizada (Admin)
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        {onAutoCaptureTicket && (
                          <button
                            type="button"
                            disabled={isProcessingPaymentAction}
                            data-testid="admin-auto-capture-btn"
                            onClick={async () => {
                              setIsProcessingPaymentAction(true);
                              try {
                                await onAutoCaptureTicket(activeTicket.id);
                              } finally {
                                setIsProcessingPaymentAction(false);
                              }
                            }}
                            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 rounded-lg transition-colors cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Capturar pago (Auto-captura 48 h)</span>
                          </button>
                        )}
                      </div>

                      {onVoidAuthorizationTicket && (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                          <select
                            aria-label="Motivo de anulación de retención"
                            value={voidOutcome}
                            onChange={(e) =>
                              setVoidOutcome(
                                e.target.value as Exclude<ResolutionOutcome, 'resolved'>
                              )
                            }
                            className="rounded-lg border border-[#BFDBFE] bg-white px-2.5 py-1.5 text-xs text-[#0F172A]"
                          >
                            <option value="software_unresolved">
                              Incidencia de software no resuelta
                            </option>
                            <option value="hardware_fault">
                              Falla física de hardware
                            </option>
                            <option value="client_absent">
                              Cliente ausente / sin respuesta
                            </option>
                          </select>
                          <button
                            type="button"
                            disabled={isProcessingPaymentAction}
                            data-testid="admin-void-auth-btn"
                            onClick={async () => {
                              setIsProcessingPaymentAction(true);
                              try {
                                await onVoidAuthorizationTicket(
                                  activeTicket.id,
                                  voidOutcome
                                );
                              } finally {
                                setIsProcessingPaymentAction(false);
                              }
                            }}
                            className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <span>No resuelto — Anular retención ($0 comisión)</span>
                          </button>
                          {onMarkClientNoShow && (
                            <button
                              type="button"
                              disabled={isProcessingPaymentAction}
                              data-testid="mark-no-show-btn"
                              onClick={async () => {
                                setIsProcessingPaymentAction(true);
                                try {
                                  await onMarkClientNoShow(activeTicket.id);
                                } finally {
                                  setIsProcessingPaymentAction(false);
                                }
                              }}
                              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <span>Registrar no se presentó (No-show)</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
              </div>
            </div>

            {/* Live Chat + AI Report Generator Closure */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              <TicketChatPanel
                ticketId={activeTicket.id}
                ticketCode={activeTicket.ticket_code}
                messages={activeTicketMessages}
                currentRole="technician"
                senderId={activeTicket.assigned_technician_id}
                senderLabel={activeTicket.assigned_technician_name || 'Técnico Especialista'}
                disabled={activeTicket.status === 'resolved'}
                onSendMessage={(text) =>
                  void onSendTechnicianMessage(activeTicket.id, text)
                }
              />

              <form
                onSubmit={handleRequestClosureConfirmation}
                noValidate
                data-testid="ticket-closure-form"
                className="bg-white border border-[#E5E9F2] rounded-xl p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <FileText
                      className="w-4 h-4 text-[#2563EB] shrink-0"
                      aria-hidden="true"
                    />
                    <h3 className="text-sm font-bold text-[#0F172A]">
                      Cierre e Informe IA
                    </h3>
                    <span className="inline-flex items-center px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[10px] font-semibold text-[#1D4ED8]">
                      ✦ Generado por IA
                    </span>
                    {activeTicket.human_reviewed_at && activeTicket.human_reviewed_by && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-800">
                        Revisado por {activeTicket.human_reviewed_by}
                      </span>
                    )}
                  </div>

                  {activeTicket.status !== 'resolved' &&
                    activeTicket.status !== 'closed_hardware_fault' &&
                    activeTicket.status !== 'refunded' && (
                      <button
                        type="button"
                        disabled={reportLoading}
                        onClick={() => void handleGenerateAiReport()}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap"
                      >
                        {reportLoading ? (
                          <Loader2
                            className="w-3.5 h-3.5 animate-spin shrink-0"
                            aria-hidden="true"
                          />
                        ) : (
                          <Sparkles
                            className="w-3.5 h-3.5 shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <span>
                          {reportLoading
                            ? 'Generando...'
                            : reportGeneratorEnabled
                            ? 'AI Report Generator'
                            : 'Plantilla estándar'}
                        </span>
                      </button>
                    )}
                </div>

                {/* Escenario 6: Checklist obligatorio de 4 puntos antes de habilitar cierre */}
                {activeTicket.status !== 'resolved' &&
                  activeTicket.status !== 'closed_hardware_fault' &&
                  activeTicket.status !== 'refunded' &&
                  activeTicket.status !== 'pending_client_confirmation' && (
                    <div
                      data-testid="mandatory-closure-checklist"
                      className="rounded-xl border border-[#E5E9F2] bg-[#F8FAFC] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-[#0B1528]">
                          Checklist obligatorio de atención
                        </p>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                            checklistReady
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {completedChecklistCount}/4 completados
                        </span>
                      </div>
                      <div className="space-y-2">
                        {MANDATORY_CLOSURE_CHECKLIST_ITEMS.map((item) => (
                          <label
                            key={item.key}
                            className="flex items-start gap-2.5 cursor-pointer text-xs text-[#0F172A]"
                          >
                            <input
                              type="checkbox"
                              checked={closureChecklist[item.key]}
                              onChange={() => toggleChecklistItem(item.key)}
                              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                            />
                            <span className="leading-snug">
                              <strong className="font-semibold">{item.label}</strong>
                              <span className="block text-[11px] text-slate-600">
                                {item.hint}
                              </span>
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                <div>
                  <label
                    htmlFor="resolution-notes"
                    className="block text-xs font-medium text-[#64748B] mb-1.5"
                  >
                    Informe técnico estandarizado (SLA, duración, causa raíz, acciones y prevención)
                  </label>
                  <textarea
                    id="resolution-notes"
                    rows={6}
                    value={resolutionDraft}
                    disabled={
                      activeTicket.status === 'resolved' ||
                      activeTicket.status === 'closed_hardware_fault'
                    }
                    onChange={(e) => {
                      setResolutionDraft(e.target.value);
                      if (closureError) setClosureError(null);
                    }}
                    placeholder="Describe causa raíz y acciones ejecutadas o genera el informe estandarizado..."
                    className="w-full rounded-xl border border-[#E5E9F2] px-3.5 py-2.5 text-xs text-[#0F172A] placeholder:text-slate-500 focus:border-[#2563EB] focus:outline-none disabled:bg-[#F8FAFC] disabled:text-[#64748B]"
                  />
                  {closureError && (
                    <p
                      role="alert"
                      className="mt-1.5 text-xs font-medium text-[#DC2626]"
                    >
                      {closureError}
                    </p>
                  )}
                </div>

                {activeTicket.status === 'resolved' ||
                activeTicket.status === 'refunded' ||
                activeTicket.status === 'closed_hardware_fault' ? (
                  <div className="pt-2 border-t border-[#E5E9F2] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div
                        className={`flex items-center gap-2 text-xs font-semibold ${
                          activeTicket.status === 'closed_hardware_fault'
                            ? 'text-rose-800'
                            : activeTicket.status === 'refunded'
                              ? 'text-slate-700'
                              : 'text-[#059669]'
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        <span>
                          {activeTicket.status === 'closed_hardware_fault'
                            ? 'Cerrado por Fallo de Hardware · Auto-void $0 e Informe Oficial emitido'
                            : activeTicket.status === 'refunded'
                              ? 'Ticket anulado · Retención liberada ($0 comisión)'
                              : 'Ticket Resuelto y confirmado'}
                        </span>
                      </div>
                      {typeof activeTicket.client_rating === 'number' && (
                        <p className="text-[11px] text-slate-600 tabular-nums">
                          Evaluación del cliente: <strong>{activeTicket.client_rating}★</strong>
                          {activeTicket.client_feedback
                            ? ` · «${activeTicket.client_feedback}»`
                            : ''}
                        </p>
                      )}
                    </div>

                    {activeTicket.status === 'resolved' && (
                      <button
                        type="button"
                        disabled={isMutatingTicket}
                        onClick={() => void onReopenTicket(activeTicket.id)}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F172A] bg-[#F8FAFC] hover:bg-slate-100 border border-[#E5E9F2] rounded-lg transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Reabrir</span>
                      </button>
                    )}
                  </div>
                ) : activeTicket.status === 'pending_client_confirmation' ? (
                  <div
                    data-testid="pending-client-confirmation-notice"
                    className="p-4 rounded-xl bg-indigo-50/80 border border-indigo-200 space-y-2"
                  >
                    <p className="text-xs font-bold text-indigo-950">
                      Esperando confirmación y evaluación 1–5★ del cliente
                    </p>
                    <p className="text-[11px] text-indigo-900 leading-relaxed">
                      El informe ya está visible en la Sala de Conexión del cliente. El cobro se capturará al confirmar o por auto-captura tras 48 h
                      {activeTicket.auto_capture_at
                        ? ` (${new Date(activeTicket.auto_capture_at).toLocaleString('es-EC', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })})`
                        : ''}
                      .
                    </p>
                  </div>
                ) : confirmingClosure ? (
                  <div
                    data-testid="closure-confirm-bar"
                    className="p-4 rounded-xl bg-[#FEF3C7]/60 border border-[#FDE68A] space-y-3"
                  >
                    <p className="text-xs font-semibold text-[#92400E]">
                      ¿Enviar resolución del ticket {activeTicket.ticket_code} para
                      doble confirmación del cliente (ventana de 48 h)?
                    </p>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={isMutatingTicket}
                        onClick={() => setConfirmingClosure(false)}
                        className="px-3 py-1.5 text-xs font-medium text-[#475569] bg-white border border-[#E5E9F2] hover:bg-slate-50 rounded-lg transition-colors"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={isMutatingTicket}
                        onClick={() => void handleConfirmCloseTicket()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-400 rounded-lg transition-colors"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {isMutatingTicket
                            ? 'Enviando...'
                            : 'Enviar para confirmación'}
                        </span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="submit"
                    disabled={!checklistReady}
                    data-testid="resolve-incident-btn"
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed rounded-xl transition-colors shadow-sm cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {checklistReady
                        ? 'Resolver incidencia'
                        : `Completa el checklist (${completedChecklistCount}/4) para cerrar`}
                    </span>
                  </button>
                )}
              </form>
            </div>
          </div>
        )}
      </div>
      {reassignModalOpen && activeTicket && onReassignTicket && (
        <TicketReassignModal
          ticket={activeTicket}
          members={members}
          onClose={() => setReassignModalOpen(false)}
          onConfirm={async (payload) => {
            const result = await onReassignTicket(payload);
            if (result.ok) {
              setReassignToast(
                result.summary ??
                  'Reasignación registrada con notas de traspaso y sin doble cobro.'
              );
            }
            return result;
          }}
        />
      )}
      {priceModalOpen && activeTicket && onProposePriceAdjustment && (
        <PriceAdjustmentProposalModal
          ticket={activeTicket}
          onClose={() => setPriceModalOpen(false)}
          onConfirm={async (payload) => {
            const result = await onProposePriceAdjustment(payload);
            if (result.ok) {
              setReassignToast(
                result.summary ??
                  'Propuesta de ajuste enviada al cliente. Esperando autorización explícita.'
              );
            }
            return result;
          }}
        />
      )}
      {hardwareModalOpen && activeTicket && onCloseHardwareFault && (
        <HardwareFaultCloseModal
          ticket={activeTicket}
          onClose={() => setHardwareModalOpen(false)}
          onConfirm={async (payload) => {
            const result = await onCloseHardwareFault(payload);
            if (result.ok) {
              setReassignToast(
                result.summary ??
                  'Cerrado por Fallo de Hardware ($0 auto-void) con Informe Oficial emitido.'
              );
            }
            return result;
          }}
        />
      )}
    </div>
  );
}

