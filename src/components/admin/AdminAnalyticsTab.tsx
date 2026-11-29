import React, { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  Clock,
  Cookie,
  Download,
  FileJson,
  FileSpreadsheet,
  HardDrive,
  Monitor,
  MousePointerClick,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Star,
  Tablet,
  ThumbsDown,
  ThumbsUp,
  TrendingUp,
  WifiOff,
} from 'lucide-react';
import type {
  AiAgentConfig,
  AiInteractionRecord,
  AnalyticsDateRange,
  AuditLogEntry,
  BehavioralEventRecord,
  RemoteSessionRecord,
  SupportTicket,
  TicketMessage,
} from '../../types/support';
import {
  buildAnalyticsExportCsv,
  buildAnalyticsExportJson,
  buildChargebackEvidencePackage,
  computeAiReceptionistAnalytics,
  computeOperationalContingencyAnalytics,
  filterByDateRange,
} from '../../utils/adminLogic';
import { computeBehaviorAnalyticsSummary } from '../../utils/analyticsTracker';
import { hasAnalyticsConsent } from '../../utils/cookieConsent';
import { getPaymentStatusLabel, getTicketStatusLabel } from '../../utils/ticketLogic';

interface AdminAnalyticsTabProps {
  events: BehavioralEventRecord[];
  tickets: SupportTicket[];
  sessions: RemoteSessionRecord[];
  messages: TicketMessage[];
  auditLogs: AuditLogEntry[];
  aiAgents: AiAgentConfig[];
  aiInteractions: AiInteractionRecord[];
  onRefreshEvents: () => void;
}

const RANGE_OPTIONS: Array<{ id: AnalyticsDateRange; label: string }> = [
  { id: '7d', label: '7d' },
  { id: '30d', label: '30d' },
  { id: '90d', label: '90d' },
  { id: 'all', label: 'Todo' },
];

function triggerTextDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const AdminAnalyticsTab: React.FC<AdminAnalyticsTabProps> = ({
  events,
  tickets,
  sessions,
  messages,
  auditLogs,
  aiAgents,
  aiInteractions,
  onRefreshEvents,
}) => {
  const [dateRange, setDateRange] = useState<AnalyticsDateRange>('30d');
  const [selectedDisputeTicketId, setSelectedDisputeTicketId] = useState<string>('');
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const analyticsConsented = hasAnalyticsConsent();

  const filteredEvents = useMemo(
    () => filterByDateRange(events, dateRange),
    [events, dateRange]
  );
  const filteredTickets = useMemo(
    () => filterByDateRange(tickets, dateRange),
    [tickets, dateRange]
  );
  const filteredInteractions = useMemo(
    () => filterByDateRange(aiInteractions, dateRange),
    [aiInteractions, dateRange]
  );

  const behavior = useMemo(
    () => computeBehaviorAnalyticsSummary(filteredEvents),
    [filteredEvents]
  );

  const aiSummary = useMemo(
    () => computeAiReceptionistAnalytics(filteredInteractions, aiAgents, filteredTickets),
    [filteredInteractions, aiAgents, filteredTickets]
  );

  const operations = useMemo(
    () => computeOperationalContingencyAnalytics(filteredTickets, sessions, auditLogs),
    [filteredTickets, sessions, auditLogs]
  );

  const totalDevices = Math.max(
    1,
    behavior.byDevice.desktop + behavior.byDevice.tablet + behavior.byDevice.mobile
  );

  const deviceItems = [
    {
      label: 'Desktop',
      count: behavior.byDevice.desktop,
      pct: Math.round((behavior.byDevice.desktop / totalDevices) * 100),
      icon: Monitor,
      color: 'bg-[#2563EB]',
    },
    {
      label: 'Tablet (Lenovo Tab P12 / iPad)',
      count: behavior.byDevice.tablet,
      pct: Math.round((behavior.byDevice.tablet / totalDevices) * 100),
      icon: Tablet,
      color: 'bg-[#0B1528]',
    },
    {
      label: 'Móvil',
      count: behavior.byDevice.mobile,
      pct: Math.round((behavior.byDevice.mobile / totalDevices) * 100),
      icon: Smartphone,
      color: 'bg-[#10B981]',
    },
  ];

  const maxElementClicks = Math.max(
    1,
    ...behavior.topElements.map((item) => item.clicks)
  );

  // Order tickets for chargeback evidence panel: disputed/refunded first, then paid/authorized
  const evidenceCandidates = useMemo(() => {
    return [...tickets].sort((a, b) => {
      const aScore =
        (a.disputed_at || a.dispute_reason ? 4 : 0) +
        (a.payment_status === 'refunded' ? 3 : 0) +
        (a.payment_status === 'paid' ? 2 : 0) +
        (a.payment_status === 'authorized' ? 1 : 0);
      const bScore =
        (b.disputed_at || b.dispute_reason ? 4 : 0) +
        (b.payment_status === 'refunded' ? 3 : 0) +
        (b.payment_status === 'paid' ? 2 : 0) +
        (b.payment_status === 'authorized' ? 1 : 0);
      if (bScore !== aScore) return bScore - aScore;
      return Date.parse(b.created_at) - Date.parse(a.created_at);
    });
  }, [tickets]);

  const activeEvidenceTicket = useMemo(
    () =>
      evidenceCandidates.find((t) => t.id === selectedDisputeTicketId) ??
      evidenceCandidates[0] ??
      null,
    [evidenceCandidates, selectedDisputeTicketId]
  );

  const handleExportCsv = () => {
    const csv = buildAnalyticsExportCsv({
      dateRange,
      behavior,
      ai: aiSummary,
      operations,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    triggerTextDownload(
      `rs365-analitica-${dateRange}-${stamp}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
    setExportNotice(`Reporte analítico CSV (${dateRange}) descargado correctamente.`);
  };

  const handleExportJson = () => {
    const json = buildAnalyticsExportJson({
      dateRange,
      behavior,
      ai: aiSummary,
      operations,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    triggerTextDownload(
      `rs365-analitica-${dateRange}-${stamp}.json`,
      json,
      'application/json;charset=utf-8'
    );
    setExportNotice(`Reporte analítico JSON (${dateRange}) descargado correctamente.`);
  };

  const handleExportChargebackEvidence = (ticket: SupportTicket) => {
    const pkg = buildChargebackEvidencePackage(ticket, messages, sessions, auditLogs);
    triggerTextDownload(
      `evidencia-disputa-${ticket.ticket_code}.json`,
      JSON.stringify(pkg, null, 2),
      'application/json;charset=utf-8'
    );
    setExportNotice(
      `Paquete de evidencia anti-contracargo exportado para ${ticket.ticket_code} (sin tokens secretos).`
    );
  };

  return (
    <div className="space-y-6">
      {/* Encabezado, Filtro de Rango y Exportación CSV / JSON */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-xl font-bold text-[#0B1528] tracking-tight">
            Centro de Analítica Integral
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Comportamiento y embudo, rendimiento de AI Receptionist, contingencias operativas y defensa anti-contracargos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Rango de fechas"
            className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5"
          >
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDateRange(opt.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  dateRange === opt.id
                    ? 'bg-[#0B1528] text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#10B981]" />
            Exportar CSV
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <FileJson className="h-3.5 w-3.5 text-[#2563EB]" />
            Exportar JSON
          </button>

          <button
            type="button"
            onClick={onRefreshEvents}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1528] px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Actualizar
          </button>
        </div>
      </div>

      {exportNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900"
        >
          <span>{exportNotice}</span>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className="font-semibold underline"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Aviso GDPR */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs sm:text-sm ${
          analyticsConsented
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
            : 'border-amber-200 bg-amber-50 text-amber-900'
        }`}
      >
        <div className="flex items-center gap-2.5">
          <Cookie className="h-4 w-4 shrink-0" />
          <span>
            {analyticsConsented
              ? 'Consentimiento analítico GDPR (rs365_cookie_consent) activo: el embudo captura interacciones en tiempo real.'
              : 'Consentimiento analítico GDPR inactivo en este navegador: la captura comportamental permanece bloqueada hasta aceptación explícita.'}
          </span>
        </div>
        <span className="rounded-md bg-white/85 px-2.5 py-0.5 text-xs font-semibold">
          {analyticsConsented ? 'GDPR: Activo' : 'GDPR: Bloqueado'}
        </span>
      </div>

      {/* ===================================================================== */}
      {/* PANEL A: Analítica Comportamental y Embudo de Conversión              */}
      {/* ===================================================================== */}
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-[#0B1528] px-2 py-0.5 text-[11px] font-bold uppercase text-white">
            Panel A
          </span>
          <h3 className="text-base font-bold text-[#0B1528]">
            Analítica Comportamental y Embudo de Conversión
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
              <span>Clics Totales</span>
              <MousePointerClick className="h-4 w-4 text-[#2563EB]" />
            </div>
            <p className="mt-2 text-2xl font-bold text-[#0B1528]">
              {behavior.totalEvents}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              {behavior.uniqueSessions} sesiones únicas ({dateRange})
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
              <span>Diagnóstico → Checkout</span>
              <TrendingUp className="h-4 w-4 text-[#10B981]" />
            </div>
            <p className="mt-2 text-2xl font-bold text-[#0B1528]">
              {behavior.diagnosticToCheckoutRate}%
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Paso del triaje IA a pasarela
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
              <span>Checkout → Pago</span>
              <BarChart3 className="h-4 w-4 text-[#2563EB]" />
            </div>
            <p className="mt-2 text-2xl font-bold text-[#0B1528]">
              {behavior.checkoutCompletionRate}%
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Pre-autorizados / confirmados
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
              <span>Dispositivo Líder</span>
              <Monitor className="h-4 w-4 text-slate-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-[#0B1528]">
              {behavior.totalEvents === 0
                ? '—'
                : behavior.byDevice.desktop >= behavior.byDevice.mobile &&
                    behavior.byDevice.desktop >= behavior.byDevice.tablet
                  ? 'Desktop'
                  : behavior.byDevice.tablet >= behavior.byDevice.mobile
                    ? 'Tablet'
                    : 'Móvil'}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              {behavior.byDevice.desktop} D · {behavior.byDevice.tablet} T · {behavior.byDevice.mobile} M
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Embudo 5 Etapas con tasas de caída */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h4 className="text-sm font-bold text-[#0B1528]">
              Embudo Visual con Tasas de Caída (5 Etapas)
            </h4>
            <p className="text-xs text-slate-600 mt-0.5">
              Portal → Diagnóstico IA → Selección de Plan → Checkout → Pago Autorizado/Confirmado
            </p>
            <div className="mt-4 space-y-3">
              {behavior.funnel.map((stage, idx) => {
                const prevCount = idx > 0 ? behavior.funnel[idx - 1].count : null;
                const dropOffPct =
                  prevCount && prevCount > 0 && stage.count <= prevCount
                    ? Math.round(((prevCount - stage.count) / prevCount) * 100)
                    : null;
                return (
                  <div key={stage.id}>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-800">
                      <span>
                        {idx + 1}. {stage.label}
                      </span>
                      <span className="flex items-center gap-2">
                        {dropOffPct !== null && (
                          <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700">
                            Caída -{dropOffPct}%
                          </span>
                        )}
                        <span>
                          {stage.count} ({stage.conversionFromStartPercent}%)
                        </span>
                      </span>
                    </div>
                    <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full transition-all ${
                          idx === 4
                            ? 'bg-[#10B981]'
                            : idx >= 2
                              ? 'bg-[#2563EB]'
                              : 'bg-[#0B1528]'
                        }`}
                        style={{
                          width: `${Math.max(
                            stage.count > 0 ? 5 : 0,
                            stage.conversionFromStartPercent
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Dispositivos + Top Elementos */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-5">
            <div>
              <h4 className="text-sm font-bold text-[#0B1528]">
                Distribución por Dispositivo
              </h4>
              <div className="mt-3 space-y-2.5">
                {deviceItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.label}>
                      <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
                        <span className="inline-flex items-center gap-2">
                          <Icon className="h-3.5 w-3.5 text-slate-600" />
                          {item.label}
                        </span>
                        <span>
                          {item.count} ({behavior.totalEvents > 0 ? item.pct : 0}%)
                        </span>
                      </div>
                      <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full ${item.color}`}
                          style={{
                            width: `${behavior.totalEvents > 0 ? item.pct : 0}%`,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <h4 className="text-sm font-bold text-[#0B1528]">
                Top Elementos / Planes Más Clicados
              </h4>
              {behavior.topElements.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">
                  Sin clics registrados en la ventana seleccionada.
                </p>
              ) : (
                <div className="mt-2.5 space-y-2 max-h-40 overflow-y-auto pr-1">
                  {behavior.topElements.slice(0, 5).map((item) => {
                    const barPct = Math.round((item.clicks / maxElementClicks) * 100);
                    return (
                      <div key={`${item.elementId}-${item.route}`} className="text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[#0B1528] truncate">
                            {item.elementLabel}
                          </span>
                          <span className="shrink-0 font-bold text-slate-700">
                            {item.clicks} ({item.sharePercent}%)
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-[#2563EB]"
                            style={{ width: `${Math.max(4, barPct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* PANEL B: Rendimiento de IA (AI Receptionist)                          */}
      {/* ===================================================================== */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-[#2563EB] px-2 py-0.5 text-[11px] font-bold uppercase text-white">
              Panel B
            </span>
            <Bot className="h-4 w-4 text-[#2563EB]" />
            <h3 className="text-base font-bold text-[#0B1528]">
              Rendimiento de IA (AI Receptionist)
            </h3>
          </div>
          <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700">
            Créditos IA consumidos: {aiSummary.aiCreditsUsed}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3.5">
            <p className="text-xs font-semibold text-emerald-900">
              Autoservicio (sin abrir ticket)
            </p>
            <p className="mt-1.5 text-2xl font-bold text-emerald-950">
              {aiSummary.selfServiceRatePercent}%
            </p>
            <p className="text-xs text-emerald-800">
              {aiSummary.selfServiceCount} de {aiSummary.totalInteractions} evaluadas
            </p>
          </div>

          <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3.5">
            <p className="text-xs font-semibold text-blue-900">
              Tasa de Escalamiento a Especialista
            </p>
            <p className="mt-1.5 text-2xl font-bold text-blue-950">
              {aiSummary.escalationRatePercent}%
            </p>
            <p className="text-xs text-blue-800">
              {aiSummary.escalationCount} derivaciones técnicas
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-xs font-semibold text-slate-700">
              Evaluación Cliente ↔ IA
            </p>
            <div className="mt-2 flex items-center gap-3 text-sm font-bold">
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <ThumbsUp className="h-4 w-4" />
                {aiSummary.helpfulCount}
              </span>
              <span className="text-slate-300">/</span>
              <span className="inline-flex items-center gap-1 text-rose-700">
                <ThumbsDown className="h-4 w-4" />
                {aiSummary.needsImprovementCount}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              {aiSummary.helpfulRatioPercent}% respuestas útiles
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-xs font-semibold text-slate-700">
              Consumo Real de Créditos IA
            </p>
            <p className="mt-1.5 text-2xl font-bold text-[#0B1528]">
              {aiSummary.aiCreditsUsed}
            </p>
            <p className="text-xs text-slate-600">
              Acumulado en agentes activos
            </p>
          </div>
        </div>

        <div>
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Top Categorías Más Consultadas en AI Receptionist
          </h4>
          {aiSummary.topCategories.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">
              Aún no existen consultas calificadas de AI Receptionist en este rango.
            </p>
          ) : (
            <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {aiSummary.topCategories.map((cat) => (
                <div
                  key={cat.category}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs"
                >
                  <p className="font-semibold text-[#0B1528] truncate">{cat.category}</p>
                  <p className="mt-1 text-slate-600">
                    {cat.count} consultas ·{' '}
                    <span className="text-emerald-700 font-semibold">
                      {cat.selfSolvedCount} útiles
                    </span>{' '}
                    ·{' '}
                    <span className="text-blue-700 font-semibold">
                      {cat.escalatedCount} escaladas
                    </span>
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ===================================================================== */}
      {/* PANEL C: Analítica Operativa y Contingencias (Bloque A v3.10)         */}
      {/* ===================================================================== */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-[#10B981] px-2 py-0.5 text-[11px] font-bold uppercase text-white">
              Panel C
            </span>
            <Activity className="h-4 w-4 text-[#10B981]" />
            <h3 className="text-base font-bold text-[#0B1528]">
              Analítica Operativa y Contingencias
            </h3>
          </div>
          <span className="text-xs font-semibold text-slate-600">
            Base analizada: {operations.totalTickets} tickets ({operations.resolvedTickets} resueltos)
          </span>
        </div>

        {/* Fila 1: CSAT, FCR, SLA Respuesta, Duración Promedio */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>CSAT Promedio (1–5★)</span>
              <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
            </div>
            <p className="mt-1.5 text-2xl font-bold text-[#0B1528]">
              {operations.averageCsat !== null
                ? `${operations.averageCsat.toFixed(1)} ★`
                : '—'}
            </p>
            <p className="text-xs text-slate-600">
              {operations.ratedCount} calificaciones verificadas
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-xs font-semibold text-slate-600">
              Resolución al Primer Contacto (FCR)
            </p>
            <p className="mt-1.5 text-2xl font-bold text-emerald-800">
              {operations.fcrRatePercent}%
            </p>
            <p className="text-xs text-slate-600">
              Sin reasignación ni disputa
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>SLA Respuesta Promedio</span>
              <Clock className="h-4 w-4 text-[#2563EB]" />
            </div>
            <p className="mt-1.5 text-2xl font-bold text-[#0B1528]">
              {operations.avgSlaResponseMinutes !== null
                ? `${operations.avgSlaResponseMinutes} min`
                : '—'}
            </p>
            <p className="text-xs text-slate-600">
              Creación → Toma por especialista
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-xs font-semibold text-slate-600">
              Duración Media de Sesión
            </p>
            <p className="mt-1.5 text-2xl font-bold text-[#0B1528]">
              {operations.avgResolutionDurationMinutes !== null
                ? `${operations.avgResolutionDurationMinutes} min`
                : '—'}
            </p>
            <p className="text-xs text-slate-600">
              Tiempo efectivo de intervención
            </p>
          </div>
        </div>

        {/* Fila 2: 4 Contingencias Bloque A */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3.5">
            <div className="flex items-center justify-between text-xs font-semibold text-amber-900">
              <span>Fallo de Hardware ($0)</span>
              <HardDrive className="h-4 w-4 text-amber-700" />
            </div>
            <p className="mt-1.5 text-xl font-bold text-amber-950">
              {operations.hardwareFaultRatePercent}%
            </p>
            <p className="text-xs text-amber-800">
              {operations.hardwareFaultCount} cierre(s) con anulación $0
            </p>
          </div>

          <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3.5">
            <p className="text-xs font-semibold text-blue-900">
              Reasignaciones / Escalamientos
            </p>
            <p className="mt-1.5 text-xl font-bold text-blue-950">
              {operations.reassignmentRatePercent}%
            </p>
            <p className="text-xs text-blue-800">
              {operations.reassignmentCount} traspasos con notas
            </p>
          </div>

          <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3.5">
            <p className="text-xs font-semibold text-emerald-900">
              Ajustes de Tarifa (Aprob. vs Rech.)
            </p>
            <p className="mt-1.5 text-xl font-bold text-emerald-950">
              {operations.priceAdjustments.approvalRatePercent}% aprob.
            </p>
            <p className="text-xs text-emerald-800">
              {operations.priceAdjustments.approvedCount} aprob. ·{' '}
              {operations.priceAdjustments.rejectedCount} rech. ·{' '}
              {operations.priceAdjustments.pendingCount} pend.
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>Sesiones Pausadas (Corte)</span>
              <WifiOff className="h-4 w-4 text-slate-600" />
            </div>
            <p className="mt-1.5 text-xl font-bold text-[#0B1528]">
              {operations.pausedConnectionRatePercent}%
            </p>
            <p className="text-xs text-slate-600">
              {operations.pausedConnectionCount} pausa(s) corte luz/red (24 h)
            </p>
          </div>
        </div>

        {/* SLA por categoría */}
        {operations.slaByCategory.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-3">Categoría de Incidencia</th>
                  <th className="py-2 px-3">Tickets</th>
                  <th className="py-2 px-3">SLA Respuesta</th>
                  <th className="py-2 pl-3 text-right">Duración Media</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {operations.slaByCategory.slice(0, 6).map((row) => (
                  <tr key={row.category} className="hover:bg-slate-50/70">
                    <td className="py-2 pr-3 font-medium text-[#0B1528]">
                      {row.category}
                    </td>
                    <td className="py-2 px-3 text-slate-700">{row.ticketCount}</td>
                    <td className="py-2 px-3 text-slate-700">
                      {row.avgResponseMinutes !== null
                        ? `${row.avgResponseMinutes} min`
                        : '—'}
                    </td>
                    <td className="py-2 pl-3 text-right text-slate-700">
                      {row.avgDurationMinutes !== null
                        ? `${row.avgDurationMinutes} min`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ===================================================================== */}
      {/* PANEL D: Paquete de Evidencia Anti-Contracargos (Chargebacks)         */}
      {/* ===================================================================== */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-rose-700 px-2 py-0.5 text-[11px] font-bold uppercase text-white">
              Panel D
            </span>
            <ShieldCheck className="h-4 w-4 text-[#0B1528]" />
            <div>
              <h3 className="text-base font-bold text-[#0B1528]">
                Paquete de Evidencia Anti-Contracargos (Chargebacks)
              </h3>
              <p className="text-xs text-slate-600">
                Compila en 1 clic: validación +18 y términos, consentimiento remoto, log de sesión/chat, informe técnico, ajuste de tarifa y calificación 1–5★.
              </p>
            </div>
          </div>
        </div>

        {evidenceCandidates.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-600">
            No hay tickets registrados para generar un paquete de evidencia.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2 space-y-3">
              <label
                htmlFor="chargeback-ticket-select"
                className="block text-xs font-semibold text-slate-700"
              >
                Selecciona el ticket / transacción a auditar
              </label>
              <select
                id="chargeback-ticket-select"
                value={activeEvidenceTicket?.id ?? ''}
                onChange={(e) => setSelectedDisputeTicketId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1528] focus:border-[#2563EB] focus:outline-none"
              >
                {evidenceCandidates.slice(0, 40).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.ticket_code} · {t.client_name} · {t.service_tier} ·{' '}
                    {getPaymentStatusLabel(t.payment_status)}
                    {t.disputed_at || t.dispute_reason ? ' [DISPUTA]' : ''}
                  </option>
                ))}
              </select>

              {activeEvidenceTicket && (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 text-xs">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <p className="text-slate-500">Verificación +18 / Términos</p>
                    <p className="mt-0.5 font-semibold text-[#0B1528]">
                      {activeEvidenceTicket.is_adult_verified ? 'Verificado +18' : 'Pendiente'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <p className="text-slate-500">Consentimiento Remoto</p>
                    <p className="mt-0.5 font-semibold text-[#0B1528]">
                      {activeEvidenceTicket.consent_accepted ? 'Aceptado' : 'No registrado'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <p className="text-slate-500">Estado / CSAT</p>
                    <p className="mt-0.5 font-semibold text-[#0B1528]">
                      {getTicketStatusLabel(activeEvidenceTicket.status)} ·{' '}
                      {activeEvidenceTicket.client_rating
                        ? `${activeEvidenceTicket.client_rating}★`
                        : 'Sin nota'}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-[#0B1528] p-4 text-white">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-400">
                  Defensa Bancaria Stripe / PayPal
                </p>
                <p className="mt-1 text-xs text-slate-300 leading-relaxed">
                  Incluye trazabilidad completa con sello temporal ISO-8601 y excluye automáticamente credenciales o tokens secretos de sala.
                </p>
              </div>
              <button
                type="button"
                disabled={!activeEvidenceTicket}
                onClick={() =>
                  activeEvidenceTicket &&
                  handleExportChargebackEvidence(activeEvidenceTicket)
                }
                className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-600 disabled:opacity-40"
              >
                <Download className="h-4 w-4" />
                Exportar evidencia de disputa (JSON)
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
