import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowDownUp,
  CheckCircle2,
  Cpu,
  Database,
  Globe,
  Pause,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type {
  NetAnalyticsAlertCategory,
  NetAnalyticsAlertSeverity,
  NetAnalyticsSnapshot,
} from '../../types/support';
import { formatBytesCompact } from '../../utils/netAnalyticsLogic';
import { buildOperatorAuthHeaders } from '../../services/technicianApplicationService';

type EndpointSortKey = 'requests' | 'p95' | 'egress';

const CATEGORY_LABELS: Record<NetAnalyticsAlertCategory, string> = {
  security: 'Seguridad',
  database: 'Base de Datos',
  scaling: 'Escalado',
  providers: 'Proveedores',
};

const SEVERITY_STYLES: Record<
  NetAnalyticsAlertSeverity,
  { container: string; badge: string; label: string }
> = {
  critical: {
    container: 'border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40',
    badge: 'bg-rose-700 text-white',
    label: 'Crítica',
  },
  warning: {
    container: 'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40',
    badge: 'bg-amber-700 text-white',
    label: 'Advertencia',
  },
  info: {
    container: 'border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40',
    badge: 'bg-emerald-700 text-white',
    label: 'Saludable',
  },
};

export const AdminNetAnalyticsTab: React.FC = () => {
  const [pollIntervalMs, setPollIntervalMs] = useState<number>(60000);
  const [endpointSort, setEndpointSort] = useState<EndpointSortKey>('requests');
  const [snapshot, setSnapshot] = useState<NetAnalyticsSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const fetchNetAnalytics = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      const headers = await buildOperatorAuthHeaders();
      const res = await fetch('/api/admin/net-analytics', {
        method: 'GET',
        headers,
        signal: controller.signal,
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(
          body.error ||
            (res.status === 401 || res.status === 403
              ? 'Se requiere sesión activa con rol Owner o Admin para consultar Analítica de Red.'
              : `No se pudo obtener la analítica de red (HTTP ${res.status}).`)
        );
        return;
      }

      const data = (await res.json()) as NetAnalyticsSnapshot;
      if (!controller.signal.aborted) {
        setSnapshot(data);
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setError('No se pudo conectar con /api/admin/net-analytics.');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void fetchNetAnalytics();
    return () => {
      abortRef.current?.abort();
    };
  }, [fetchNetAnalytics]);

  useEffect(() => {
    if (pollIntervalMs <= 0) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchNetAnalytics();
    }, pollIntervalMs);
    return () => window.clearInterval(timer);
  }, [pollIntervalMs, fetchNetAnalytics]);

  const sortedEndpoints = useMemo(() => {
    if (!snapshot) return [];
    const list = [...snapshot.topEndpoints];
    if (endpointSort === 'p95') {
      return list.sort((a, b) => b.p95LatencyMs - a.p95LatencyMs);
    }
    if (endpointSort === 'egress') {
      return list.sort((a, b) => b.egressBytes - a.egressBytes);
    }
    return list.sort(
      (a, b) => b.requestsLast5m - a.requestsLast5m || b.requests - a.requests
    );
  }, [snapshot, endpointSort]);

  const activeAlertCount = useMemo(() => {
    if (!snapshot) return 0;
    return snapshot.alerts.filter((a) => a.severity !== 'info').length;
  }, [snapshot]);

  const healthBannerStyle =
    snapshot?.healthStatus === 'critical'
      ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200'
      : snapshot?.healthStatus === 'warning'
        ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200'
        : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200';

  const healthLabel =
    snapshot?.healthStatus === 'critical'
      ? 'Acción Inmediata Requerida'
      : snapshot?.healthStatus === 'warning'
        ? 'Monitoreo Activo · Umbral en Advertencia'
        : 'Operación Óptima';

  const pollingCaption =
    pollIntervalMs === 0
      ? 'Refresco manual activo.'
      : `Auto-refresco cada ${pollIntervalMs === 120000 ? '2m' : '60s'} (pausado en pestaña oculta).`;

  return (
    <div className="space-y-6 min-w-0">
      {/* Header & Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold text-[#0B192C] tracking-tight">
              Analítica de Red · Tráfico, Seguridad y Escalado
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
              <Database className="h-3 w-3 text-[#10B981]" aria-hidden="true" />
              0 queries a Supabase
            </span>
          </div>
          <p className="text-sm text-slate-600 mt-1">
            Telemetría 100% en memoria desde{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-mono text-[#0B192C]">
              GET /api/admin/net-analytics
            </code>{' '}
            para auditar carga entrante/saliente, usuarios activos, consumo DB y alertas de escalado.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Intervalo de actualización"
            className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-semibold"
          >
            <button
              type="button"
              aria-pressed={pollIntervalMs === 60000}
              onClick={() => setPollIntervalMs(60000)}
              className={`min-h-[36px] rounded-md px-2.5 py-1.5 transition-colors ${
                pollIntervalMs === 60000
                  ? 'bg-[#0B192C] text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              60s
            </button>
            <button
              type="button"
              aria-pressed={pollIntervalMs === 120000}
              onClick={() => setPollIntervalMs(120000)}
              className={`min-h-[36px] rounded-md px-2.5 py-1.5 transition-colors ${
                pollIntervalMs === 120000
                  ? 'bg-[#0B192C] text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              2m
            </button>
            <button
              type="button"
              aria-pressed={pollIntervalMs === 0}
              onClick={() => setPollIntervalMs(0)}
              className={`min-h-[36px] inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 transition-colors ${
                pollIntervalMs === 0
                  ? 'bg-[#0B192C] text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              Manual
            </button>
          </div>

          <button
            type="button"
            onClick={() => void fetchNetAnalytics()}
            disabled={loading}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60 transition-colors"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? 'motion-safe:animate-spin' : ''}`}
              aria-hidden="true"
            />
            Actualizar
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-800 dark:bg-rose-950/50 px-4 py-3 text-sm text-rose-700 dark:text-rose-200 flex items-start gap-2.5"
        >
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-rose-700 dark:text-rose-300" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {!snapshot && !error && (
        <div
          role="status"
          className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600"
        >
          Cargando snapshot de tráfico y alertas en memoria...
        </div>
      )}

      {snapshot && (
        <>
          {/* Health Summary Strip */}
          <div
            className={`rounded-2xl border px-4 py-3.5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between ${healthBannerStyle}`}
          >
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              {snapshot.healthStatus === 'critical' ? (
                <AlertOctagon className="h-5 w-5 shrink-0 mt-0.5 sm:mt-0 text-rose-700 dark:text-rose-300" aria-hidden="true" />
              ) : snapshot.healthStatus === 'warning' ? (
                <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 sm:mt-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-5 w-5 shrink-0 mt-0.5 sm:mt-0 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-bold sm:truncate">
                  Índice de Salud Operativa: {snapshot.healthScore}/100 · {healthLabel}
                </p>
                <p className="text-xs opacity-90">
                  Uptime: {snapshot.runtime.uptimeFormatted} · Última captura:{' '}
                  {new Date(snapshot.collectedAt).toLocaleTimeString()} · {pollingCaption}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold shrink-0">
              <span className="rounded-lg bg-white px-2.5 py-1 border border-slate-200 text-[#0B192C]">
                CPU {snapshot.runtime.cpuLoadPercent}% ({snapshot.runtime.cpuCores} cores)
              </span>
              <span className="rounded-lg bg-white px-2.5 py-1 border border-slate-200 text-[#0B192C]">
                Heap {snapshot.runtime.heapUsedPercent}% ({snapshot.runtime.heapUsedMb} / {snapshot.runtime.heapLimitMb} MB)
              </span>
            </div>
          </div>

          {/* 4 KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {/* KPI 1: Inbound / Outbound Traffic */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Tráfico Entrante / Saliente
                </span>
                <ArrowDownUp className="h-4 w-4 text-[#2563EB] shrink-0" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold text-[#0B192C] tabular-nums">
                {snapshot.traffic.rpm1m}{' '}
                <span className="text-xs font-semibold text-slate-600">req/min</span>
              </p>
              <p className="mt-1 text-xs text-slate-600 tabular-nums">
                5 min: <strong>{snapshot.traffic.requestsLast5m}</strong> req ({snapshot.traffic.rpm5m}/min) · Total:{' '}
                <strong>{snapshot.traffic.totalRequests}</strong>
              </p>
              <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700 tabular-nums">
                <span>In (5m): {formatBytesCompact(snapshot.traffic.ingressBytesLast5m)}</span>
                <span>Out (5m): {formatBytesCompact(snapshot.traffic.egressBytesLast5m)}</span>
              </div>
            </div>

            {/* KPI 2: Active Users */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Usuarios Activos (5m)
                </span>
                <Users className="h-4 w-4 text-[#10B981] shrink-0" aria-hidden="true" />
              </div>
              <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 tabular-nums">
                <div className="whitespace-nowrap">
                  <span className="text-2xl font-bold text-[#0B192C]">
                    {snapshot.activeUsers.activeClients5m}
                  </span>
                  <span className="ml-1 text-xs font-semibold text-slate-600">clientes</span>
                </div>
                <div className="whitespace-nowrap">
                  <span className="text-2xl font-bold text-[#2563EB]">
                    {snapshot.activeUsers.activeOperators5m}
                  </span>
                  <span className="ml-1 text-xs font-semibold text-slate-600">operadores</span>
                </div>
              </div>
              <p className="mt-1 text-xs text-slate-600 tabular-nums">
                Operadores 15m: <strong>{snapshot.activeUsers.activeOperators15m}</strong>
              </p>
              <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex flex-wrap gap-1.5 text-[11px] font-medium text-slate-700">
                <span className="rounded bg-slate-100 px-1.5 py-0.5">
                  Owner: {snapshot.activeUsers.operatorsByRole.owner}
                </span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5">
                  Admin: {snapshot.activeUsers.operatorsByRole.admin}
                </span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5">
                  Sup: {snapshot.activeUsers.operatorsByRole.supervisor}
                </span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5">
                  Téc: {snapshot.activeUsers.operatorsByRole.technician}
                </span>
              </div>
            </div>

            {/* KPI 3: Database Pressure */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Presión Supabase (BFF)
                </span>
                <Database className="h-4 w-4 text-[#2563EB] shrink-0" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold text-[#0B192C] tabular-nums">
                {snapshot.dbTraffic.callsPerMinute}{' '}
                <span className="text-xs font-semibold text-slate-600">ops/min</span>
              </p>
              <p className="mt-1 text-xs text-slate-600 tabular-nums">
                Total: <strong>{snapshot.dbTraffic.totalCalls}</strong> · Latencia media:{' '}
                <strong>{snapshot.dbTraffic.avgLatencyMs} ms</strong>
              </p>
              <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700 tabular-nums">
                <span>R: {snapshot.dbTraffic.reads}</span>
                <span>W: {snapshot.dbTraffic.writes}</span>
                <span>RPC: {snapshot.dbTraffic.rpc}</span>
                <span
                  className={
                    snapshot.dbTraffic.errors > 0
                      ? 'font-semibold text-rose-700'
                      : 'text-emerald-700 font-semibold'
                  }
                >
                  Err: {snapshot.dbTraffic.errors}
                </span>
              </div>
            </div>

            {/* KPI 4: Security & Latency */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Seguridad y Latencia HTTP
                </span>
                <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold text-[#0B192C] tabular-nums">
                {snapshot.traffic.p95LatencyMs}{' '}
                <span className="text-xs font-semibold text-slate-600">ms p95</span>
              </p>
              <p className="mt-1 text-xs text-slate-600 tabular-nums">
                p50: <strong>{snapshot.traffic.p50LatencyMs} ms</strong> · Error global:{' '}
                <strong>{snapshot.traffic.errorRatePercent}%</strong>
              </p>
              <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                <span
                  className={
                    snapshot.traffic.errors429Last5m > 0
                      ? 'font-semibold text-amber-700'
                      : 'text-slate-700'
                  }
                >
                  429: {snapshot.traffic.errors429Last5m}
                </span>
                <span
                  className={
                    snapshot.traffic.authDeniedLast5m > 0
                      ? 'font-semibold text-amber-700'
                      : 'text-slate-700'
                  }
                >
                  401/403: {snapshot.traffic.authDeniedLast5m}
                </span>
                <span
                  className={
                    snapshot.traffic.errors5xxLast5m > 0
                      ? 'font-semibold text-rose-700'
                      : 'text-emerald-700 font-semibold'
                  }
                >
                  5xx: {snapshot.traffic.errors5xxLast5m}
                </span>
              </div>
            </div>
          </div>

          {/* Alerts Engine Panel */}
          <section
            aria-label="Alertas de Seguridad y Escalado"
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
                <h3 className="text-sm font-bold text-[#0B192C]">
                  Alertas Accionables de Seguridad y Escalado ({activeAlertCount}{' '}
                  {activeAlertCount === 1 ? 'activa' : 'activas'})
                </h3>
              </div>
              <span className="text-xs text-slate-600">
                Reglas deterministas sobre tráfico 5m, DB, CPU/Heap y abuso 429/401/403
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {snapshot.alerts.map((alert) => {
                const style = SEVERITY_STYLES[alert.severity];
                return (
                  <div
                    key={alert.id}
                    className={`rounded-xl border p-3.5 space-y-2 ${style.container}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${style.badge}`}
                        >
                          {style.label}
                        </span>
                        <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 border border-slate-200">
                          {CATEGORY_LABELS[alert.category]}
                        </span>
                      </div>
                      <span className="text-xs font-mono font-semibold text-slate-800">
                        {alert.metricValue} ({alert.threshold})
                      </span>
                    </div>
                    <p className="text-sm font-bold text-[#0B192C]">{alert.title}</p>
                    <p className="text-xs text-slate-700 leading-relaxed">{alert.detail}</p>
                    <p className="text-xs font-semibold text-[#0B192C] bg-white rounded-lg px-2.5 py-2 border border-slate-200">
                      Acción recomendada: {alert.recommendedAction}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 2-Column Grid: External Providers / DB Targets + Masked Top Talkers */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* External Providers & DB Targets */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Server className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-[#0B192C]">
                    Tráfico Saliente hacia Proveedores Externos y DB
                  </h3>
                </div>
                <span className="text-xs text-slate-600">Acumulado + 5m</span>
              </div>

              {snapshot.externalProviders.length === 0 ? (
                <p className="text-xs text-slate-600 py-3">
                  Sin llamadas salientes a proveedores externos registradas todavía.
                </p>
              ) : (
                <div className="space-y-2">
                  {snapshot.externalProviders.map((prov) => (
                    <div
                      key={prov.provider}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-[#F8FAFC] px-3 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {prov.errorRatePercent >= 20 && prov.totalCalls >= 3 ? (
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981] shrink-0" aria-hidden="true" />
                        )}
                        <span className="font-semibold text-[#0B192C] truncate">{prov.label}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-slate-700 tabular-nums">
                        <span>5m: <strong>{prov.callsLast5m}</strong></span>
                        <span>Total: <strong>{prov.totalCalls}</strong></span>
                        <span>Lat: <strong>{prov.avgLatencyMs}ms</strong></span>
                        <span
                          className={
                            prov.errors > 0
                              ? 'font-semibold text-rose-700'
                              : 'text-emerald-700 font-semibold'
                          }
                        >
                          Err: {prov.errors}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-2 border-t border-slate-100">
                <p className="text-xs font-semibold text-slate-700 mb-2">
                  Objetivos de Base de Datos más consultados (BFF)
                </p>
                {snapshot.dbTraffic.topTargets.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Sin operaciones DB registradas todavía desde el arranque del servidor.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {snapshot.dbTraffic.topTargets.map((t) => (
                      <span
                        key={`${t.kind}:${t.target}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700"
                      >
                        <span className="font-mono text-[10px] uppercase font-bold text-[#2563EB]">
                          {t.kind}
                        </span>
                        <span className="font-medium">{t.target}</span>
                        <span className="font-mono font-semibold text-[#0B192C]">{t.calls}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Masked Top Talkers (Security) */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-[#0B192C]">
                    Orígenes con Mayor Tráfico (Últimos 5 min)
                  </h3>
                </div>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                  IPs enmascaradas · 0 PII
                </span>
              </div>

              {snapshot.topTalkers.length === 0 ? (
                <p className="text-xs text-slate-600 py-4">
                  Sin orígenes registrados en la ventana de los últimos 5 minutos.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-600">
                        <th scope="col" className="py-2 pr-3 font-semibold">IP Enmascarada</th>
                        <th scope="col" className="py-2 px-2 font-semibold text-right">Req 5m</th>
                        <th scope="col" className="py-2 px-2 font-semibold text-right">4xx / 429</th>
                        <th scope="col" className="py-2 px-2 font-semibold text-right">Egress</th>
                        <th scope="col" className="py-2 pl-2 font-semibold">Ruta Principal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {snapshot.topTalkers.map((talker) => (
                        <tr key={talker.maskedIp} className="hover:bg-slate-50">
                          <td className="py-2 pr-3 font-mono font-semibold text-[#0B192C] whitespace-nowrap">
                            {talker.maskedIp}
                          </td>
                          <td className="py-2 px-2 text-right font-mono font-semibold tabular-nums">
                            {talker.requestsLast5m}
                          </td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                            <span className={talker.errors429Last5m > 0 ? 'text-rose-700 font-bold' : 'text-slate-700'}>
                              {talker.errors4xxLast5m} / {talker.errors429Last5m}
                            </span>
                          </td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap text-slate-700">
                            {formatBytesCompact(talker.egressBytesLast5m)}
                          </td>
                          <td className="py-2 pl-2 font-mono text-[11px] text-slate-700 max-w-[180px] truncate">
                            {talker.topRoute}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
                <span className="flex items-center gap-1.5">
                  <Cpu className="h-3.5 w-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                  RAM RSS del proceso Node.js
                </span>
                <span className="font-mono font-semibold text-[#0B192C]">
                  {snapshot.runtime.rssMb} MB (Heap {snapshot.runtime.heapUsedMb}/{snapshot.runtime.heapLimitMb} MB)
                </span>
              </div>
            </section>
          </div>

          {/* Top Endpoints Table */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4 min-w-0">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#0B192C]">
                  Top Endpoints Consumidores (Rutas Normalizadas)
                </h3>
                <p className="text-xs text-slate-600">
                  Identifica rutas con mayor volumen, latencia p95 o consumo de ancho de banda saliente.
                </p>
              </div>
              <div
                role="group"
                aria-label="Ordenar endpoints"
                className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-[#F8FAFC] p-0.5 text-xs font-semibold self-start sm:self-auto"
              >
                <button
                  type="button"
                  aria-pressed={endpointSort === 'requests'}
                  onClick={() => setEndpointSort('requests')}
                  className={`min-h-[40px] rounded-md px-3 py-1.5 transition-colors ${
                    endpointSort === 'requests'
                      ? 'bg-[#0B192C] text-white'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  Volumen
                </button>
                <button
                  type="button"
                  aria-pressed={endpointSort === 'p95'}
                  onClick={() => setEndpointSort('p95')}
                  className={`min-h-[40px] rounded-md px-3 py-1.5 transition-colors ${
                    endpointSort === 'p95'
                      ? 'bg-[#0B192C] text-white'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  Latencia p95
                </button>
                <button
                  type="button"
                  aria-pressed={endpointSort === 'egress'}
                  onClick={() => setEndpointSort('egress')}
                  className={`min-h-[40px] rounded-md px-3 py-1.5 transition-colors ${
                    endpointSort === 'egress'
                      ? 'bg-[#0B192C] text-white'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  Egress
                </button>
              </div>
            </div>

            {sortedEndpoints.length === 0 ? (
              <p className="text-xs text-slate-600 py-4">
                Aún no se han registrado peticiones HTTP en el buffer.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-600">
                      <th scope="col" className="py-2 pr-3 font-semibold">Endpoint</th>
                      <th scope="col" className="py-2 px-2 font-semibold text-right">5m / Total</th>
                      <th scope="col" className="py-2 px-2 font-semibold text-right">4xx / 429 / 5xx</th>
                      <th scope="col" className="py-2 px-2 font-semibold text-right">Avg / p95</th>
                      <th scope="col" className="py-2 pl-2 font-semibold text-right">In / Out</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedEndpoints.map((ep) => (
                      <tr key={`${ep.method} ${ep.route}`} className="hover:bg-slate-50">
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          <span className="inline-block rounded bg-[#0B192C] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white mr-2">
                            {ep.method}
                          </span>
                          <span className="font-mono text-slate-800">{ep.route}</span>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                          <strong className="text-[#0B192C]">{ep.requestsLast5m}</strong>
                          <span className="text-slate-500"> / {ep.requests}</span>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                          <span className="text-slate-700">{ep.errors4xx}</span>
                          <span className="text-slate-400"> / </span>
                          <span className={ep.errors429 > 0 ? 'text-amber-700 font-bold' : 'text-slate-700'}>
                            {ep.errors429}
                          </span>
                          <span className="text-slate-400"> / </span>
                          <span className={ep.errors5xx > 0 ? 'text-rose-700 font-bold' : 'text-slate-700'}>
                            {ep.errors5xx}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                          <span className="text-slate-700">{ep.avgLatencyMs}ms</span>
                          <span className="text-slate-400"> / </span>
                          <span
                            className={
                              ep.p95LatencyMs >= 800
                                ? 'text-amber-700 font-bold'
                                : 'text-[#0B192C] font-semibold'
                            }
                          >
                            {ep.p95LatencyMs}ms
                          </span>
                        </td>
                        <td className="py-2.5 pl-2 text-right font-mono tabular-nums whitespace-nowrap text-slate-700">
                          {formatBytesCompact(ep.ingressBytes)} / {formatBytesCompact(ep.egressBytes)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};
