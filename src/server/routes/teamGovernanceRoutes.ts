import express from 'express';
import os from 'node:os';
import v8 from 'node:v8';
import { randomUUID } from 'node:crypto';
import { isGmailConfigured } from '../gmailService.ts';
import {
  canExecutePlatformReset,
  isValidPlatformResetPhrase,
  PLATFORM_RESET_CONFIRMATION_PHRASE,
} from '../../utils/adminLogic.ts';
import {
  getPaymentMode,
  getSupabaseAdmin,
  hasConfiguredSupabaseServer,
  isProduction,
  isValidUuid,
  PUBLIC_ORGANIZATION_ID,
  type OperatorAuthedRequest,
} from '../core/config.ts';
import { createRateLimiter } from '../core/rateLimit.ts';
import { buildRequireSchedulerOidc } from '../core/schedulerAuth.ts';
import {
  buildNetAnalyticsSnapshot,
  formatServerUptime,
  pushServerTelemetry,
  serverHttpMetrics,
  serverStartTimeMs,
  serverTelemetryEvents,
  serverTelemetryMetrics,
  trackDbOperation,
  trackExternalCall,
  type ServerTelemetryEvent,
} from '../core/telemetry.ts';
import {
  clientHeartbeatRegistry,
  sandboxAuditLogs,
  sandboxMessages,
  sandboxPayments,
  sandboxTickets,
} from '../services/ticketService.ts';

const DEFAULT_ORG_ID = PUBLIC_ORGANIZATION_ID;

export interface TeamGovernanceRouterDeps {
  requireOperatorAuth: express.RequestHandler;
  requireAdminOrOwnerRole: express.RequestHandler;
  clearSandboxApplications: () => void;
  requireSchedulerOidc?: express.RequestHandler;
}

export function createTeamGovernanceRouter({
  requireOperatorAuth,
  requireAdminOrOwnerRole,
  clearSandboxApplications,
  requireSchedulerOidc,
}: TeamGovernanceRouterDeps): express.Router {
  const router = express.Router();
  const schedulerOidcGuard = requireSchedulerOidc ?? buildRequireSchedulerOidc();
  const HEALTH_ALERT_COOLDOWN_MS = 15 * 60_000;
  let lastCriticalAlertSentMs = 0;

  const requireHealthCheckAuth: express.RequestHandler = (req, res, next) => {
    if (isProduction || Boolean(process.env.SCHEDULER_OIDC_AUDIENCE?.trim())) {
      void schedulerOidcGuard(req, res, next);
      return;
    }
    void requireOperatorAuth(req, res, (err?: unknown) => {
      if (err) {
        next(err);
        return;
      }
      void requireAdminOrOwnerRole(req, res, next);
    });
  };
  router.get('/api/telemetry/summary', requireOperatorAuth, (_req, res) => {
    const avgAiLatencyMs =
      serverTelemetryMetrics.aiRequestsCount > 0
        ? Math.round(
            serverTelemetryMetrics.aiTotalLatencyMs /
              serverTelemetryMetrics.aiRequestsCount
          )
        : 0;
    const geminiConfigured = Boolean(
      (process.env.GEMINI_API_KEY ?? process.env.API_KEY)?.trim()
    );
    res.json({
      status:
        serverTelemetryMetrics.rbacDeniedCount > 25 ? 'degraded' : 'healthy',
      uptimeSeconds: Math.round((Date.now() - serverStartTimeMs) / 1000),
      nodeVersion: process.version,
      paymentsMode: getPaymentMode(),
      geminiConfigured,
      supabaseConfigured: hasConfiguredSupabaseServer(),
      gmailConfigured: isGmailConfigured(),
      rustdeskCacheWarm: serverTelemetryMetrics.rustdeskDownloadCount > 0,
      metrics: {
        totalRequestsTracked: serverTelemetryMetrics.totalRequestsTracked,
        aiRequestsCount: serverTelemetryMetrics.aiRequestsCount,
        aiFallbackCount: serverTelemetryMetrics.aiFallbackCount,
        avgAiLatencyMs,
        rustdeskDownloadCount: serverTelemetryMetrics.rustdeskDownloadCount,
        paymentIntentsCount: serverTelemetryMetrics.paymentIntentsCount,
        rbacDeniedCount: serverTelemetryMetrics.rbacDeniedCount,
      },
      recentEvents: serverTelemetryEvents.slice(0, 25),
      collectedAt: new Date().toISOString(),
    });
  });

  router.get(
    '/api/admin/telemetry',
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    async (_req, res) => {
      const uptimeSeconds = Math.round((Date.now() - serverStartTimeMs) / 1000);
      const mem = process.memoryUsage();
      const rssMb = Math.round((mem.rss / (1024 * 1024)) * 10) / 10;
      const heapUsedMb = Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10;
      const heapTotalMb = Math.round((mem.heapTotal / (1024 * 1024)) * 10) / 10;
      const heapLimitMb =
        Math.round((v8.getHeapStatistics().heap_size_limit / (1024 * 1024)) * 10) / 10;
      const heapUsedPercent =
        heapLimitMb > 0 ? Math.min(100, Math.round((heapUsedMb / heapLimitMb) * 100)) : 0;
      const totalSystemMb = Math.round(os.totalmem() / (1024 * 1024));
      const freeSystemMb = Math.round(os.freemem() / (1024 * 1024));
      const cpuCores = Math.max(1, os.cpus().length);
      const [load1m = 0, load5m = 0, load15m = 0] = os.loadavg();
      const cpuLoadPercent = Math.min(100, Math.round((load1m / cpuCores) * 100));

      const latencies = serverHttpMetrics.latenciesMs;
      const avgLatencyMs =
        latencies.length > 0
          ? Math.round(
              (latencies.reduce((acc, v) => acc + v, 0) / latencies.length) * 10
            ) / 10
          : 0;
      const sortedLatencies = [...latencies].sort((a, b) => a - b);
      const p95Index =
        sortedLatencies.length > 0
          ? Math.min(sortedLatencies.length - 1, Math.floor(sortedLatencies.length * 0.95))
          : 0;
      const p95LatencyMs =
        sortedLatencies.length > 0 ? sortedLatencies[p95Index] : 0;

      const totalReqs = serverHttpMetrics.totalRequests;
      const totalErrors = serverHttpMetrics.errors4xx + serverHttpMetrics.errors5xx;
      const errorRatePercent =
        totalReqs > 0 ? Math.round((totalErrors / totalReqs) * 1000) / 10 : 0;

      let dbStatus: 'healthy' | 'degraded' | 'fallback_local' = 'fallback_local';
      let dbLatencyMs: number | null = null;
      const counts = {
        tickets: 0,
        organizationMembers: 0,
        technicianPayouts: 0,
        behavioralEvents: 0,
      };

      const supabase = getSupabaseAdmin();
      if (supabase && hasConfiguredSupabaseServer()) {
        const pingStart = process.hrtime.bigint();
        try {
          const [ticketsRes, membersRes, payoutsRes, eventsRes] = await Promise.all([
            supabase.from('tickets').select('id', { count: 'exact', head: true }),
            supabase
              .from('organization_members')
              .select('id', { count: 'exact', head: true }),
            supabase
              .from('technician_payouts')
              .select('id', { count: 'exact', head: true }),
            supabase
              .from('behavioral_events')
              .select('id', { count: 'exact', head: true }),
          ]);
          dbLatencyMs = Math.round(
            Number(process.hrtime.bigint() - pingStart) / 1_000_000
          );
          counts.tickets = ticketsRes.count ?? 0;
          counts.organizationMembers = membersRes.count ?? 0;
          counts.technicianPayouts = payoutsRes.count ?? 0;
          counts.behavioralEvents = eventsRes.count ?? 0;

          const coreFailed = Boolean(ticketsRes.error || membersRes.error);
          dbStatus = coreFailed || dbLatencyMs > 1200 ? 'degraded' : 'healthy';
          trackDbOperation({
            kind: 'read',
            target: 'admin.telemetry.counts',
            ok: !coreFailed,
            latencyMs: dbLatencyMs,
          });
        } catch {
          dbLatencyMs = Math.round(
            Number(process.hrtime.bigint() - pingStart) / 1_000_000
          );
          dbStatus = 'degraded';
          trackDbOperation({
            kind: 'read',
            target: 'admin.telemetry.counts',
            ok: false,
            latencyMs: dbLatencyMs,
          });
        }
      }

      res.json({
        success: true,
        collectedAt: new Date().toISOString(),
        runtime: {
          nodeVersion: process.version,
          platform: `${os.platform()} ${os.arch()}`,
          uptimeSeconds,
          uptimeFormatted: formatServerUptime(uptimeSeconds),
          cpuCores,
          loadAvg1m: Math.round(load1m * 100) / 100,
          loadAvg5m: Math.round(load5m * 100) / 100,
          loadAvg15m: Math.round(load15m * 100) / 100,
          cpuLoadPercent,
          rssMb,
          heapUsedMb,
          heapTotalMb,
          heapLimitMb,
          heapUsedPercent,
          totalSystemMb,
          freeSystemMb,
        },
        http: {
          totalRequests: totalReqs,
          errors4xx: serverHttpMetrics.errors4xx,
          errors5xx: serverHttpMetrics.errors5xx,
          errorRatePercent,
          avgLatencyMs,
          p95LatencyMs,
        },
        database: {
          status: dbStatus,
          latencyMs: dbLatencyMs,
          counts,
        },
      });
    }
  );

  // Analítica de Red: 100% en memoria (0 queries a Supabase), solo owner/admin activos
  router.get(
    '/api/admin/net-analytics',
    createRateLimiter(30, 60_000),
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    (_req, res) => {
      const nowMs = Date.now();
      const activeCutoffMs = nowMs - 5 * 60_000;
      let activeClients5m = 0;
      for (const entry of clientHeartbeatRegistry.values()) {
        if (entry.lastClientHeartbeatMs >= activeCutoffMs) {
          activeClients5m += 1;
        }
      }
      const snapshot = buildNetAnalyticsSnapshot({
        activeClients5m,
        nowMs,
      });
      res.json(snapshot);
    }
  );

  // Slice D: Chequeo proactivo de salud y alerta al Owner (OIDC fail-closed en prod; cooldown 15 min)
  router.post(
    '/api/internal/health-alert-check',
    createRateLimiter(12, 60_000),
    requireHealthCheckAuth,
    async (_req, res) => {
      const nowMs = Date.now();
      const activeCutoffMs = nowMs - 5 * 60_000;
      let activeClients5m = 0;
      for (const entry of clientHeartbeatRegistry.values()) {
        if (entry.lastClientHeartbeatMs >= activeCutoffMs) {
          activeClients5m += 1;
        }
      }

      const snapshot = buildNetAnalyticsSnapshot({
        activeClients5m,
        nowMs,
      });

      const criticalAlerts = snapshot.alerts.filter((a) => a.severity === 'critical');
      const cooldownActive =
        lastCriticalAlertSentMs > 0 && nowMs - lastCriticalAlertSentMs < HEALTH_ALERT_COOLDOWN_MS;
      let alertTriggered = false;
      let emailStatus: 'not_needed' | 'cooldown_suppressed' | 'sent' | 'skipped_unconfigured' | 'failed' =
        'not_needed';

      if (snapshot.healthStatus === 'critical') {
        if (cooldownActive) {
          emailStatus = 'cooldown_suppressed';
        } else {
          alertTriggered = true;
          lastCriticalAlertSentMs = nowMs;
          pushServerTelemetry({
            category: 'system',
            name: 'proactive_health_alert_critical',
            status: 'error',
            metadata: {
              healthScore: snapshot.healthScore,
              criticalAlerts: criticalAlerts.length,
              cpuLoadPercent: snapshot.runtime.cpuLoadPercent,
              heapUsedPercent: snapshot.runtime.heapUsedPercent,
              p95LatencyMs: snapshot.traffic.p95LatencyMs,
            },
          });

          const ownerEmail = process.env.OWNER_ALERT_EMAIL?.trim();
          const resendApiKey = process.env.RESEND_API_KEY?.trim();
          const subject = `[CRÍTICO] Remote Support 365 · Salud ${snapshot.healthScore}/100 (${criticalAlerts.length} alerta${criticalAlerts.length === 1 ? '' : 's'})`;
          const alertLines = criticalAlerts.map(
            (a) => `- ${a.title} (${a.metricValue} vs ${a.threshold}): ${a.recommendedAction}`
          );
          const textBody = [
            'Alerta proactiva de infraestructura y seguridad — Remote Support 365',
            `Fecha: ${snapshot.collectedAt}`,
            `Salud: ${snapshot.healthScore}/100 (${snapshot.healthStatus})`,
            `CPU: ${snapshot.runtime.cpuLoadPercent}% | Heap: ${snapshot.runtime.heapUsedPercent}% (${snapshot.runtime.heapUsedMb}/${snapshot.runtime.heapLimitMb} MB) | p95: ${snapshot.traffic.p95LatencyMs} ms`,
            '',
            'Alertas críticas activas:',
            ...alertLines,
          ].join('\n');

          if (!ownerEmail) {
            emailStatus = 'skipped_unconfigured';
          } else if (resendApiKey) {
            const mailStart = Date.now();
            try {
              const fromAddr =
                process.env.RESEND_FROM_EMAIL?.trim() || 'alerts@remotesupport365.com';
              const mailRes = await fetch('https://api.resend.com/emails', {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${resendApiKey}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  from: fromAddr,
                  to: [ownerEmail],
                  subject,
                  text: textBody,
                }),
              });
              const ok = mailRes.ok;
              trackExternalCall({ provider: 'resend', ok, latencyMs: Date.now() - mailStart });
              emailStatus = ok ? 'sent' : 'failed';
            } catch {
              trackExternalCall({ provider: 'resend', ok: false, latencyMs: Date.now() - mailStart });
              emailStatus = 'failed';
            }
          } else if (isGmailConfigured()) {
            const mailStart = Date.now();
            try {
              const gmailUser = process.env.GMAIL_USER!.trim();
              const gmailPass = process.env.GMAIL_APP_PASSWORD!.trim().replace(/\s+/g, '');
              const { default: nodemailer } = await import('nodemailer');
              const transporter = nodemailer.createTransport({
                host: 'smtp.gmail.com',
                port: 465,
                secure: true,
                auth: { user: gmailUser, pass: gmailPass },
              });
              await transporter.sendMail({
                from: `"Remote Support 365 · Alertas SRE" <${gmailUser}>`,
                to: ownerEmail,
                subject,
                text: textBody,
              });
              trackExternalCall({ provider: 'resend', ok: true, latencyMs: Date.now() - mailStart });
              emailStatus = 'sent';
            } catch {
              trackExternalCall({ provider: 'resend', ok: false, latencyMs: Date.now() - mailStart });
              emailStatus = 'failed';
            }
          } else {
            emailStatus = 'skipped_unconfigured';
          }
        }
      }

      res.json({
        success: true,
        checkedAt: snapshot.collectedAt,
        healthStatus: snapshot.healthStatus,
        healthScore: snapshot.healthScore,
        criticalAlertCount: criticalAlerts.length,
        cooldownActive,
        alertTriggered,
        emailStatus,
      });
    }
  );

  // Slice E: Estado del último respaldo PostgreSQL/Supabase e integridad SHA-256 (Owner/Admin)
  router.get(
    '/api/admin/backups/status',
    createRateLimiter(30, 60_000),
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    async (_req, res) => {
      const policy = {
        rpoHours: 24,
        rtoMinutes: 30,
        scheduleCron: '0 4 * * * (04:00 UTC diario)',
        retentionDays: 30,
        runbookPath: '02-DOCS/wiki/ops/disaster-recovery.md',
      };

      const supabase = getSupabaseAdmin();
      if (!supabase || !hasConfiguredSupabaseServer()) {
        res.json({
          success: true,
          status: 'not_configured_yet',
          latestBackup: null,
          policy,
          note: 'Supabase no configurado en este entorno local; el registro de respaldos se activa en producción.',
        });
        return;
      }

      const dbStart = Date.now();
      try {
        const { data, error } = await supabase
          .from('backup_runs')
          .select('id,backup_type,status,size_bytes,sha256_checksum,storage_ref,verified_at,created_at')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (error) {
          trackDbOperation({
            kind: 'read',
            target: 'backup_runs.latest',
            ok: false,
            latencyMs: Date.now() - dbStart,
          });
          res.json({
            success: true,
            status: 'not_configured_yet',
            latestBackup: null,
            policy,
            note: 'La tabla public.backup_runs aún no está aplicada o no tiene corridas registradas.',
          });
          return;
        }

        trackDbOperation({
          kind: 'read',
          target: 'backup_runs.latest',
          ok: true,
          latencyMs: Date.now() - dbStart,
        });

        if (!data) {
          res.json({
            success: true,
            status: 'not_configured_yet',
            latestBackup: null,
            policy,
            note: 'Aún no se ha ejecutado ninguna corrida de respaldo automatizado.',
          });
          return;
        }

        res.json({
          success: true,
          status: data.status === 'verified' || data.status === 'completed' ? 'healthy' : 'warning',
          latestBackup: {
            id: String(data.id),
            backupType: String(data.backup_type ?? 'pg_dump_custom'),
            status: String(data.status ?? 'completed'),
            sizeBytes: Number(data.size_bytes ?? 0),
            sha256Checksum: data.sha256_checksum ? String(data.sha256_checksum) : null,
            storageRef: data.storage_ref ? String(data.storage_ref) : null,
            verifiedAt: data.verified_at ? String(data.verified_at) : null,
            createdAt: String(data.created_at),
          },
          policy,
        });
      } catch {
        trackDbOperation({
          kind: 'read',
          target: 'backup_runs.latest',
          ok: false,
          latencyMs: Date.now() - dbStart,
        });
        res.json({
          success: true,
          status: 'not_configured_yet',
          latestBackup: null,
          policy,
          note: 'No se pudo consultar el historial de respaldos en este instante.',
        });
      }
    }
  );

  router.post(
    '/api/monitoring/errors',
    createRateLimiter(30, 60_000),
    (req, res) => {
      const body = req.body ?? {};
      const message = String(body.message ?? 'Unknown Frontend Error').slice(0, 300);
      const url = String(body.url ?? '').slice(0, 500);
      const portal = String(body.portal ?? 'client_portal');
      pushServerTelemetry({
        category: 'system',
        name: `frontend_error [${portal}]`,
        status: 'error',
      });
      console.warn(`[Frontend Monitoring Error] (${portal}) ${message} at ${url}`);
      res.json({ success: true });
    }
  );

  router.post(
    '/api/monitoring/performance',
    createRateLimiter(60, 60_000),
    (req, res) => {
      const body = req.body ?? {};
      const metricName = String(body.metricName ?? 'metric').slice(0, 50);
      const value = Number(body.value ?? 0);
      const portal = String(body.portal ?? 'client_portal');
      pushServerTelemetry({
        category: 'system',
        name: `perf_${metricName.toLowerCase()} [${portal}]`,
        status: 'ok',
        latencyMs: Number.isFinite(value) ? Math.round(value) : undefined,
      });
      res.json({ success: true });
    }
  );

  router.post(
    '/api/telemetry/events',
    createRateLimiter(60, 60_000),
    requireOperatorAuth,
    (req, res) => {
      const body = req.body ?? {};
      const allowedCategories = new Set([
        'ai',
        'rustdesk',
        'payment',
        'rbac',
        'system',
      ]);
      const allowedStatuses = new Set(['ok', 'warn', 'error']);
      const category = allowedCategories.has(String(body.category))
        ? (String(body.category) as ServerTelemetryEvent['category'])
        : 'system';
      const status = allowedStatuses.has(String(body.status))
        ? (String(body.status) as ServerTelemetryEvent['status'])
        : 'ok';
      const name = String(body.name ?? 'ui_event')
        .trim()
        .slice(0, 80);
      const latencyMs =
        typeof body.latencyMs === 'number' && Number.isFinite(body.latencyMs)
          ? Math.max(0, Math.min(120_000, Math.round(body.latencyMs)))
          : undefined;

      if (category === 'ai') {
        serverTelemetryMetrics.aiRequestsCount += 1;
        if (latencyMs) serverTelemetryMetrics.aiTotalLatencyMs += latencyMs;
        if (status === 'warn') serverTelemetryMetrics.aiFallbackCount += 1;
      } else if (category === 'rustdesk') {
        serverTelemetryMetrics.rustdeskDownloadCount += 1;
      } else if (category === 'payment') {
        serverTelemetryMetrics.paymentIntentsCount += 1;
      } else if (category === 'rbac' && status === 'warn') {
        serverTelemetryMetrics.rbacDeniedCount += 1;
      }

      pushServerTelemetry({
        category,
        name: name || 'ui_event',
        status,
        latencyMs,
      });

      res.status(202).json({ ok: true });
    }
  );

  interface StoredAiInteraction {
    id: string;
    organization_id: string;
    session_id: string;
    category: string;
    os_type: string;
    feedback: 'helpful' | 'needs_specialist' | 'self_solved';
    resolved_without_ticket: boolean;
    escalated_to_specialist: boolean;
    source: 'gemini' | 'fallback';
    created_at: string;
  }

  interface StoredPolicyInfraction {
    id: string;
    organization_id: string;
    ticket_id: string;
    ticket_code: string;
    sender_role: 'client' | 'technician' | 'system';
    sender_id: string | null;
    sender_label: string;
    infraction_type: 'phone_number' | 'personal_email' | 'external_payment_link' | 'password_request';
    redacted_excerpt: string;
    status: 'open' | 'reviewed' | 'dismissed';
    created_at: string;
  }

  const sandboxAiInteractions: StoredAiInteraction[] = [];
  const sandboxPolicyInfractions: StoredPolicyInfraction[] = [];

  router.post(
    '/api/ai/interactions',
    createRateLimiter(30, 60_000),
    async (req, res) => {
      try {
        const feedback = req.body?.feedback;
        if (
          feedback !== 'helpful' &&
          feedback !== 'needs_specialist' &&
          feedback !== 'self_solved'
        ) {
          res.status(400).json({ success: false, error: 'Feedback de IA inválido.' });
          return;
        }
        const sessionId =
          typeof req.body?.sessionId === 'string' && req.body.sessionId.trim().length >= 3
            ? req.body.sessionId.trim().slice(0, 120)
            : `ai_${randomUUID().slice(0, 10)}`;
        const category =
          typeof req.body?.category === 'string' && req.body.category.trim()
            ? req.body.category.trim().slice(0, 120)
            : 'Diagnóstico general';
        const osType =
          typeof req.body?.osType === 'string' && req.body.osType.trim()
            ? req.body.osType.trim().slice(0, 32)
            : 'Windows';
        const source: 'gemini' | 'fallback' =
          req.body?.source === 'fallback' ? 'fallback' : 'gemini';

        const record: StoredAiInteraction = {
          id: randomUUID(),
          organization_id: DEFAULT_ORG_ID,
          session_id: sessionId,
          category,
          os_type: osType,
          feedback,
          resolved_without_ticket: feedback === 'self_solved' || feedback === 'helpful',
          escalated_to_specialist: feedback === 'needs_specialist',
          source,
          created_at: new Date().toISOString(),
        };

        const supabase = getSupabaseAdmin();
        if (supabase) {
          const { data, error } = await supabase
            .from('ai_interactions')
            .insert(record)
            .select('*')
            .single();
          if (!error && data) {
            res.status(201).json({ success: true, interaction: data });
            return;
          }
        }

        sandboxAiInteractions.unshift(record);
        if (sandboxAiInteractions.length > 500) sandboxAiInteractions.length = 500;
        res.status(201).json({ success: true, mode: 'sandbox', interaction: record });
      } catch {
        res.status(500).json({ success: false, error: 'No se pudo registrar la evaluación de IA.' });
      }
    }
  );

  router.get(
    '/api/admin/ai-interactions',
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    async (_req, res) => {
      try {
        const supabase = getSupabaseAdmin();
        if (supabase) {
          const { data, error } = await supabase
            .from('ai_interactions')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(400);
          if (!error && data) {
            res.json({ success: true, interactions: data });
            return;
          }
        }
        res.json({ success: true, mode: 'sandbox', interactions: sandboxAiInteractions });
      } catch {
        res.status(500).json({ success: false, error: 'Error consultando interacciones IA.' });
      }
    }
  );

  router.post(
    '/api/chat/infractions',
    createRateLimiter(25, 60_000),
    async (req, res) => {
      try {
        const ticketId = typeof req.body?.ticketId === 'string' ? req.body.ticketId.trim() : '';
        const ticketCode =
          typeof req.body?.ticketCode === 'string' ? req.body.ticketCode.trim().slice(0, 32) : '';
        const senderRole = req.body?.senderRole;
        const infractionType = req.body?.infractionType;
        const redactedExcerpt =
          typeof req.body?.redactedExcerpt === 'string'
            ? req.body.redactedExcerpt.trim().slice(0, 180)
            : '';

        if (
          !ticketCode ||
          (senderRole !== 'client' && senderRole !== 'technician' && senderRole !== 'system') ||
          !['phone_number', 'personal_email', 'external_payment_link', 'password_request'].includes(
            infractionType
          ) ||
          !redactedExcerpt
        ) {
          res.status(400).json({ success: false, error: 'Datos de alerta de política inválidos.' });
          return;
        }

        const supabase = getSupabaseAdmin();
        if (supabase && isValidUuid(ticketId)) {
          // Verify caller owns room token or valid operator JWT before writing
          const authHeader = String(req.headers.authorization ?? '');
          const roomToken =
            typeof req.body?.clientSessionToken === 'string'
              ? req.body.clientSessionToken.trim()
              : '';
          let authorized = false;

          if (authHeader.startsWith('Bearer ')) {
            const jwt = authHeader.slice(7).trim();
            const { data: userData } = await supabase.auth.getUser(jwt);
            if (userData?.user?.id) {
              authorized = true;
            }
          }
          if (!authorized && roomToken) {
            const { data: ticketRow } = await supabase
              .from('tickets')
              .select('id, client_session_token')
              .eq('id', ticketId)
              .maybeSingle();
            if (ticketRow?.client_session_token === roomToken) {
              authorized = true;
            }
          }
          if (!authorized && isProduction) {
            res.status(403).json({ success: false, error: 'Sesión no autorizada para registrar alerta.' });
            return;
          }
        }

        const record: StoredPolicyInfraction = {
          id: randomUUID(),
          organization_id: DEFAULT_ORG_ID,
          ticket_id: isValidUuid(ticketId) ? ticketId : randomUUID(),
          ticket_code: ticketCode,
          sender_role: senderRole,
          sender_id:
            typeof req.body?.senderId === 'string' && isValidUuid(req.body.senderId)
              ? req.body.senderId
              : null,
          sender_label:
            typeof req.body?.senderLabel === 'string' && req.body.senderLabel.trim()
              ? req.body.senderLabel.trim().slice(0, 80)
              : senderRole === 'technician'
                ? 'Especialista'
                : 'Cliente',
          infraction_type: infractionType,
          redacted_excerpt: redactedExcerpt,
          status: 'open',
          created_at: new Date().toISOString(),
        };

        if (supabase) {
          const { data, error } = await supabase
            .from('policy_infractions')
            .insert({
              ...record,
              ticket_id: isValidUuid(ticketId) ? ticketId : null,
            })
            .select('*')
            .single();
          if (!error && data) {
            res.status(201).json({ success: true, infraction: data });
            return;
          }
        }

        sandboxPolicyInfractions.unshift(record);
        if (sandboxPolicyInfractions.length > 400) sandboxPolicyInfractions.length = 400;
        res.status(201).json({ success: true, mode: 'sandbox', infraction: record });
      } catch {
        res.status(500).json({ success: false, error: 'Error registrando alerta de política.' });
      }
    }
  );

  router.get(
    '/api/admin/policy-infractions',
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    async (_req, res) => {
      try {
        const supabase = getSupabaseAdmin();
        if (supabase) {
          const { data, error } = await supabase
            .from('policy_infractions')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(300);
          if (!error && data) {
            res.json({ success: true, infractions: data });
            return;
          }
        }
        res.json({ success: true, mode: 'sandbox', infractions: sandboxPolicyInfractions });
      } catch {
        res.status(500).json({ success: false, error: 'Error consultando infracciones.' });
      }
    }
  );

  router.post(
    '/api/admin/members/:id/sanction',
    createRateLimiter(20, 60_000),
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    async (req, res) => {
      try {
        const memberId = String(req.params.id ?? '').trim();
        const action = req.body?.action;
        const reason =
          typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 320) : '';

        if (!isValidUuid(memberId)) {
          res.status(400).json({ ok: false, error: 'ID de miembro inválido.' });
          return;
        }
        if (action !== 'warn' && action !== 'suspend_offers' && action !== 'ban') {
          res.status(400).json({ ok: false, error: 'Acción disciplinaria inválida.' });
          return;
        }
        if (reason.length < 6) {
          res.status(400).json({ ok: false, error: 'Debes indicar un motivo mínimo de 6 caracteres.' });
          return;
        }

        const operator = (req as express.Request & { operator?: { userId?: string; email?: string } }).operator;
        const nowIso = new Date().toISOString();
        const nextSanctionLevel =
          action === 'warn'
            ? 'warning'
            : action === 'suspend_offers'
              ? 'offers_suspended'
              : 'banned';

        const supabase = getSupabaseAdmin();
        if (supabase) {
          const { data: target, error: findErr } = await supabase
            .from('organization_members')
            .select('id, organization_id, user_id, full_name, email, role')
            .eq('id', memberId)
            .maybeSingle();

          if (findErr || !target) {
            res.status(404).json({ ok: false, error: 'Especialista no encontrado.' });
            return;
          }
          if (target.role === 'owner' || (operator?.userId && target.user_id === operator.userId)) {
            res.status(403).json({
              ok: false,
              error: 'No está permitido sancionar al propietario ni tu propia cuenta.',
            });
            return;
          }

          const memberPatch: Record<string, unknown> = {
            sanction_level: nextSanctionLevel,
            sanction_reason: reason,
            sanctioned_at: nowIso,
          };
          if (action === 'ban') {
            memberPatch.status = 'suspended';
          }

          const { error: updateErr } = await supabase
            .from('organization_members')
            .update(memberPatch)
            .eq('id', memberId);

          if (updateErr) {
            res.status(500).json({ ok: false, error: 'No se pudo aplicar la sanción en base de datos.' });
            return;
          }

          if (target.user_id && (action === 'suspend_offers' || action === 'ban')) {
            await supabase
              .from('technician_profiles')
              .update({
                accepting_requests: false,
                availability_status: action === 'ban' ? 'offline' : 'paused',
                updated_at: nowIso,
              })
              .eq('user_id', target.user_id);
          }

          const actionLabel =
            action === 'warn'
              ? 'Advertencia formal'
              : action === 'suspend_offers'
                ? 'Suspensión de ofertas de despacho'
                : 'Baneo de cuenta';

          await supabase.from('audit_logs').insert({
            organization_id: target.organization_id || DEFAULT_ORG_ID,
            actor_type: 'system',
            actor_label: operator?.email || 'Admin Gobernanza',
            action: `${actionLabel} aplicada a ${target.full_name} (${target.email}). Motivo: ${reason}`,
            target_ref: `MEMBER-${memberId.slice(0, 8).toUpperCase()}`,
          });

          res.json({ ok: true, sanctionLevel: nextSanctionLevel, sanctionedAt: nowIso });
          return;
        }

        res.json({ ok: true, mode: 'sandbox', sanctionLevel: nextSanctionLevel, sanctionedAt: nowIso });
      } catch {
        res.status(500).json({ ok: false, error: 'Error interno aplicando sanción.' });
      }
    }
  );


  router.post(
    '/api/admin/system/reset',
    createRateLimiter(10, 60_000),
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    async (req, res) => {
      try {
        const runtimeNodeEnv = String(process.env.NODE_ENV ?? '').trim().toLowerCase();
        if (
          (isProduction || runtimeNodeEnv === 'production') &&
          String(process.env.LOCK_PLATFORM_RESET ?? '').trim().toLowerCase() === 'true'
        ) {
          res.status(403).json({
            ok: false,
            error:
              'Reinicio total bloqueado en producción por política de seguridad (LOCK_PLATFORM_RESET=true).',
          });
          return;
        }

        const operator = (req as OperatorAuthedRequest).operator;
        if (!operator || !canExecutePlatformReset(operator.role, 'active')) {
          res.status(403).json({
            ok: false,
            error: 'Gobierno RBAC: solo cuentas Owner o Admin activas pueden ejecutar la limpieza total.',
          });
          return;
        }

        const confirmationPhrase = req.body?.confirmationPhrase;
        const clearStorageKyc = req.body?.clearStorageKyc === true;

        if (!isValidPlatformResetPhrase(confirmationPhrase)) {
          res.status(400).json({
            ok: false,
            error: `Frase de confirmación inválida. Escribe exactamente "${PLATFORM_RESET_CONFIRMATION_PHRASE}".`,
          });
          return;
        }

        const nowIso = new Date().toISOString();
        const supabase = getSupabaseAdmin();

        if (!supabase) {
          sandboxTickets.clear();
          sandboxMessages.clear();
          sandboxPayments.clear();
          clearSandboxApplications();
          sandboxAiInteractions.length = 0;
          sandboxPolicyInfractions.length = 0;
          sandboxAuditLogs.length = 0;

          const clearedTables = [
            'ticket_messages',
            'technician_payouts',
            'payments',
            'policy_infractions',
            'ai_interactions',
            'behavioral_events',
            'remote_sessions',
            'client_devices',
            'enterprise_leads',
            'technician_applications',
            'tickets',
            'audit_logs',
            'organization_members(non-owner)',
            'technician_profiles(non-owner)',
            'organizations(secondary)',
            ...(clearStorageKyc ? ['storage:kyc-documents'] : []),
          ];

          const auditEntry = {
            id: randomUUID(),
            organization_id: PUBLIC_ORGANIZATION_ID,
            actor_type: 'system' as const,
            actor_label: `${operator.userId} (${operator.role})`,
            action: 'PLATFORM_FULL_RESET',
            target_ref: clearStorageKyc ? 'SYSTEM+KYC' : 'SYSTEM',
            created_at: nowIso,
          };
          sandboxAuditLogs.push(auditEntry);

          res.json({
            ok: true,
            mode: 'sandbox',
            clearedTables,
            removedKycFilesCount: 0,
            auditEntry,
          });
          return;
        }

        // Verificación estricta de membresía activa owner/admin en public.organization_members
        const { data: activeMemberships, error: memErr } = await supabase
          .from('organization_members')
          .select('id, email, role, status')
          .eq('user_id', operator.userId)
          .eq('status', 'active')
          .in('role', ['owner', 'admin'])
          .limit(5);

        if (memErr) {
          res.status(500).json({
            ok: false,
            error: 'No se pudo validar la membresía administrativa en Supabase.',
          });
          return;
        }

        const verifiedMembership = (activeMemberships ?? [])[0] as
          | { id: string; email?: string | null; role: string; status: string }
          | undefined;

        let actorRole = verifiedMembership?.role ?? '';
        let actorEmail = verifiedMembership?.email?.trim() ?? '';

        if (!verifiedMembership) {
          const { data: profileRow } = await supabase
            .from('profiles')
            .select('email, role')
            .eq('id', operator.userId)
            .maybeSingle();
          if (profileRow?.role === 'admin') {
            actorRole = 'owner';
            actorEmail = typeof profileRow.email === 'string' ? profileRow.email.trim() : '';
          }
        }

        if (!canExecutePlatformReset(actorRole, 'active')) {
          res.status(403).json({
            ok: false,
            error: 'Acceso denegado: se requiere membresía activa con rol owner o admin.',
          });
          return;
        }

        if (!actorEmail) {
          try {
            const { data: authUser } = await supabase.auth.admin.getUserById(operator.userId);
            actorEmail = authUser?.user?.email?.trim() || operator.userId;
          } catch {
            actorEmail = operator.userId;
          }
        }

        const clearedTables: string[] = [];
        const isMissingTableError = (
          err: { code?: string; message?: string } | null
        ): boolean => {
          if (!err) return false;
          const code = String(err.code ?? '');
          const msg = String(err.message ?? '');
          return (
            code === '42P01' ||
            code === 'PGRST205' ||
            /could not find the table/i.test(msg)
          );
        };

        const operationalTables = [
          'ticket_messages',
          'technician_payouts',
          'payments',
          'policy_infractions',
          'ai_interactions',
          'behavioral_events',
          'remote_sessions',
          'client_devices',
          'enterprise_leads',
          'technician_applications',
          'tickets',
          'audit_logs',
        ] as const;

        for (const table of operationalTables) {
          const { error: delErr } = await supabase
            .from(table)
            .delete()
            .not('id', 'is', null);
          if (delErr) {
            if (isMissingTableError(delErr)) continue;
            res.status(500).json({
              ok: false,
              error: `No se pudo limpiar la tabla ${table}: ${delErr.message}`,
            });
            return;
          }
          clearedTables.push(table);
        }

        // Identificar user_ids de cuentas owner para conservarlos intactos
        const { data: ownerRows } = await supabase
          .from('organization_members')
          .select('id, user_id')
          .eq('role', 'owner');

        const ownerUserIds = Array.from(
          new Set(
            ((ownerRows ?? []) as Array<{ id: string; user_id: string | null }>)
              .map((row) => row.user_id)
              .filter((uid): uid is string => typeof uid === 'string' && isValidUuid(uid))
          )
        );
        if (
          actorRole === 'owner' &&
          isValidUuid(operator.userId) &&
          !ownerUserIds.includes(operator.userId)
        ) {
          ownerUserIds.push(operator.userId);
        }

        // Eliminar miembros no-owner en organization_members
        const { error: nonOwnerMemErr } = await supabase
          .from('organization_members')
          .delete()
          .neq('role', 'owner');
        if (nonOwnerMemErr && !isMissingTableError(nonOwnerMemErr)) {
          res.status(500).json({
            ok: false,
            error: `No se pudieron limpiar miembros no-owner: ${nonOwnerMemErr.message}`,
          });
          return;
        }
        clearedTables.push('organization_members(non-owner)');

        // Eliminar perfiles técnicos ajenos a cuentas owner
        const techProfileDelete =
          ownerUserIds.length > 0
            ? supabase
                .from('technician_profiles')
                .delete()
                .not('user_id', 'in', `(${ownerUserIds.join(',')})`)
            : supabase.from('technician_profiles').delete().not('user_id', 'is', null);
        const { error: nonOwnerTechErr } = await techProfileDelete;
        if (nonOwnerTechErr && !isMissingTableError(nonOwnerTechErr)) {
          res.status(500).json({
            ok: false,
            error: `No se pudieron limpiar perfiles técnicos no-owner: ${nonOwnerTechErr.message}`,
          });
          return;
        }
        clearedTables.push('technician_profiles(non-owner)');

        // Eliminar organizaciones secundarias conservando intacta HQ
        const { error: secOrgErr } = await supabase
          .from('organizations')
          .delete()
          .neq('id', PUBLIC_ORGANIZATION_ID);
        if (secOrgErr && !isMissingTableError(secOrgErr)) {
          res.status(500).json({
            ok: false,
            error: `No se pudieron limpiar organizaciones secundarias: ${secOrgErr.message}`,
          });
          return;
        }
        clearedTables.push('organizations(secondary)');

        // Resetear contadores de HQ y agentes IA sin borrar organización ni catálogo de planes
        await supabase
          .from('organizations')
          .update({ ai_credits_used: 0 })
          .eq('id', PUBLIC_ORGANIZATION_ID);
        await supabase
          .from('ai_agents_config')
          .update({ credits_used: 0 })
          .eq('organization_id', PUBLIC_ORGANIZATION_ID);

        const applyResilientUpdate = async (
          table: string,
          initialPatch: Record<string, unknown>,
          filterCol: string,
          filterOp: 'eq' | 'in',
          filterVal: string | string[]
        ): Promise<void> => {
          const patch = { ...initialPatch };
          for (let attempt = 0; attempt < 6; attempt += 1) {
            if (Object.keys(patch).length === 0) break;
            const query = supabase.from(table).update(patch);
            const { error } =
              filterOp === 'in'
                ? await query.in(filterCol, filterVal as string[])
                : await query.eq(filterCol, filterVal as string);
            if (!error) break;
            const msg = String(error.message ?? '');
            const missingCol =
              msg.match(/Could not find the '([^']+)' column/i)?.[1] ||
              msg.match(/column\s+"([^"]+)"\s+of\s+relation/i)?.[1];
            if (missingCol && missingCol in patch) {
              delete patch[missingCol];
              continue;
            }
            break;
          }
        };

        await applyResilientUpdate(
          'organization_members',
          {
            sanction_level: 'none',
            sanction_reason: null,
            sanctioned_at: null,
            resolved_count: 0,
            rating: 5.0,
          },
          'role',
          'eq',
          'owner'
        );

        if (ownerUserIds.length > 0) {
          await applyResilientUpdate(
            'technician_profiles',
            {
              rating: 5.0,
              active_sessions_count: 0,
              resolved_count: 0,
            },
            'user_id',
            'in',
            ownerUserIds
          );
        }

        // Opcional: vaciar archivos de prueba del bucket privado kyc-documents
        let removedKycFilesCount = 0;
        if (clearStorageKyc) {
          const collectBucketFiles = async (
            prefix: string,
            depth: number
          ): Promise<string[]> => {
            if (depth > 4) return [];
            const { data: items, error: listErr } = await supabase.storage
              .from('kyc-documents')
              .list(prefix, { limit: 100 });
            if (listErr || !Array.isArray(items) || items.length === 0) return [];
            const files: string[] = [];
            for (const item of items) {
              const name = typeof item.name === 'string' ? item.name.trim() : '';
              if (!name || name === '.emptyFolderPlaceholder' || name.includes('..')) {
                continue;
              }
              const fullPath = prefix ? `${prefix}/${name}` : name;
              if (item.id === null) {
                const nested = await collectBucketFiles(fullPath, depth + 1);
                files.push(...nested);
              } else {
                files.push(fullPath);
              }
            }
            return files;
          };

          const kycPaths = await collectBucketFiles('', 0);
          for (let i = 0; i < kycPaths.length; i += 100) {
            const batch = kycPaths.slice(i, i + 100);
            const { error: rmErr } = await supabase.storage
              .from('kyc-documents')
              .remove(batch);
            if (!rmErr) {
              removedKycFilesCount += batch.length;
            }
          }
          clearedTables.push('storage:kyc-documents');
        }

        // Insertar un único registro inmutable de auditoría
        const auditEntry = {
          id: randomUUID(),
          organization_id: PUBLIC_ORGANIZATION_ID,
          actor_type: 'system' as const,
          actor_label: `${actorEmail} (${actorRole})`,
          action: 'PLATFORM_FULL_RESET',
          target_ref: clearStorageKyc ? 'SYSTEM+KYC' : 'SYSTEM',
          created_at: nowIso,
        };
        await supabase.from('audit_logs').insert(auditEntry);

        res.json({
          ok: true,
          clearedTables,
          removedKycFilesCount,
          auditEntry,
        });
      } catch {
        res.status(500).json({
          ok: false,
          error: 'Error interno ejecutando el reinicio total de la plataforma.',
        });
      }
    }
  );
  return router;
}
