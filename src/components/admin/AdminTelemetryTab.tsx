import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  HardDrive,
  Pause,
  RefreshCw,
  Server,
  ShieldCheck,
} from 'lucide-react';
import type { AdminTelemetrySnapshot } from '../../types/support';
import { buildOperatorAuthHeaders } from '../../services/technicianApplicationService';

interface BackupStatusResponse {
  success: boolean;
  status: 'healthy' | 'warning' | 'not_configured_yet';
  latestBackup: {
    id: string;
    backupType: string;
    status: string;
    sizeBytes: number;
    sha256Checksum: string | null;
    storageRef: string | null;
    verifiedAt: string | null;
    createdAt: string;
  } | null;
  policy: {
    rpoHours: number;
    rtoMinutes: number;
    scheduleCron: string;
    retentionDays: number;
    runbookPath: string;
  };
  note?: string;
}

function formatBackupSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

interface TelemetrySamplePoint {
  timeLabel: string;
  cpuPercent: number;
  heapPercent: number;
  latencyMs: number;
}

const MAX_SAMPLES = 20;

export const AdminTelemetryTab: React.FC = () => {
  const [pollIntervalMs, setPollIntervalMs] = useState<number>(60000);
  const [snapshot, setSnapshot] = useState<AdminTelemetrySnapshot | null>(null);
  const [backupStatus, setBackupStatus] = useState<BackupStatusResponse | null>(null);
  const [history, setHistory] = useState<TelemetrySamplePoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchBackupStatus = useCallback(async () => {
    try {
      const headers = await buildOperatorAuthHeaders();
      const res = await fetch('/api/admin/backups/status', {
        method: 'GET',
        headers,
      });
      if (!res.ok) return;
      const data = (await res.json()) as BackupStatusResponse;
      if (data?.success) {
        setBackupStatus(data);
      }
    } catch {
      // Non-blocking backup visibility panel
    }
  }, []);

  const fetchTelemetry = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = await buildOperatorAuthHeaders();
      const res = await fetch('/api/admin/telemetry', {
        method: 'GET',
        headers,
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(
          body.error ||
            (res.status === 401 || res.status === 403
              ? 'El servidor requiere una sesión Supabase Auth activa con rol Owner o Admin para consultar telemetría protegida.'
              : `Error del servidor de telemetría (HTTP ${res.status}).`)
        );
        return;
      }

      const data = (await res.json()) as AdminTelemetrySnapshot;
      setSnapshot(data);
      const timeLabel = new Date(data.collectedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      setHistory((prev) =>
        [
          ...prev,
          {
            timeLabel,
            cpuPercent: data.runtime.cpuLoadPercent,
            heapPercent: data.runtime.heapUsedPercent,
            latencyMs: data.database.latencyMs ?? data.http.avgLatencyMs,
          },
        ].slice(-MAX_SAMPLES)
      );
    } catch {
      setError('No se pudo conectar con /api/admin/telemetry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchTelemetry();
    void fetchBackupStatus();
  }, [fetchTelemetry, fetchBackupStatus]);

  useEffect(() => {
    if (pollIntervalMs <= 0) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchTelemetry();
    }, pollIntervalMs);
    return () => window.clearInterval(timer);
  }, [pollIntervalMs, fetchTelemetry]);

  const dbStatusBadge =
    snapshot?.database.status === 'healthy'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
      : snapshot?.database.status === 'degraded'
        ? 'border-rose-200 bg-rose-50 text-rose-800'
        : 'border-amber-200 bg-amber-50 text-amber-800';

  const dbStatusLabel =
    snapshot?.database.status === 'healthy'
      ? 'Saludable (Supabase)'
      : snapshot?.database.status === 'degraded'
        ? 'Degradado'
        : 'Modo Fallback Local';

  // SVG chart polyline builders
  const chartW = 560;
  const chartH = 150;
  const padX = 28;
  const padY = 14;
  const plotW = chartW - padX * 2;
  const plotH = chartH - padY * 2;

  const buildPolyline = (values: number[], maxVal: number) => {
    if (values.length === 0) return '';
    const safeMax = Math.max(1, maxVal);
    return values
      .map((val, idx) => {
        const x =
          values.length === 1
            ? padX + plotW / 2
            : padX + (idx / (values.length - 1)) * plotW;
        const y = padY + plotH - (Math.min(val, safeMax) / safeMax) * plotH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const cpuPoints = buildPolyline(
    history.map((h) => h.cpuPercent),
    100
  );
  const heapPoints = buildPolyline(
    history.map((h) => h.heapPercent),
    100
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-[#0B1528] tracking-tight">
            Telemetría en Vivo de Infraestructura y Base de Datos
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Métricas en tiempo real desde <code>GET /api/admin/telemetry</code> (Node.js OS, latencia HTTP y ping a Supabase).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setPollIntervalMs(60000)}
              className={`rounded-md px-2.5 py-1.5 ${
                pollIntervalMs === 60000
                  ? 'bg-[#0B1528] text-white'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              60s
            </button>
            <button
              type="button"
              onClick={() => setPollIntervalMs(120000)}
              className={`rounded-md px-2.5 py-1.5 ${
                pollIntervalMs === 120000
                  ? 'bg-[#0B1528] text-white'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              120s
            </button>
            <button
              type="button"
              onClick={() => setPollIntervalMs(0)}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 ${
                pollIntervalMs === 0
                  ? 'bg-[#0B1528] text-white'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Pause className="h-3 w-3" /> Pausado
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              void fetchTelemetry();
              void fetchBackupStatus();
            }}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refrescar
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">Telemetría protegida no disponible en esta sesión</p>
            <p className="text-xs mt-0.5 text-amber-800">{error}</p>
          </div>
        </div>
      )}

      {/* 4 Medidores principales */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>CPU / Load Average</span>
            <Cpu className="h-4 w-4 text-[#2563EB]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#0B1528]">
            {snapshot ? `${snapshot.runtime.cpuLoadPercent}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {snapshot
              ? `${snapshot.runtime.cpuCores} cores · load 1m: ${snapshot.runtime.loadAvg1m}`
              : 'Esperando muestra...'}
          </p>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-[#2563EB] transition-all"
              style={{ width: `${snapshot?.runtime.cpuLoadPercent ?? 0}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Memoria RAM (Heap / RSS)</span>
            <HardDrive className="h-4 w-4 text-[#10B981]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#0B1528]">
            {snapshot ? `${snapshot.runtime.rssMb} MB` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {snapshot
              ? `Heap ${snapshot.runtime.heapUsedMb}/${snapshot.runtime.heapTotalMb} MB (${snapshot.runtime.heapUsedPercent}%)`
              : 'Esperando muestra...'}
          </p>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-[#10B981] transition-all"
              style={{ width: `${snapshot?.runtime.heapUsedPercent ?? 0}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Latencia Base de Datos</span>
            <Database className="h-4 w-4 text-[#0B1528]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#0B1528]">
            {snapshot
              ? snapshot.database.latencyMs !== null
                ? `${snapshot.database.latencyMs} ms`
                : 'Local'
              : '—'}
          </p>
          <div className="mt-1.5">
            <span
              className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-semibold ${dbStatusBadge}`}
            >
              {snapshot ? dbStatusLabel : 'Verificando...'}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Tasa de Error HTTP</span>
            <Activity className="h-4 w-4 text-slate-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#0B1528]">
            {snapshot ? `${snapshot.http.errorRatePercent}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {snapshot
              ? `${snapshot.http.totalRequests} reqs · p95 ${snapshot.http.p95LatencyMs} ms`
              : 'Esperando muestra...'}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {snapshot
              ? `4xx: ${snapshot.http.errors4xx} · 5xx: ${snapshot.http.errors5xx}`
              : ''}
          </p>
        </div>
      </div>

      {/* Serie Temporal SVG Ligera (Últimas 20 muestras) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#0B1528]">
                Serie Temporal en Vivo (Últimas {history.length}/{MAX_SAMPLES} muestras)
              </h3>
              <p className="text-xs text-slate-600">
                Evolución ligera sin librerías pesadas de carga CPU (%) y uso Heap (%).
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs font-semibold">
              <span className="inline-flex items-center gap-1.5 text-[#2563EB]">
                <span className="h-2.5 w-2.5 rounded-full bg-[#2563EB]" />
                CPU %
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#10B981]">
                <span className="h-2.5 w-2.5 rounded-full bg-[#10B981]" />
                Heap %
              </span>
            </div>
          </div>

          <div className="mt-4 overflow-hidden rounded-lg border border-slate-100 bg-slate-50/70 p-3">
            {history.length === 0 ? (
              <div className="flex h-36 items-center justify-center text-xs text-slate-500">
                Recolectando muestras de telemetría...
              </div>
            ) : (
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                role="img"
                aria-label="Gráfico de serie temporal de CPU y memoria Heap"
                className="h-40 w-full"
              >
                {[0, 25, 50, 75, 100].map((mark) => {
                  const y = padY + plotH - (mark / 100) * plotH;
                  return (
                    <g key={mark}>
                      <line
                        x1={padX}
                        y1={y}
                        x2={chartW - padX}
                        y2={y}
                        stroke="#E2E8F0"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={4}
                        y={y + 3}
                        fontSize="9"
                        fill="#64748B"
                      >
                        {mark}%
                      </text>
                    </g>
                  );
                })}
                {cpuPoints && (
                  <polyline
                    fill="none"
                    stroke="#2563EB"
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={cpuPoints}
                  />
                )}
                {heapPoints && (
                  <polyline
                    fill="none"
                    stroke="#10B981"
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={heapPoints}
                  />
                )}
              </svg>
            )}
          </div>
        </section>

        {/* Estado Runtime & Conteos BD */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-2">
            <Server className="h-5 w-5 text-[#2563EB]" />
            <h3 className="text-base font-bold text-[#0B1528]">
              Resumen Runtime & Tablas
            </h3>
          </div>

          <dl className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-600">Node.js / Plataforma</dt>
              <dd className="font-mono font-semibold text-[#0B1528]">
                {snapshot
                  ? `${snapshot.runtime.nodeVersion} · ${snapshot.runtime.platform}`
                  : '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-600">Uptime del servidor</dt>
              <dd className="font-semibold text-[#0B1528]">
                {snapshot?.runtime.uptimeFormatted ?? '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-600">Latencia HTTP media</dt>
              <dd className="font-semibold text-[#0B1528]">
                {snapshot ? `${snapshot.http.avgLatencyMs} ms` : '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-600">Tabla tickets</dt>
              <dd className="font-bold text-[#0B1528]">
                {snapshot?.database.counts.tickets ?? 0}
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-600">Tabla organization_members</dt>
              <dd className="font-bold text-[#0B1528]">
                {snapshot?.database.counts.organizationMembers ?? 0}
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-600">Tabla technician_payouts</dt>
              <dd className="font-bold text-[#0B1528]">
                {snapshot?.database.counts.technicianPayouts ?? 0}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-600">Tabla behavioral_events</dt>
              <dd className="font-bold text-[#0B1528]">
                {snapshot?.database.counts.behavioralEvents ?? 0}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Respaldos Automáticos y Disaster Recovery (Slice E) */}
      <section
        aria-label="Respaldos Automáticos y Disaster Recovery"
        className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1C36] p-5 shadow-xs space-y-4 min-w-0"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="h-5 w-5 text-[#10B981] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h3 className="text-base font-bold text-[#0B1528] dark:text-slate-100">
                Respaldos Automáticos y Disaster Recovery
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Estado del último dump PostgreSQL/Supabase, integridad SHA-256 y política RPO/RTO.
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 self-start sm:self-auto rounded-full border px-2.5 py-1 text-xs font-semibold shrink-0 ${
              backupStatus?.status === 'healthy'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                : backupStatus?.status === 'warning'
                  ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200'
                  : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
            }`}
          >
            {backupStatus?.status === 'healthy' ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Respaldo Verificado
              </>
            ) : backupStatus?.status === 'warning' ? (
              <>
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                Requiere Revisión
              </>
            ) : (
              <>
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                Sin Corridas Registradas
              </>
            )}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3 min-w-0">
          <div className="rounded-lg border border-slate-200/80 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Último Respaldo
            </p>
            {backupStatus?.latestBackup ? (
              <>
                <p className="mt-1.5 text-sm font-bold text-[#0B1528] dark:text-slate-100">
                  {new Date(backupStatus.latestBackup.createdAt).toLocaleString()}
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  Tipo: <span className="font-mono">{backupStatus.latestBackup.backupType}</span> ·{' '}
                  {formatBackupSize(backupStatus.latestBackup.sizeBytes)}
                </p>
              </>
            ) : (
              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                {backupStatus?.note ??
                  'Aún no hay respaldos registrados en public.backup_runs. Ejecuta el workflow supabase-backup.yml.'}
              </p>
            )}
          </div>

          <div className="rounded-lg border border-slate-200/80 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Integridad SHA-256
            </p>
            {backupStatus?.latestBackup?.sha256Checksum ? (
              <>
                <p
                  title={backupStatus.latestBackup.sha256Checksum}
                  className="mt-1.5 font-mono text-xs font-semibold text-[#0B1528] dark:text-slate-100 break-all"
                >
                  {backupStatus.latestBackup.sha256Checksum.slice(0, 32)}…
                </p>
                <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">
                  {backupStatus.latestBackup.verifiedAt
                    ? `Verificado: ${new Date(backupStatus.latestBackup.verifiedAt).toLocaleString()}`
                    : 'Checksum registrado'}
                </p>
              </>
            ) : (
              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                Pendiente de primera verificación criptográfica (`sha256sum` + `pg_restore --list`).
              </p>
            )}
          </div>

          <div className="rounded-lg border border-slate-200/80 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Política RPO / RTO
            </p>
            <p className="mt-1.5 text-sm font-bold text-[#0B1528] dark:text-slate-100">
              RPO {backupStatus?.policy.rpoHours ?? 24}h · RTO {backupStatus?.policy.rtoMinutes ?? 30}m
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 break-words">
              {backupStatus?.policy.scheduleCron ?? '0 4 * * * (04:00 UTC diario)'} · Retención{' '}
              {backupStatus?.policy.retentionDays ?? 30} días
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
