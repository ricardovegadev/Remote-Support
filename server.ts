import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { GoogleGenAI } from '@google/genai';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildRequireOperatorAuth,
  requireAdminOrOwnerRole,
  resolveOperatorFromRequest,
} from './src/server/core/auth.ts';
import {
  createPublicTicketCode,
  extractRoomToken,
  getPaymentMode,
  getSupabaseAdmin,
  hasConfiguredSupabaseServer,
  HOST,
  INITIAL_SERVER_BUSINESS_CONFIG,
  isAdultBirthDate,
  isLocalSandboxOnly,
  isProduction,
  isSandboxPaymentsEnabled,
  isValidTicketCode,
  isValidUuid,
  parseCliArg,
  PORT,
  PUBLIC_CATEGORIES,
  PUBLIC_OPERATING_SYSTEMS,
  PUBLIC_ORGANIZATION_ID,
  PUBLIC_SERVICE_TIERS,
  safeTokenEquals,
  SANDBOX_PAYPAL_WEBHOOK_SECRET,
  SANDBOX_STRIPE_WEBHOOK_SECRET,
  type OperatorAuthedRequest,
  type ServerAppDeps,
  type ServerOperatorRole,
} from './src/server/core/config.ts';
import {
  createRateLimiter,
  hashClientIpKey,
  resolveTrustedClientIp,
} from './src/server/core/rateLimit.ts';
import {
  formatServerUptime,
  pushServerTelemetry,
  recordHttpSample,
  serverHttpMetrics,
  serverStartTimeMs,
  serverTelemetryEvents,
  serverTelemetryMetrics,
  type ServerTelemetryEvent,
} from './src/server/core/telemetry.ts';
import { createPublicRouter } from './src/server/routes/publicRoutes.ts';
import { createRustdeskRouter } from './src/server/routes/rustdeskRoutes.ts';
import { createAiRouter } from './src/server/routes/aiRoutes.ts';
import { createPrivacyRouter } from './src/server/routes/privacyRoutes.ts';
import { createTicketRouter } from './src/server/routes/ticketRoutes.ts';
import { normalizeCategoryForOs } from './src/server/services/geminiService.ts';
import {
  calculateServerNetPayout,
  estimateServerGatewayFeeUsd,
  findSandboxTicketById,
  getAuthoritativePrice,
  loadPayableTicket,
  markTicketAuthorized,
  markTicketPaid,
  roundServerUsd,
  sandboxAuditLogs,
  sandboxMessages,
  sandboxPayments,
  sandboxTickets,
  type PayableTicket,
} from './src/server/services/ticketService.ts';
export type { ServerAppDeps };
import {
  isGmailConfigured,
  sendClientTicketCreatedEmail,
  sendPrivacyOtpEmail,
  sendTechnicianApprovedEmail,
  sendTechnicianRejectedEmail,
} from './src/server/gmailService.ts';
import { evaluateTechnicianAssessment } from './src/server/techAssessmentKey.ts';
import {
  buildServerBusinessConfig,
  computeNetCommissionBreakdown,
  getConfiguredCommissionTier,
  getConfiguredTierPriceUsd,
} from './src/config/businessConfig.ts';
import {
  applyClientPriceAdjustmentDecision,
  buildConnectionPausePatch,
  buildHardwareFaultClosure,
  canOperatorReadTicketPii,
  canReassignOrEscalateTicket,
  createPriceAdjustmentProposal,
  evaluateCaptureEligibility,
  normalizeCsatSubmission,
  projectUnassignedPoolTicket,
  validateHandoverNotes,
} from './src/utils/ticketLogic.ts';
import {
  buildSessionRecoveryEmailPayload,
  isResendConfigured,
  sendTransactionalEmail,
} from './src/server/transactionalEmailService.ts';
import {
  ACTIVE_STANDBY_SECONDS,
  ENABLE_AUTO_RECOVERY_EMAIL,
  RECOVERY_WINDOW_HOURS,
} from './src/config/features.ts';
import {
  buildDiagnosticSnapshot,
  buildPartialClosurePatch,
  buildRecoveryRoomUrl,
  buildStandbyTransitionPatch,
  CLIENT_HEARTBEAT_STALE_MS,
  evaluateHeartbeatRecovery,
  evaluateRecoveryEmailTransition,
  evaluateRecoveryResume,
  isClosedTicketStatus,
  isRecoveryWindowExpired,
  isStandbyExpired,
  PRIORITY_RETURN_WINDOW_SECONDS,
} from './src/utils/reconnectionLogic.ts';
import {
  canExecutePlatformReset,
  isValidPlatformResetPhrase,
  PLATFORM_RESET_CONFIRMATION_PHRASE,
} from './src/utils/adminLogic.ts';
import {
  getLocalizedGuideContent,
  isGuideReviewedForLanguage,
  SAFE_TROUBLESHOOTING_GUIDES,
  type SafeTroubleshootingGuide,
} from './src/data/safeTroubleshootingGuides.ts';
import {
  buildBasicPreDiagnosisFallback,
  buildGuideStepPayload,
  classifyHighRiskIncident,
  consumeAiQuotaViaSupabase,
  createAiUsageLimiter,
  normalizeClientIp,
  normalizeSupportedLanguage,
  readAiFreeLimitsFromEnv,
  resolveTrustProxyHops,
  selectReviewedGuideForIncident,
  validateAssistantOutputSafety,
  type AiFreeLimitsConfig,
  type AiUsageCheckResult,
} from './src/utils/aiAssistantGuard.ts';
import type {
  DiagnosticSnapshot,
  HardwareDiagnosisReport,
  OperatingSystem,
  PriceAdjustmentProposal,
  ServiceTier,
  SupportedLanguage,
} from './src/types/support.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);


let stripeSdkPromise: Promise<typeof import('stripe')> | null = null;
async function createStripeClient(apiKey: string): Promise<Stripe> {
  if (!stripeSdkPromise) {
    stripeSdkPromise = import('stripe');
  }
  const { default: StripeCtor } = await stripeSdkPromise;
  return new StripeCtor(apiKey);
}

export function createServerApp(deps: ServerAppDeps = {}) {
  const requireOperatorAuth = buildRequireOperatorAuth(deps);
  const app = express();
  const trustProxyHops =
    typeof deps.trustProxyHops === 'number' &&
    Number.isInteger(deps.trustProxyHops) &&
    deps.trustProxyHops >= 0 &&
    deps.trustProxyHops <= 10
      ? deps.trustProxyHops
      : resolveTrustProxyHops(process.env);
  app.set('trust proxy', trustProxyHops);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self' https://aistudio.google.com https://*.usercontent.goog; form-action 'self'; img-src 'self' data: https:; font-src 'self' https://fonts.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; script-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss: https://*.supabase.co https://api.github.com https://generativelanguage.googleapis.com; frame-src https://checkout.stripe.com https://www.paypal.com https://www.sandbox.paypal.com"
    );
    if (isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });
  app.use((req, res, next) => {
    const startedAt = process.hrtime.bigint();
    res.on('finish', () => {
      if (req.path.startsWith('/api/')) {
        const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
        recordHttpSample(res.statusCode, elapsedMs);
      }
    });
    next();
  });
  app.use('/api/payments/stripe/webhook', express.raw({ type: 'application/json', limit: '1mb' }));
  app.use('/api/payments/paypal/webhook', express.raw({ type: 'application/json', limit: '1mb' }));
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/ai', createRateLimiter(15, 60_000));
  const aiLimitsConfig = deps.aiLimits ?? readAiFreeLimitsFromEnv();
  const aiUsageLimiter = createAiUsageLimiter(aiLimitsConfig, deps.aiNowFn);
  const activeAiGuides = deps.aiGuides ?? SAFE_TROUBLESHOOTING_GUIDES;
  const paymentsRateLimiter = createRateLimiter(12, 60_000);
  app.use('/api/payments', (req, res, next) => {
    if (req.path === '/stripe/webhook' || req.path === '/paypal/webhook') {
      next();
      return;
    }
    paymentsRateLimiter(req, res, next);
  });
  app.use('/api/payments', (req, res, next) => {
    if ((isProduction && getPaymentMode() !== 'live') ||
        (isSandboxPaymentsEnabled() && !isLocalSandboxOnly())) {
      res.status(503).json({ success: false, error: 'El modo de pago configurado no es válido para este entorno.' });
      return;
    }
    if (isProduction && req.path.startsWith('/paypal') && process.env.PAYPAL_MODE?.trim().toLowerCase() !== 'live') {
      res.status(503).json({ success: false, error: 'PayPal debe configurarse en modo live antes de aceptar pagos.' });
      return;
    }
    next();
  });

  app.use(createPublicRouter());

  app.get(
    '/api/admin/payments',
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    async (req, res) => {
      try {
        const supabase = getSupabaseAdmin();
        const orgFilter =
          typeof req.query.organization_id === 'string' && isValidUuid(req.query.organization_id)
            ? req.query.organization_id
            : null;
        if (!supabase) {
          const all = Array.from(sandboxPayments.values());
          const filtered = orgFilter
            ? all.filter((item) => item.organization_id === orgFilter)
            : all;
          res.json({ success: true, payments: filtered });
          return;
        }
        let query = supabase
          .from('payments')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200);
        if (orgFilter) {
          query = query.eq('organization_id', orgFilter);
        }
        const { data, error } = await query;
        if (error) {
          res.status(500).json({ success: false, error: 'No se pudo consultar el libro de pagos.' });
          return;
        }
        res.json({ success: true, payments: data ?? [] });
      } catch {
        res.status(500).json({ success: false, error: 'No se pudo consultar el libro de pagos.' });
      }
    }
  );

  app.get('/api/telemetry/summary', requireOperatorAuth, (_req, res) => {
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

  app.get(
    '/api/admin/telemetry',
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    async (_req, res) => {
      const uptimeSeconds = Math.round((Date.now() - serverStartTimeMs) / 1000);
      const mem = process.memoryUsage();
      const rssMb = Math.round((mem.rss / (1024 * 1024)) * 10) / 10;
      const heapUsedMb = Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10;
      const heapTotalMb = Math.round((mem.heapTotal / (1024 * 1024)) * 10) / 10;
      const heapUsedPercent =
        heapTotalMb > 0 ? Math.min(100, Math.round((heapUsedMb / heapTotalMb) * 100)) : 0;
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
        } catch {
          dbLatencyMs = Math.round(
            Number(process.hrtime.bigint() - pingStart) / 1_000_000
          );
          dbStatus = 'degraded';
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

  app.post(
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

  app.post(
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

  app.post(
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

  const { router: ticketRouter, runReconnectionSweep } = createTicketRouter({
    deps,
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    normalizeSecret,
    createStripeClient,
    getPayPalBaseUrl,
    fetchPayPalAccessToken,
    getPublicBaseUrl,
  });
  app.use(ticketRouter);
  app.locals.runReconnectionSweep = runReconnectionSweep;
  app.use(createPrivacyRouter());

  // P1: Stripe Billing Portal for real Pyme 1-click subscription cancellation
  app.post(
    '/api/payments/stripe/billing-portal',
    createRateLimiter(15, 60_000),
    requireOperatorAuth,
    async (req, res) => {
      try {
        const stripeKey = normalizeSecret(process.env.STRIPE_SECRET_KEY);
        const customerId =
          typeof req.body?.stripeCustomerId === 'string'
            ? req.body.stripeCustomerId.trim()
            : '';
        const baseUrl = getPublicBaseUrl();

        if (!stripeKey || !customerId) {
          if (isProduction) {
            res.status(503).json({
              success: false,
              error: 'Stripe Billing Portal no está configurado para esta suscripción.',
            });
            return;
          }
          res.json({
            success: true,
            mode: 'sandbox',
            url: `${baseUrl ?? `http://localhost:${PORT}`}/dashboard`,
          });
          return;
        }

        const stripe = await createStripeClient(stripeKey);
        const session = await stripe.billingPortal.sessions.create({
          customer: customerId,
          return_url: `${baseUrl ?? `http://localhost:${PORT}`}/dashboard`,
        });
        res.json({ success: true, url: session.url });
      } catch {
        res.status(500).json({
          success: false,
          error: 'No se pudo generar el portal de facturación Stripe.',
        });
      }
    }
  );

  app.use(createRustdeskRouter());
  app.use(
    createAiRouter({
      deps,
      requireOperatorAuth,
      aiLimitsConfig,
      aiUsageLimiter,
      activeAiGuides,
    })
  );

  function getPublicBaseUrl(): string | null {
    const envUrl = process.env.APP_URL?.trim();
    if (envUrl && envUrl !== 'MY_APP_URL') {
      try {
        const parsed = new URL(envUrl);
        if (parsed.protocol === 'https:' || (!isProduction && parsed.protocol === 'http:')) {
          return parsed.origin;
        }
      } catch {
        return null;
      }
    }
    return isProduction ? null : `http://localhost:${PORT}`;
  }

  function normalizeSecret(raw: string | undefined): string | null {
    if (!raw) return null;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('YOUR_')) return null;
    return trimmed;
  }

  function getPayPalBaseUrl(): string {
    return process.env.PAYPAL_MODE?.trim().toLowerCase() === 'live'
      ? 'https://api-m.paypal.com'
      : 'https://api-m.sandbox.paypal.com';
  }

  async function fetchPayPalAccessToken(
    clientId: string,
    clientSecret: string
  ): Promise<string> {
    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const tokenRes = await fetch(`${getPayPalBaseUrl()}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });
    if (!tokenRes.ok) {
      const detail = await tokenRes.text().catch(() => '');
      throw new Error(`PayPal OAuth2 error (${tokenRes.status}): ${detail}`);
    }
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      throw new Error('PayPal OAuth2 response missing access_token');
    }
    return tokenJson.access_token;
  }

  app.post('/api/payments/stripe/webhook', async (req, res) => {
    const rawStripeKey = normalizeSecret(process.env.STRIPE_SECRET_KEY);
    const rawWebhookSecret = normalizeSecret(process.env.STRIPE_WEBHOOK_SECRET);
    const useSandboxSecret = !isProduction && isLocalSandboxOnly() && (!rawStripeKey || !rawWebhookSecret);
    const stripeKey = rawStripeKey ?? (useSandboxSecret ? 'sk_test_sandbox_local' : null);
    const webhookSecret = rawWebhookSecret ?? (useSandboxSecret ? SANDBOX_STRIPE_WEBHOOK_SECRET : null);
    if (!stripeKey || !webhookSecret) {
      res.status(503).json({ success: false, error: 'El webhook de Stripe no está configurado correctamente.' });
      return;
    }

    const signature = req.headers['stripe-signature'];
    if (typeof signature !== 'string' || !Buffer.isBuffer(req.body)) {
      res.status(400).json({ success: false, error: 'Firma o cuerpo de webhook de Stripe inválido.' });
      return;
    }

    let event: Stripe.Event;
    let stripe: Stripe;
    try {
      stripe = await createStripeClient(stripeKey);
      event = stripe.webhooks.constructEvent(req.body, signature, webhookSecret);
    } catch {
      res.status(400).json({ success: false, error: 'Firma de webhook de Stripe inválida.' });
      return;
    }

    try {
      if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.status !== 'complete' || session.payment_status !== 'paid') {
          res.json({ received: true, pending: true });
          return;
        }
        const metadata = session.metadata ?? {};
        const ticketCode = String(metadata.ticketCode ?? '').trim().toUpperCase();
        if (!isValidTicketCode(ticketCode) || (isProduction && !hasConfiguredSupabaseServer())) {
          res.status(isValidTicketCode(ticketCode) ? 503 : 400).json({
            received: false,
            error: 'No se pudo validar el ticket o el almacenamiento de pagos.',
          });
          return;
        }
        const ticket = await loadPayableTicket(ticketCode);
        const expectedAmount = ticket
          ? getAuthoritativePrice(ticket)
          : null;
        const expectedMode = ticket?.billing_mode === 'pyme_monthly' ? 'subscription' : 'payment';
        const subscriptionId = typeof session.subscription === 'string'
          ? session.subscription
          : session.subscription?.id ?? null;
        const validSession = Boolean(
          ticket && expectedAmount !== null &&
          metadata.ticketCode === ticketCode &&
          metadata.serviceTier === ticket.service_tier &&
          metadata.billingMode === ticket.billing_mode &&
          session.currency === 'usd' &&
          session.amount_total === Math.round(expectedAmount * 100) &&
          session.mode === expectedMode &&
          (expectedMode !== 'subscription' || subscriptionId)
        );
        if (!validSession || !ticket || expectedAmount === null) {
          res.status(400).json({ received: false, error: 'Los datos de pago no coinciden con el ticket esperado.' });
          return;
        }
        const updated = await markTicketPaid(ticket, session.id, subscriptionId, {
          provider: useSandboxSecret ? 'sandbox' : 'stripe',
          amountUsd: expectedAmount,
        });
        if (!updated) {
          res.status(409).json({ received: false, error: 'No se pudo guardar el pago verificado.' });
          return;
        }
      } else if (
        event.type === 'customer.subscription.updated' ||
        event.type === 'customer.subscription.deleted' ||
        event.type === 'invoice.payment_failed'
      ) {
        const supabase = getSupabaseAdmin();
        if (!supabase) {
          res.status(503).json({ received: false, error: 'No está configurada la escritura segura de suscripciones.' });
          return;
        }
        const subscription = event.data.object as Stripe.Subscription;
        const invoice = event.data.object as Stripe.Invoice & {
          subscription?: string | { id?: string } | null;
        };
        const invoiceSubscription =
          invoice.parent?.subscription_details?.subscription ?? invoice.subscription;
        const subscriptionId = event.type === 'invoice.payment_failed'
          ? typeof invoiceSubscription === 'string'
            ? invoiceSubscription
            : invoiceSubscription?.id ?? null
          : subscription.id;
        const latestSubscription = subscriptionId
          ? await stripe.subscriptions.retrieve(subscriptionId)
          : null;
        const status = latestSubscription?.status === 'canceled'
          ? 'canceled'
          : ['past_due', 'unpaid'].includes(latestSubscription?.status ?? '')
            ? 'past_due'
            : ['active', 'trialing'].includes(latestSubscription?.status ?? '')
              ? 'active'
              : null;
        if (subscriptionId && status) {
          const { error } = await supabase
            .from('tickets')
            .update({ subscription_status: status })
            .eq('stripe_subscription_id', subscriptionId);
          if (error) {
            res.status(503).json({ received: false, error: 'No se pudo sincronizar el estado de suscripción.' });
            return;
          }
        }
      } else if (event.type === 'charge.refunded') {
        const supabase = getSupabaseAdmin();
        if (!supabase) {
          res.status(503).json({ received: false, error: 'No está configurada la escritura segura de reembolsos.' });
          return;
        }
        const charge = event.data.object as Stripe.Charge;
        if (charge.refunded) {
          const paymentIntentId =
            typeof charge.payment_intent === 'string'
              ? charge.payment_intent
              : charge.payment_intent?.id ?? null;
          let sessionId: string | null = null;
          let ticketCode = String(charge.metadata?.ticketCode ?? '').trim().toUpperCase();
          if (paymentIntentId) {
            const sessions = await stripe.checkout.sessions.list({
              payment_intent: paymentIntentId,
              limit: 1,
            });
            const matchedSession = sessions.data[0];
            if (matchedSession) {
              sessionId = matchedSession.id;
              if (!isValidTicketCode(ticketCode)) {
                ticketCode = String(matchedSession.metadata?.ticketCode ?? '').trim().toUpperCase();
              }
            }
          }
          if (sessionId) {
            const { error } = await supabase
              .from('tickets')
              .update({ payment_status: 'refunded' })
              .eq('payment_reference', sessionId);
            if (error) {
              res.status(503).json({ received: false, error: 'No se pudo sincronizar el reembolso del ticket.' });
              return;
            }
          } else if (isValidTicketCode(ticketCode)) {
            const { error } = await supabase
              .from('tickets')
              .update({ payment_status: 'refunded' })
              .eq('ticket_code', ticketCode);
            if (error) {
              res.status(503).json({ received: false, error: 'No se pudo sincronizar el reembolso del ticket.' });
              return;
            }
          }
        }
      }
      res.json({ received: true });
    } catch {
      res.status(500).json({ received: false, error: 'No se pudo procesar el evento de Stripe.' });
    }
  });

  app.post('/api/payments/stripe/create-session', async (req, res) => {
    const rawTicketCode = req.body?.ticketCode;
    const cleanTicketCode = isValidTicketCode(rawTicketCode)
      ? rawTicketCode.trim().toUpperCase()
      : '';
    if (!cleanTicketCode) {
      res.status(400).json({ success: false, error: 'Código de ticket inválido.' });
      return;
    }

    const stripeKey = normalizeSecret(process.env.STRIPE_SECRET_KEY);
    if (!stripeKey || isSandboxPaymentsEnabled()) {
      if (!isLocalSandboxOnly()) {
        res.status(503).json({ success: false, error: 'Stripe no está configurado para cobros reales.' });
        return;
      }
      const ticket = await loadPayableTicket(cleanTicketCode);
      if (!ticket) {
        res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
        return;
      }
      if (!safeTokenEquals(extractRoomToken(req), ticket.client_session_token)) {
        res.status(403).json({ success: false, error: 'No se pudo autorizar el pago para este ticket.' });
        return;
      }
      if (ticket.payment_status !== 'pending' || ticket.status === 'resolved') {
        res.status(409).json({ success: false, error: 'Este ticket ya fue pagado o cerrado.' });
        return;
      }
      const amountUsd = getAuthoritativePrice(ticket);
      if (amountUsd === null) {
        res.status(400).json({ success: false, error: 'La configuración del servicio no es válida.' });
        return;
      }
      const suffix = randomBytes(6).toString('hex');
      res.json({
        success: true,
        mode: 'sandbox',
        verified: false,
        simulated: true,
        message: 'Sesión sandbox creada; pendiente de confirmación vía webhook firmado.',
        sessionId: `cs_sandbox_${suffix}`,
        chargeId: `ch_sandbox_${suffix}`,
        amountUsd,
      });
      return;
    }

    try {
      if (!hasConfiguredSupabaseServer()) {
        res.status(503).json({ success: false, error: 'No se pudo validar el ticket o configurar el registro de pagos.' });
        return;
      }
      const ticket = await loadPayableTicket(cleanTicketCode);
      if (!ticket) {
        res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
        return;
      }
      if (!safeTokenEquals(extractRoomToken(req), ticket.client_session_token)) {
        res.status(403).json({ success: false, error: 'No se pudo autorizar el pago para este ticket.' });
        return;
      }
      if (ticket.payment_status !== 'pending' || ticket.status === 'resolved') {
        res.status(409).json({ success: false, error: 'Este ticket ya fue pagado o cerrado.' });
        return;
      }
      const amountUsd = getAuthoritativePrice(ticket);
      if (amountUsd === null) {
        res.status(400).json({ success: false, error: 'La configuración del servicio no es válida.' });
        return;
      }
      const baseUrl = getPublicBaseUrl();
      if (!baseUrl) {
        res.status(503).json({ success: false, error: 'Falta configurar la URL pública segura de la aplicación.' });
        return;
      }
      const stripe = await createStripeClient(stripeKey);
      const encodedCode = encodeURIComponent(cleanTicketCode);
      const isMonthly = ticket.billing_mode === 'pyme_monthly';
      const amountCents = Math.round(amountUsd * 100);
      const metadata = {
        ticketCode: cleanTicketCode,
        serviceTier: ticket.service_tier,
        billingMode: ticket.billing_mode,
        amountUsd: amountUsd.toFixed(2),
      };
      const idempotencyBucket = Math.floor(Date.now() / (5 * 60 * 1000));
      const idempotencyKey = `rs365_checkout_${cleanTicketCode}_${amountCents}_${isMonthly ? 'sub' : 'pay'}_${idempotencyBucket}`;
      const session = await stripe.checkout.sessions.create(
        {
          mode: isMonthly ? 'subscription' : 'payment',
          customer_email: ticket.client_email,
          line_items: [
            {
              price_data: {
                currency: 'usd',
                product_data: {
                  name: `Remote Support 365 · Ticket ${cleanTicketCode}`,
                  description: ticket.service_tier,
                },
                unit_amount: amountCents,
                ...(isMonthly ? { recurring: { interval: 'month' as const } } : {}),
              },
              quantity: 1,
            },
          ],
          metadata,
          ...(isMonthly
            ? { subscription_data: { metadata } }
            : { payment_intent_data: { capture_method: 'manual' as const, metadata } }),
          success_url: `${baseUrl}/sesion/${encodedCode}?payment=success&gateway=stripe&session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${baseUrl}/sesion/${encodedCode}?payment=canceled&gateway=stripe`,
        },
        { idempotencyKey }
      );

      res.json({
        success: true,
        mode: 'live',
        verified: false,
        captureMethod: isMonthly ? 'automatic' : 'manual',
        sessionId: session.id,
        url: session.url,
        amountUsd,
      });
    } catch {
      res.status(500).json({
        success: false,
        error: 'No se pudo crear la sesión segura de Stripe.',
      });
    }
  });

  app.get('/api/payments/stripe/verify-session', async (req, res) => {
    const sessionId = String(req.query.session_id ?? '').trim();
    const ticketCode = String(req.query.ticket_code ?? '').trim().toUpperCase();
    if (!sessionId || !isValidTicketCode(ticketCode)) {
      res.status(400).json({
        success: false,
        verified: false,
        error: 'Falta el identificador de pago o ticket válido.',
      });
      return;
    }

    const stripeKey = normalizeSecret(process.env.STRIPE_SECRET_KEY);
    if (!stripeKey || isSandboxPaymentsEnabled()) {
      if (!isLocalSandboxOnly() || !sessionId.startsWith('cs_sandbox_')) {
        res.status(503).json({ success: false, verified: false, error: 'Stripe no está configurado para producción.' });
        return;
      }
      const ticket = await loadPayableTicket(ticketCode);
      if (!ticket) {
        res.status(404).json({ success: false, verified: false, error: 'Ticket no encontrado.' });
        return;
      }
      if (!safeTokenEquals(extractRoomToken(req), ticket.client_session_token)) {
        res.status(403).json({ success: false, verified: false, error: 'No se pudo autorizar la verificación de pago para este ticket.' });
        return;
      }
      const isPaidInDb = ticket.payment_status === 'paid';
      res.json({
        success: true,
        verified: isPaidInDb,
        webhookConfirmed: isPaidInDb,
        payment_status: ticket.payment_status,
        simulated: true,
        ticketCode,
      });
      return;
    }

    try {
      if (!hasConfiguredSupabaseServer()) {
        res.status(503).json({ success: false, verified: false, error: 'No está configurado el registro seguro de pagos.' });
        return;
      }
      const ticket = await loadPayableTicket(ticketCode);
      if (!ticket) {
        res.status(404).json({ success: false, verified: false, error: 'Ticket no encontrado.' });
        return;
      }
      if (!safeTokenEquals(extractRoomToken(req), ticket.client_session_token)) {
        res.status(403).json({ success: false, verified: false, error: 'No se pudo autorizar la verificación de pago para este ticket.' });
        return;
      }
      const stripe = await createStripeClient(stripeKey);
      const session = await stripe.checkout.sessions.retrieve(sessionId, {
        expand: ['payment_intent'],
      });
      const metadata = session.metadata ?? {};
      const expectedAmount = getAuthoritativePrice(ticket);
      const subscriptionId = typeof session.subscription === 'string'
        ? session.subscription
        : session.subscription?.id ?? null;
      const expandedIntent =
        typeof session.payment_intent === 'object' && session.payment_intent !== null
          ? session.payment_intent
          : null;
      const paymentIntentId =
        typeof session.payment_intent === 'string'
          ? session.payment_intent
          : expandedIntent?.id ?? null;
      const paymentIntentStatus = expandedIntent?.status ?? null;
      const isManualAuthorized = Boolean(
        ticket.billing_mode === 'one_time' &&
        paymentIntentId &&
        (paymentIntentStatus === 'requires_capture' ||
          (session.status === 'complete' && session.payment_status === 'unpaid' && paymentIntentStatus !== 'canceled'))
      );
      const amountMatches = expectedAmount !== null &&
        session.currency === 'usd' &&
        session.amount_total === Math.round(expectedAmount * 100) &&
        session.mode === (ticket.billing_mode === 'pyme_monthly' ? 'subscription' : 'payment') &&
        Number(metadata.amountUsd) === expectedAmount &&
        metadata.serviceTier === ticket.service_tier &&
        metadata.billingMode === ticket.billing_mode &&
        (ticket.billing_mode !== 'pyme_monthly' || Boolean(subscriptionId));
      const stripeVerified = Boolean(
        metadata.ticketCode === ticketCode &&
        amountMatches &&
        session.status === 'complete' &&
        (session.payment_status === 'paid' || isManualAuthorized)
      );
      if (!stripeVerified) {
        res.status(402).json({ success: false, verified: false, error: 'El pago no coincide con el ticket o el importe esperado.' });
        return;
      }

      if (isManualAuthorized && paymentIntentId) {
        await markTicketAuthorized(ticket, paymentIntentId, 'stripe', session.id);
        res.json({
          success: true,
          verified: true,
          authorized: true,
          webhookConfirmed: true,
          stripeCheckoutPaid: false,
          paymentStatus: 'authorized',
          payment_status: 'authorized',
          paymentAuthorizationId: paymentIntentId,
          sessionId: session.id,
          ticketCode,
          amountUsd: expectedAmount,
        });
        return;
      }

      // Estado "paid" cambia exclusivamente mediante webhook firmado.
      const isPaidInDb = ticket.payment_status === 'paid';
      res.json({
        success: true,
        verified: isPaidInDb,
        webhookConfirmed: isPaidInDb,
        stripeCheckoutPaid: true,
        paymentStatus: ticket.payment_status,
        payment_status: ticket.payment_status,
        paymentAuthorizationId: paymentIntentId,
        sessionId: session.id,
        ticketCode,
        amountUsd: expectedAmount,
      });
    } catch {
      res.status(500).json({
        success: false,
        verified: false,
        error: 'No se pudo consultar el estado del pago en Stripe.',
      });
    }
  });

  app.post('/api/payments/paypal/create-order', async (req, res) => {
    const rawTicketCode = req.body?.ticketCode;
    const cleanTicketCode = isValidTicketCode(rawTicketCode)
      ? rawTicketCode.trim().toUpperCase()
      : '';
    if (!cleanTicketCode) {
      res.status(400).json({ success: false, error: 'Código de ticket inválido.' });
      return;
    }

    const paypalClientId = normalizeSecret(process.env.PAYPAL_CLIENT_ID);
    const paypalClientSecret = normalizeSecret(process.env.PAYPAL_CLIENT_SECRET);
    if (!paypalClientId || !paypalClientSecret || isSandboxPaymentsEnabled()) {
      if (!isLocalSandboxOnly()) {
        res.status(503).json({ success: false, error: 'PayPal no está configurado para cobros reales.' });
        return;
      }
      const ticket = await loadPayableTicket(cleanTicketCode);
      if (!ticket) {
        res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
        return;
      }
      if (!safeTokenEquals(extractRoomToken(req), ticket.client_session_token)) {
        res.status(403).json({ success: false, error: 'No se pudo autorizar el pago para este ticket.' });
        return;
      }
      if (ticket.payment_status !== 'pending' || ticket.status === 'resolved') {
        res.status(409).json({ success: false, error: 'Este ticket ya fue pagado o cerrado.' });
        return;
      }
      if (ticket.billing_mode === 'pyme_monthly') {
        res.status(400).json({ success: false, error: 'Este plan o importe no está disponible en PayPal.' });
        return;
      }
      const amountUsd = getAuthoritativePrice(ticket);
      if (amountUsd === null) {
        res.status(400).json({ success: false, error: 'Este plan o importe no está disponible en PayPal.' });
        return;
      }
      res.json({
        success: true,
        mode: 'sandbox',
        verified: false,
        orderId: `PAYPAL_SANDBOX_${cleanTicketCode}_${randomBytes(4).toString('hex').toUpperCase()}`,
        amountUsd,
      });
      return;
    }

    try {
      if (!hasConfiguredSupabaseServer()) {
        res.status(503).json({ success: false, error: 'No se pudo validar el ticket o configurar el registro de pagos.' });
        return;
      }
      const ticket = await loadPayableTicket(cleanTicketCode);
      if (!ticket) {
        res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
        return;
      }
      if (!safeTokenEquals(extractRoomToken(req), ticket.client_session_token)) {
        res.status(403).json({ success: false, error: 'No se pudo autorizar el pago para este ticket.' });
        return;
      }
      if (ticket.payment_status !== 'pending' || ticket.status === 'resolved') {
        res.status(409).json({ success: false, error: 'Este ticket ya fue pagado o cerrado.' });
        return;
      }
      if (ticket.billing_mode === 'pyme_monthly') {
        res.status(400).json({ success: false, error: 'Los planes mensuales requieren Stripe; PayPal recurrente aún no está habilitado.' });
        return;
      }
      const amountUsd = getAuthoritativePrice(ticket);
      if (amountUsd === null) {
        res.status(400).json({ success: false, error: 'La configuración del servicio no es válida.' });
        return;
      }
      const baseUrl = getPublicBaseUrl();
      if (!baseUrl) {
        res.status(503).json({ success: false, error: 'Falta configurar la URL pública segura de la aplicación.' });
        return;
      }
      const accessToken = await fetchPayPalAccessToken(
        paypalClientId,
        paypalClientSecret
      );
      const encodedCode = encodeURIComponent(cleanTicketCode);
      const orderRes = await fetch(`${getPayPalBaseUrl()}/v2/checkout/orders`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          intent: 'AUTHORIZE',
          purchase_units: [
            {
              reference_id: cleanTicketCode,
              custom_id: `${cleanTicketCode}|${ticket.service_tier}`,
              description: `Remote Support 365 · ${ticket.service_tier}`,
              amount: {
                currency_code: 'USD',
                value: amountUsd.toFixed(2),
              },
            },
          ],
          application_context: {
            brand_name: 'Remote Support 365',
            landing_page: 'LOGIN',
            user_action: 'PAY_NOW',
            return_url: `${baseUrl}/sesion/${encodedCode}?payment=success&gateway=paypal`,
            cancel_url: `${baseUrl}/sesion/${encodedCode}?payment=canceled&gateway=paypal`,
          },
        }),
      });

      const orderData = (await orderRes.json()) as {
        id?: string;
        links?: Array<{ rel?: string; href?: string }>;
        message?: string;
      };
      if (!orderRes.ok || !orderData.id) {
        res.status(502).json({
          success: false,
          error: orderData.message ?? 'PayPal rechazó la creación de la orden.',
        });
        return;
      }

      const approvalUrl =
        orderData.links?.find((link) => link.rel === 'approve')?.href ?? null;
      res.json({
        success: true,
        mode: 'live',
        verified: false,
        orderId: orderData.id,
        approvalUrl,
        amountUsd,
      });
    } catch {
      res.status(500).json({
        success: false,
        error: 'No se pudo crear la orden segura de PayPal.',
      });
    }
  });

  app.post('/api/payments/paypal/capture-order', async (req, res) => {
    const orderId = String(req.body?.orderId ?? '').trim();
    const rawTicketCode = req.body?.ticketCode;
    const ticketCode = isValidTicketCode(rawTicketCode)
      ? rawTicketCode.trim().toUpperCase()
      : '';
    if (!orderId || !ticketCode) {
      res.status(400).json({
        success: false,
        verified: false,
        error: 'Falta una orden o un código de ticket válido.',
      });
      return;
    }

    const paypalClientId = normalizeSecret(process.env.PAYPAL_CLIENT_ID);
    const paypalClientSecret = normalizeSecret(process.env.PAYPAL_CLIENT_SECRET);

    if (!paypalClientId || !paypalClientSecret || isSandboxPaymentsEnabled()) {
      if (!isLocalSandboxOnly() || !orderId.startsWith(`PAYPAL_SANDBOX_${ticketCode}_`)) {
        res.status(400).json({
          success: false,
          verified: false,
          error: 'Credenciales de PayPal no configuradas en el servidor.',
        });
        return;
      }
      const ticket = await loadPayableTicket(ticketCode);
      if (!ticket) {
        res.status(404).json({ success: false, verified: false, error: 'Ticket no encontrado.' });
        return;
      }
      if (!safeTokenEquals(extractRoomToken(req), ticket.client_session_token)) {
        res.status(403).json({ success: false, verified: false, error: 'No se pudo autorizar la captura de pago para este ticket.' });
        return;
      }
      const isPaidInDb = ticket.payment_status === 'paid';
      res.json({
        success: true,
        mode: 'sandbox',
        captured: true,
        verified: isPaidInDb,
        webhookConfirmed: isPaidInDb,
        payment_status: ticket.payment_status,
        simulated: true,
        status: 'COMPLETED',
        captureId: `cap_sandbox_${randomBytes(4).toString('hex')}`,
        orderId,
      });
      return;
    }

    try {
      if (!hasConfiguredSupabaseServer()) {
        res.status(503).json({ success: false, verified: false, error: 'No está configurado el registro seguro de pagos.' });
        return;
      }
      const ticket = await loadPayableTicket(ticketCode);
      if (!ticket || ticket.billing_mode !== 'one_time') {
        res.status(404).json({ success: false, verified: false, error: 'Ticket no encontrado o plan incompatible.' });
        return;
      }
      if (!safeTokenEquals(extractRoomToken(req), ticket.client_session_token)) {
        res.status(403).json({ success: false, verified: false, error: 'No se pudo autorizar la captura de pago para este ticket.' });
        return;
      }
      const accessToken = await fetchPayPalAccessToken(
        paypalClientId,
        paypalClientSecret
      );
      const orderUrl = `${getPayPalBaseUrl()}/v2/checkout/orders/${encodeURIComponent(orderId)}`;
      const orderRes = await fetch(orderUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const orderData = (await orderRes.json()) as {
        id?: string;
        intent?: string;
        status?: string;
        message?: string;
        purchase_units?: Array<{
          reference_id?: string;
          custom_id?: string;
          amount?: { currency_code?: string; value?: string };
          payments?: {
            authorizations?: Array<{ id?: string; status?: string; amount?: { currency_code?: string; value?: string } }>;
            captures?: Array<{ id?: string; status?: string; amount?: { currency_code?: string; value?: string } }>;
          };
        }>;
      };
      const unit = orderData.purchase_units?.[0];
      const custom = String(unit?.custom_id ?? '').split('|');
      let expectedAmount: number | null = null;
      if (custom.length >= 2 && custom[0] === ticketCode && ticket.service_tier === custom[1]) {
        expectedAmount = getAuthoritativePrice(ticket);
      }
      const amountMatches = expectedAmount !== null && unit?.amount?.currency_code === 'USD' &&
        Math.round(Number(unit.amount.value) * 100) === Math.round(expectedAmount * 100);
      if (!orderRes.ok || orderData.id !== orderId || unit?.reference_id !== ticketCode || !amountMatches) {
        res.status(402).json({ success: false, verified: false, error: 'La orden no coincide con el ticket, plan o importe esperado.' });
        return;
      }

      if (orderData.intent === 'AUTHORIZE' || !orderData.purchase_units?.[0]?.payments?.captures?.length) {
        let authData = orderData;
        if (orderData.status !== 'COMPLETED') {
          if (orderData.status !== 'APPROVED') {
            res.status(402).json({ success: false, verified: false, error: 'La orden de PayPal todavía no está aprobada.' });
            return;
          }
          const authRes = await fetch(`${orderUrl}/authorize`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
          });
          authData = (await authRes.json()) as typeof orderData;
          if (!authRes.ok || authData.status !== 'COMPLETED') {
            res.status(402).json({ success: false, verified: false, error: 'PayPal no completó la pre-autorización.' });
            return;
          }
        }
        const authorization = authData.purchase_units?.[0]?.payments?.authorizations?.[0];
        if (!authorization?.id) {
          res.status(402).json({ success: false, verified: false, error: 'PayPal no devolvió el identificador de autorización.' });
          return;
        }
        await markTicketAuthorized(ticket, authorization.id, 'paypal', authData.id ?? orderId);
        res.json({
          success: true,
          mode: 'live',
          authorized: true,
          verified: true,
          paymentStatus: 'authorized',
          payment_status: 'authorized',
          authorizationId: authorization.id,
          orderId: authData.id ?? orderId,
          ticketCode,
          amountUsd: expectedAmount,
        });
        return;
      }

      const capture = orderData.purchase_units?.[0]?.payments?.captures?.[0];
      if (
        !capture ||
        capture.status !== 'COMPLETED' ||
        capture.amount?.currency_code !== 'USD' ||
        expectedAmount === null ||
        Math.round(Number(capture.amount.value) * 100) !== Math.round(expectedAmount * 100)
      ) {
        res.status(402).json({ success: false, verified: false, error: 'La captura no coincide con el importe esperado.' });
        return;
      }

      // Estado "paid" cambia exclusivamente mediante webhook firmado de PayPal.
      const freshTicket = await loadPayableTicket(ticketCode);
      const isPaidInDb = (freshTicket ?? ticket).payment_status === 'paid';
      res.json({
        success: true,
        mode: 'live',
        captured: true,
        verified: isPaidInDb,
        webhookConfirmed: isPaidInDb,
        paymentStatus: (freshTicket ?? ticket).payment_status,
        payment_status: (freshTicket ?? ticket).payment_status,
        status: 'COMPLETED',
        captureId: capture.id ?? null,
        orderId: orderData.id ?? orderId,
        ticketCode,
        amountUsd: expectedAmount,
      });
    } catch {
      res.status(500).json({
        success: false,
        verified: false,
        error: 'No se pudo verificar o autorizar la orden de PayPal.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // ADR-06: Captura real de retención pre-autorizada (Cliente 1–5★ o Auto-captura 48 h Admin)
  // --------------------------------------------------------------------------
  app.post('/api/payments/capture', async (req, res) => {
    const rawTicketCode = req.body?.ticketCode;
    const ticketCode = isValidTicketCode(rawTicketCode)
      ? rawTicketCode.trim().toUpperCase()
      : '';
    if (!ticketCode) {
      res.status(400).json({ success: false, error: 'Código de ticket inválido.' });
      return;
    }

    const rawRating = req.body?.rating;
    const parsedRating =
      rawRating !== undefined && rawRating !== null && rawRating !== ''
        ? Math.round(Number(rawRating))
        : null;
    if (
      parsedRating !== null &&
      (!Number.isInteger(parsedRating) || parsedRating < 1 || parsedRating > 5)
    ) {
      res.status(400).json({
        success: false,
        error: 'La calificación debe ser un número entero entre 1 y 5 estrellas.',
      });
      return;
    }

    const clientFeedback =
      typeof req.body?.feedback === 'string'
        ? req.body.feedback.trim().slice(0, 300) || null
        : null;

    const ticket = await loadPayableTicket(ticketCode);
    const providedRoomToken =
      (typeof req.body?.sessionToken === 'string' && req.body.sessionToken.trim()) ||
      extractRoomToken(req);

    let authorizedActor: 'client' | 'admin' | null = null;
    if (ticket && providedRoomToken && safeTokenEquals(providedRoomToken, ticket.client_session_token)) {
      authorizedActor = 'client';
    } else {
      const opAuth = await resolveOperatorFromRequest(req, deps);
      if (opAuth.ok && (opAuth.operator.role === 'owner' || opAuth.operator.role === 'admin')) {
        if (!ticket) {
          res.status(404).json({
            success: false,
            error: 'Ticket no encontrado en el servidor.',
          });
          return;
        }
        authorizedActor = 'admin';
      }
    }

    if (!ticket || !authorizedActor) {
      res.status(403).json({
        success: false,
        error: 'No autorizado: el ticket no existe o el token de sesión es inválido.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const rawGateway = String(
      ticket.payment_gateway ?? req.body?.gateway ?? 'stripe'
    ).toLowerCase();
    const gateway: 'stripe' | 'google_pay' | 'paypal' | 'sandbox' =
      rawGateway === 'paypal'
        ? 'paypal'
        : rawGateway === 'google_pay'
        ? 'google_pay'
        : rawGateway === 'sandbox'
        ? 'sandbox'
        : 'stripe';
    const authorizationId =
      String(ticket.payment_authorization_id ?? '').trim() || null;

    // Authoritative price strictly server-side (never trust req.body.amountUsd)
    const serverPriceUsd = getAuthoritativePrice(ticket);
    const eligibility = evaluateCaptureEligibility({
      ticket,
      actor: authorizedActor,
      parsedRating,
      authoritativeAmountUsd: serverPriceUsd,
      nowMs: Date.now(),
    });
    if (!eligibility.eligible) {
      res.status(eligibility.statusCode).json({
        success: false,
        error: eligibility.error,
      });
      return;
    }
    const amountUsd = eligibility.amountUsd;

    // Compute technician monthly resolved count strictly server-side (never trust req.body.monthlyResolvedCount)
    let monthlyResolvedCount = 0;
    const assignedTechId = ticket.assigned_technician_id ?? ticket.assigned_to ?? null;
    if (assignedTechId) {
      const monthStart = new Date();
      monthStart.setUTCDate(1);
      monthStart.setUTCHours(0, 0, 0, 0);
      const monthStartIso = monthStart.toISOString();
      const supabaseForCount = getSupabaseAdmin();
      if (supabaseForCount) {
        const { count } = await supabaseForCount
          .from('tickets')
          .select('id', { count: 'exact', head: true })
          .eq('assigned_to', assignedTechId)
          .eq('status', 'resolved')
          .gte('resolved_at', monthStartIso);
        monthlyResolvedCount = Math.max(0, Number(count ?? 0));
      } else if (!isProduction) {
        let sandboxCount = 0;
        for (const t of sandboxTickets.values()) {
          if (
            (t.assigned_technician_id === assignedTechId || t.assigned_to === assignedTechId) &&
            t.status === 'resolved' &&
            t.id !== ticket.id
          ) {
            sandboxCount += 1;
          }
        }
        monthlyResolvedCount = sandboxCount;
      }
    }
    const breakdown = calculateServerNetPayout(amountUsd, monthlyResolvedCount, gateway);

    if (eligibility.alreadyCaptured) {
      res.json({
        success: true,
        alreadyCaptured: true,
        mode: isSandboxPaymentsEnabled() ? 'sandbox' : 'live',
        actor: authorizedActor,
        ticketCode,
        paymentStatus: 'paid',
        status: ticket.status,
        capturedAt: ticket.paid_at ?? nowIso,
        clientRating: ticket.client_rating ?? parsedRating,
        clientFeedback: ticket.client_feedback ?? clientFeedback,
        breakdown,
      });
      return;
    }

    let captureMode: 'live' | 'sandbox' = 'sandbox';
    const stripeKey = normalizeSecret(process.env.STRIPE_SECRET_KEY);
    const paypalClientId = normalizeSecret(process.env.PAYPAL_CLIENT_ID);
    const paypalClientSecret = normalizeSecret(process.env.PAYPAL_CLIENT_SECRET);

    try {
      if (!isSandboxPaymentsEnabled() && !authorizationId) {
        res.status(409).json({
          success: false,
          error: 'El ticket no cuenta con un identificador de pre-autorización vigente en la pasarela.',
        });
        return;
      }

      if (
        (gateway === 'stripe' || gateway === 'google_pay') &&
        stripeKey &&
        !isSandboxPaymentsEnabled() &&
        authorizationId &&
        authorizationId.startsWith('pi_')
      ) {
        const stripe = await createStripeClient(stripeKey);
        const currentIntent = await stripe.paymentIntents.retrieve(authorizationId, {
          expand: ['latest_charge'],
        });
        const latestCharge =
          typeof currentIntent.latest_charge === 'object' && currentIntent.latest_charge !== null
            ? (currentIntent.latest_charge as Stripe.Charge & { capture_before?: number })
            : null;
        if (
          typeof latestCharge?.capture_before === 'number' &&
          latestCharge.capture_before * 1000 < Date.now()
        ) {
          res.status(409).json({
            success: false,
            error: 'La ventana de captura manual en Stripe expiró.',
          });
          return;
        }
        const intent = await stripe.paymentIntents.capture(authorizationId);
        if (intent.status !== 'succeeded') {
          res.status(402).json({
            success: false,
            error: 'Stripe no confirmó la captura del pago pre-autorizado.',
          });
          return;
        }
        captureMode = 'live';
      } else if (
        gateway === 'paypal' &&
        paypalClientId &&
        paypalClientSecret &&
        !isSandboxPaymentsEnabled() &&
        authorizationId &&
        !authorizationId.startsWith('PAYPAL_SANDBOX_') &&
        !authorizationId.startsWith('auth_demo_')
      ) {
        const accessToken = await fetchPayPalAccessToken(paypalClientId, paypalClientSecret);
        const authCheckRes = await fetch(
          `${getPayPalBaseUrl()}/v2/payments/authorizations/${encodeURIComponent(authorizationId)}`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (authCheckRes.ok) {
          const authCheck = (await authCheckRes.json().catch(() => null)) as {
            status?: string;
            expiration_time?: string;
          } | null;
          const expMs = authCheck?.expiration_time ? Date.parse(authCheck.expiration_time) : Number.NaN;
          if (
            authCheck?.status === 'EXPIRED' ||
            authCheck?.status === 'VOIDED' ||
            (Number.isFinite(expMs) && expMs < Date.now())
          ) {
            res.status(409).json({
              success: false,
              error: 'La autorización de PayPal expiró o fue anulada.',
            });
            return;
          }
        }
        const capRes = await fetch(
          `${getPayPalBaseUrl()}/v2/payments/authorizations/${encodeURIComponent(authorizationId)}/capture`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              final_capture: true,
              amount: { currency_code: 'USD', value: amountUsd.toFixed(2) },
            }),
          }
        );
        const capData = (await capRes.json().catch(() => null)) as { status?: string } | null;
        if (!capRes.ok || capData?.status !== 'COMPLETED') {
          res.status(402).json({
            success: false,
            error: 'PayPal no completó la captura de la autorización.',
          });
          return;
        }
        captureMode = 'live';
      }

      const supabase = getSupabaseAdmin();
      if (ticket && supabase) {
        const updatePayload: Record<string, unknown> = {
          status: 'resolved',
          payment_status: 'paid',
          payment_gateway: gateway,
          paid_at: nowIso,
          resolved_at: nowIso,
          auto_capture_at: null,
          client_confirmed_at: nowIso,
          resolution_outcome: 'resolved',
        };
        if (parsedRating !== null) updatePayload.client_rating = parsedRating;
        if (clientFeedback !== null) updatePayload.client_feedback = clientFeedback;

        const { error: updateErr } = await supabase
          .from('tickets')
          .update(updatePayload)
          .eq('id', ticket.id);
        if (updateErr) {
          await supabase
            .from('tickets')
            .update({
              status: 'resolved',
              payment_status: 'paid',
              paid_at: nowIso,
              resolved_at: nowIso,
            })
            .eq('id', ticket.id);
        }

        const techId = ticket.assigned_technician_id ?? ticket.assigned_to;
        if (techId) {
          await supabase.from('technician_payouts').insert({
            organization_id: ticket.organization_id,
            ticket_id: ticket.id,
            technician_id: techId,
            payment_gateway: gateway,
            gross_amount_usd: breakdown.grossUsd,
            gateway_fee_usd: breakdown.gatewayFeeUsd,
            net_amount_usd: breakdown.netAmountUsd,
            commission_percent: breakdown.commissionPercent,
            payout_amount_usd: breakdown.technicianNetUsd,
            platform_net_usd: breakdown.platformNetUsd,
            status: 'pending',
          });
        }
      } else if (ticket && !isProduction) {
        const stored = sandboxTickets.get(ticket.ticket_code.toUpperCase());
        if (stored) {
          stored.status = 'resolved';
          stored.payment_status = 'paid';
          stored.payment_gateway = gateway;
          stored.paid_at = nowIso;
          stored.auto_capture_at = null;
          stored.client_confirmed_at = nowIso;
          stored.client_rating = parsedRating;
          stored.client_feedback = clientFeedback;
          stored.resolution_outcome = 'resolved';
        }
      }

      res.json({
        success: true,
        mode: captureMode,
        actor: authorizedActor,
        ticketCode,
        paymentStatus: 'paid',
        status: 'resolved',
        capturedAt: nowIso,
        clientRating: parsedRating,
        clientFeedback,
        breakdown,
      });
    } catch {
      res.status(500).json({
        success: false,
        error: 'No se pudo completar la captura del pago en la pasarela.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // ADR-06: Anulación (Void) sin comisión de pasarela si no se resolvió
  // --------------------------------------------------------------------------
  app.post(
    '/api/payments/void',
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    async (req, res) => {
      const rawTicketCode = req.body?.ticketCode;
      const ticketCode = isValidTicketCode(rawTicketCode)
        ? rawTicketCode.trim().toUpperCase()
        : '';
      if (!ticketCode) {
        res.status(400).json({ success: false, error: 'Código de ticket inválido.' });
        return;
      }

      const validOutcomes = ['software_unresolved', 'hardware_fault', 'client_absent'] as const;
      const rawOutcome = String(req.body?.resolutionOutcome ?? 'software_unresolved').trim();
      if (!validOutcomes.includes(rawOutcome as (typeof validOutcomes)[number])) {
        res.status(400).json({
          success: false,
          error: 'Motivo de anulación inválido (software_unresolved, hardware_fault o client_absent).',
        });
        return;
      }
      const resolutionOutcome = rawOutcome as (typeof validOutcomes)[number];

      const ticket = await loadPayableTicket(ticketCode);
      const nowIso = new Date().toISOString();
      if (ticket?.payment_status === 'paid') {
        res.status(409).json({
          success: false,
          error: 'El pago ya fue capturado; usa el flujo de reembolso controlado en lugar de void.',
        });
        return;
      }
      if (ticket?.payment_status === 'voided') {
        res.json({
          success: true,
          alreadyVoided: true,
          mode: isSandboxPaymentsEnabled() ? 'sandbox' : 'live',
          ticketCode,
          paymentStatus: 'voided',
          status: ticket.status,
          resolutionOutcome: ticket.resolution_outcome ?? resolutionOutcome,
          gatewayFeeUsd: 0,
          voidedAt: nowIso,
        });
        return;
      }

      const rawGateway = String(
        ticket?.payment_gateway ?? req.body?.gateway ?? 'stripe'
      ).toLowerCase();
      const authorizationId =
        String(ticket?.payment_authorization_id ?? req.body?.authorizationId ?? '').trim() ||
        null;

      let voidMode: 'live' | 'sandbox' = 'sandbox';
      const stripeKey = normalizeSecret(process.env.STRIPE_SECRET_KEY);
      const paypalClientId = normalizeSecret(process.env.PAYPAL_CLIENT_ID);
      const paypalClientSecret = normalizeSecret(process.env.PAYPAL_CLIENT_SECRET);

      try {
        if (
          (rawGateway === 'stripe' || rawGateway === 'google_pay') &&
          stripeKey &&
          !isSandboxPaymentsEnabled() &&
          authorizationId &&
          authorizationId.startsWith('pi_')
        ) {
          const stripe = await createStripeClient(stripeKey);
          await stripe.paymentIntents.cancel(authorizationId);
          voidMode = 'live';
        } else if (
          rawGateway === 'paypal' &&
          paypalClientId &&
          paypalClientSecret &&
          !isSandboxPaymentsEnabled() &&
          authorizationId &&
          !authorizationId.startsWith('PAYPAL_SANDBOX_') &&
          !authorizationId.startsWith('auth_demo_')
        ) {
          const accessToken = await fetchPayPalAccessToken(paypalClientId, paypalClientSecret);
          const voidRes = await fetch(
            `${getPayPalBaseUrl()}/v2/payments/authorizations/${encodeURIComponent(authorizationId)}/void`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
              },
            }
          );
          if (!voidRes.ok && voidRes.status !== 204) {
            res.status(402).json({
              success: false,
              error: 'PayPal no confirmó la anulación de la autorización.',
            });
            return;
          }
          voidMode = 'live';
        }

        const supabase = getSupabaseAdmin();
        if (ticket && supabase) {
          const { error: voidErr } = await supabase
            .from('tickets')
            .update({
              payment_status: 'voided',
              status: 'refunded',
              resolution_outcome: resolutionOutcome,
              auto_capture_at: null,
              resolved_at: nowIso,
            })
            .eq('id', ticket.id);
          if (voidErr) {
            await supabase
              .from('tickets')
              .update({
                payment_status: 'refunded',
                status: 'resolved',
                resolved_at: nowIso,
              })
              .eq('id', ticket.id);
          }

          await supabase
            .from('technician_payouts')
            .update({ status: 'cancelled' })
            .eq('ticket_id', ticket.id);
        } else if (ticket && !isProduction) {
          const stored = sandboxTickets.get(ticket.ticket_code.toUpperCase());
          if (stored) {
            stored.payment_status = 'voided';
            stored.status = 'refunded';
            stored.resolution_outcome = resolutionOutcome;
            stored.auto_capture_at = null;
          }
        }

        res.json({
          success: true,
          mode: voidMode,
          ticketCode,
          paymentStatus: 'voided',
          status: 'refunded',
          resolutionOutcome,
          gatewayFeeUsd: 0,
          voidedAt: nowIso,
        });
      } catch {
        res.status(500).json({
          success: false,
          error: 'No se pudo anular la retención en la pasarela.',
        });
      }
    }
  );

  function signSandboxPayPalWebhook(params: {
    transmissionId: string;
    transmissionTime: string;
    webhookId: string;
    rawBody: Buffer;
  }): string {
    const bodyHash = createHash('sha256').update(params.rawBody).digest('hex');
    const signedPayload = `${params.transmissionId}|${params.transmissionTime}|${params.webhookId}|${bodyHash}`;
    return createHmac('sha256', SANDBOX_PAYPAL_WEBHOOK_SECRET)
      .update(signedPayload, 'utf8')
      .digest('hex');
  }

  app.post('/api/payments/paypal/webhook', async (req, res) => {
    const transmissionId = String(req.headers['paypal-transmission-id'] ?? '').trim();
    const transmissionTime = String(req.headers['paypal-transmission-time'] ?? '').trim();
    const transmissionSig = String(req.headers['paypal-transmission-sig'] ?? '').trim();
    const certUrl = String(req.headers['paypal-cert-url'] ?? '').trim();
    const authAlgo = String(req.headers['paypal-auth-algo'] ?? '').trim();

    if (
      !Buffer.isBuffer(req.body) ||
      !transmissionId ||
      !transmissionTime ||
      !transmissionSig ||
      !certUrl ||
      !authAlgo
    ) {
      res.status(400).json({ received: false, error: 'Cabeceras o cuerpo de webhook de PayPal incompletos.' });
      return;
    }

    const paypalClientId = normalizeSecret(process.env.PAYPAL_CLIENT_ID);
    const paypalClientSecret = normalizeSecret(process.env.PAYPAL_CLIENT_SECRET);
    const paypalWebhookId = normalizeSecret(process.env.PAYPAL_WEBHOOK_ID);

    let eventJson: Record<string, unknown>;
    try {
      eventJson = JSON.parse(req.body.toString('utf8')) as Record<string, unknown>;
    } catch {
      res.status(400).json({ received: false, error: 'Cuerpo JSON de PayPal inválido.' });
      return;
    }

    const useSandboxVerifier =
      !isProduction &&
      isLocalSandboxOnly() &&
      (!paypalClientId || !paypalClientSecret || !paypalWebhookId);

    if (useSandboxVerifier) {
      if (authAlgo !== 'SHA256-SANDBOX-HMAC') {
        res.status(403).json({ received: false, error: 'Algoritmo de firma PayPal sandbox inválido.' });
        return;
      }
      const expectedSig = signSandboxPayPalWebhook({
        transmissionId,
        transmissionTime,
        webhookId: 'SANDBOX_PAYPAL_WEBHOOK',
        rawBody: req.body,
      });
      if (!safeTokenEquals(transmissionSig, expectedSig)) {
        res.status(403).json({ received: false, error: 'Firma de webhook de PayPal inválida.' });
        return;
      }
    } else {
      if (!paypalClientId || !paypalClientSecret || !paypalWebhookId) {
        res.status(503).json({ received: false, error: 'El webhook de PayPal no está configurado en el servidor.' });
        return;
      }
      try {
        const accessToken = await fetchPayPalAccessToken(paypalClientId, paypalClientSecret);
        const verifyRes = await fetch(
          `${getPayPalBaseUrl()}/v1/notifications/verify-webhook-signature`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              auth_algo: authAlgo,
              cert_url: certUrl,
              transmission_id: transmissionId,
              transmission_sig: transmissionSig,
              transmission_time: transmissionTime,
              webhook_id: paypalWebhookId,
              webhook_event: eventJson,
            }),
          }
        );
        const verifyData = (await verifyRes.json().catch(() => null)) as {
          verification_status?: string;
        } | null;
        if (!verifyRes.ok || verifyData?.verification_status !== 'SUCCESS') {
          res.status(403).json({ received: false, error: 'PayPal rechazó la firma del webhook.' });
          return;
        }
      } catch {
        res.status(502).json({ received: false, error: 'No se pudo verificar la firma del webhook en PayPal.' });
        return;
      }
    }

    try {
      const eventType = String(eventJson.event_type ?? '');
      if (eventType === 'PAYMENT.CAPTURE.COMPLETED') {
        if (isProduction && !hasConfiguredSupabaseServer()) {
          res.status(503).json({ received: false, error: 'No está configurada la persistencia segura de pagos.' });
          return;
        }
        const resource = (eventJson.resource ?? {}) as {
          id?: string;
          status?: string;
          custom_id?: string;
          amount?: { currency_code?: string; value?: string };
          supplementary_data?: { related_ids?: { order_id?: string } };
        };
        if (resource.status !== 'COMPLETED') {
          res.json({ received: true, pending: true });
          return;
        }
        const customParts = String(resource.custom_id ?? '').split('|');
        const ticketCode = customParts[0]?.trim().toUpperCase() ?? '';
        const customTier = customParts[1]?.trim() ?? '';
        if (!isValidTicketCode(ticketCode)) {
          res.status(400).json({ received: false, error: 'El webhook no contiene un ticketCode válido.' });
          return;
        }
        const ticket = await loadPayableTicket(ticketCode);
        if (!ticket || ticket.billing_mode !== 'one_time' || (customTier && customTier !== ticket.service_tier)) {
          res.status(400).json({ received: false, error: 'Ticket inválido o incompatible en webhook PayPal.' });
          return;
        }
        const expectedAmount = getAuthoritativePrice(ticket);
        const currency = resource.amount?.currency_code;
        const paidCents = Math.round(Number(resource.amount?.value ?? 0) * 100);
        if (
          expectedAmount === null ||
          currency !== 'USD' ||
          paidCents !== Math.round(expectedAmount * 100)
        ) {
          res.status(400).json({ received: false, error: 'El importe de PayPal no coincide con el ticket esperado.' });
          return;
        }
        const paymentRef =
          resource.supplementary_data?.related_ids?.order_id?.trim() ||
          resource.id?.trim() ||
          `paypal_cap_${randomBytes(6).toString('hex')}`;
        const updated = await markTicketPaid(ticket, paymentRef, null, {
          provider: useSandboxVerifier ? 'sandbox' : 'paypal',
          amountUsd: expectedAmount,
        });
        if (!updated) {
          res.status(409).json({ received: false, error: 'No se pudo registrar el pago verificado de PayPal.' });
          return;
        }
      }
      res.json({ received: true });
    } catch {
      res.status(500).json({ received: false, error: 'Error interno procesando el webhook de PayPal.' });
    }
  });

  app.post('/api/payments/sandbox/dispatch-webhook', async (req, res) => {
    if (isProduction || !isLocalSandboxOnly()) {
      res.status(403).json({ success: false, error: 'El simulador de webhooks solo está habilitado en sandbox local.' });
      return;
    }
    const rawTicketCode = req.body?.ticketCode;
    const ticketCode = isValidTicketCode(rawTicketCode) ? rawTicketCode.trim().toUpperCase() : '';
    const gateway = req.body?.gateway === 'paypal' ? 'paypal' : 'stripe';
    if (!ticketCode) {
      res.status(400).json({ success: false, error: 'Código de ticket inválido.' });
      return;
    }
    const ticket = await loadPayableTicket(ticketCode);
    if (!ticket) {
      res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
      return;
    }
    if (!safeTokenEquals(extractRoomToken(req), ticket.client_session_token)) {
      res.status(403).json({ success: false, error: 'Token de sala inválido para simular webhook.' });
      return;
    }
    const expectedAmount = getAuthoritativePrice(ticket);
    if (expectedAmount === null) {
      res.status(400).json({ success: false, error: 'Plan o importe inválido para simular webhook.' });
      return;
    }

    if (req.body?.action === 'authorize') {
      const authGateway =
        req.body?.gateway === 'paypal'
          ? 'paypal'
          : req.body?.gateway === 'google_pay'
          ? 'google_pay'
          : 'stripe';
      const authId = `${authGateway}_auth_sandbox_${randomBytes(4).toString('hex')}`;
      const authorizedAt =
        typeof req.body?.authorizedAt === 'string' && req.body.authorizedAt.trim()
          ? req.body.authorizedAt.trim()
          : new Date().toISOString();
      const authorizationExpiresAt =
        typeof req.body?.authorizationExpiresAt === 'string' && req.body.authorizationExpiresAt.trim()
          ? req.body.authorizationExpiresAt.trim()
          : null;
      await markTicketAuthorized(ticket, authId, authGateway, `ref_${authId}`, {
        authorizedAt,
        authorizationExpiresAt,
      });
      if (req.body?.markPendingConfirmation === true) {
        const stored = sandboxTickets.get(ticket.ticket_code.toUpperCase());
        if (stored) {
          stored.status = 'pending_client_confirmation';
          stored.auto_capture_at =
            typeof req.body?.autoCaptureAt === 'string' && req.body.autoCaptureAt.trim()
              ? req.body.autoCaptureAt.trim()
              : new Date(Date.now() + 48 * 3600 * 1000).toISOString();
        }
      }
      res.json({
        success: true,
        gateway: authGateway,
        paymentStatus: 'authorized',
        authorizationId: authId,
      });
      return;
    }

    const activePort = req.socket.localPort || PORT;
    if (gateway === 'paypal') {
      const orderId =
        typeof req.body?.orderId === 'string' && req.body.orderId.trim()
          ? req.body.orderId.trim()
          : `PAYPAL_SANDBOX_${ticketCode}_${randomBytes(4).toString('hex').toUpperCase()}`;
      const payloadBuffer = Buffer.from(
        JSON.stringify({
          id: `WH-${randomUUID()}`,
          event_type: 'PAYMENT.CAPTURE.COMPLETED',
          resource: {
            id: `CAP-${randomBytes(6).toString('hex').toUpperCase()}`,
            status: 'COMPLETED',
            custom_id: `${ticketCode}|${ticket.service_tier}`,
            amount: { currency_code: 'USD', value: expectedAmount.toFixed(2) },
            supplementary_data: { related_ids: { order_id: orderId } },
          },
        }),
        'utf8'
      );
      const transmissionId = randomUUID();
      const transmissionTime = new Date().toISOString();
      const sig = signSandboxPayPalWebhook({
        transmissionId,
        transmissionTime,
        webhookId: 'SANDBOX_PAYPAL_WEBHOOK',
        rawBody: payloadBuffer,
      });
      const whRes = await fetch(`http://127.0.0.1:${activePort}/api/payments/paypal/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'paypal-transmission-id': transmissionId,
          'paypal-transmission-time': transmissionTime,
          'paypal-transmission-sig': sig,
          'paypal-cert-url': 'https://api.sandbox.paypal.com/v1/notifications/certs/sandbox',
          'paypal-auth-algo': 'SHA256-SANDBOX-HMAC',
        },
        body: payloadBuffer,
      });
      if (!whRes.ok) {
        res.status(whRes.status).json({ success: false, error: 'El webhook sandbox de PayPal rechazó la carga.' });
        return;
      }
      res.json({ success: true, gateway: 'paypal', verifiedViaWebhook: true });
      return;
    }

    const sessionId =
      typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
        ? req.body.sessionId.trim()
        : `cs_sandbox_${randomBytes(6).toString('hex')}`;
    const isMonthly = ticket.billing_mode === 'pyme_monthly';
    const eventPayload = JSON.stringify({
      id: `evt_sandbox_${randomBytes(6).toString('hex')}`,
      object: 'event',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: sessionId,
          object: 'checkout.session',
          status: 'complete',
          payment_status: 'paid',
          currency: 'usd',
          amount_total: Math.round(expectedAmount * 100),
          mode: isMonthly ? 'subscription' : 'payment',
          subscription: isMonthly ? `sub_sandbox_${randomBytes(5).toString('hex')}` : null,
          metadata: {
            ticketCode,
            serviceTier: ticket.service_tier,
            billingMode: ticket.billing_mode,
          },
        },
      },
    });
    const stripe = await createStripeClient(
      normalizeSecret(process.env.STRIPE_SECRET_KEY) ?? 'sk_test_sandbox_local'
    );
    const webhookSecret =
      normalizeSecret(process.env.STRIPE_WEBHOOK_SECRET) ?? SANDBOX_STRIPE_WEBHOOK_SECRET;
    const stripeSignature = stripe.webhooks.generateTestHeaderString({
      payload: eventPayload,
      secret: webhookSecret,
    });
    const whRes = await fetch(`http://127.0.0.1:${activePort}/api/payments/stripe/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'stripe-signature': stripeSignature,
      },
      body: eventPayload,
    });
    if (!whRes.ok) {
      res.status(whRes.status).json({ success: false, error: 'El webhook sandbox de Stripe rechazó la carga.' });
      return;
    }
    res.json({ success: true, gateway: 'stripe', verifiedViaWebhook: true });
  });

  // ==========================================================================
  // Fase 2: Solicitudes de Ingreso (Red de Especialistas), Aprobación + Gmail
  // ==========================================================================
  interface StoredKycFileRef {
    file_name: string;
    mime_type: string;
    size_bytes: number;
    storage_bucket: string;
    storage_path: string;
    uploaded_at: string;
    status: 'uploaded' | 'pending_upload';
  }

  interface StoredTechnicianApplication {
    id: string;
    organization_id: string;
    full_name: string;
    email: string;
    phone: string;
    country: string;
    timezone: string;
    birth_date: string;
    is_adult_verified: boolean;
    document_type: 'cedula_dni' | 'passport';
    document_number: string;
    id_document_ref: StoredKycFileRef | null;
    kyc_selfie_ref: StoredKycFileRef | null;
    certification_files: StoredKycFileRef[];
    languages: ('ES' | 'EN')[];
    modality: 'half_time' | 'full_time';
    specialties: string[];
    certifications: string;
    nda_accepted: boolean;
    nda_version: string;
    nda_signature_name: string;
    nda_accepted_at: string;
    technical_score: number;
    attitude_score: number;
    total_score: number;
    recommendation: 'recommended_approve' | 'manual_review' | 'recommended_reject';
    timed_out: boolean;
    status: 'pending_review' | 'approved' | 'rejected' | 'registered';
    reviewer_notes: string | null;
    reviewed_by: string | null;
    reviewed_at: string | null;
    invite_token_hash: string | null;
    invite_expires_at: string | null;
    invite_used_at: string | null;
    email_delivery_status: 'not_sent' | 'sent' | 'simulated' | 'failed';
    email_sent_at: string | null;
    assigned_role?: 'technician' | 'admin' | 'supervisor';
    answers?: Record<string, string>;
    approved_specialties?: string[];
    kyc_human_verified?: boolean;
    created_at: string;
    updated_at: string;
  }

  const sanitizeServerKycRef = (
    raw: unknown,
    allowedMimes: readonly string[]
  ): StoredKycFileRef | null => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const obj = raw as Record<string, unknown>;
    const fileName = typeof obj.file_name === 'string' ? obj.file_name.trim().slice(0, 100) : '';
    const mimeType = typeof obj.mime_type === 'string' ? obj.mime_type.trim().toLowerCase() : '';
    const sizeBytes = typeof obj.size_bytes === 'number' && Number.isFinite(obj.size_bytes) ? Math.round(obj.size_bytes) : 0;
    const storagePath = typeof obj.storage_path === 'string' ? obj.storage_path.trim().replace(/\.\./g, '').slice(0, 220) : '';
    if (!fileName || !storagePath || !allowedMimes.includes(mimeType) || sizeBytes <= 0 || sizeBytes > 4 * 1024 * 1024) {
      return null;
    }
    return {
      file_name: fileName,
      mime_type: mimeType,
      size_bytes: sizeBytes,
      storage_bucket: 'kyc-documents',
      storage_path: storagePath,
      uploaded_at: typeof obj.uploaded_at === 'string' ? obj.uploaded_at.slice(0, 40) : new Date().toISOString(),
      status: obj.status === 'uploaded' ? 'uploaded' : 'pending_upload',
    };
  };

  const resolveInviteAssignedRole = (
    row: StoredTechnicianApplication
  ): 'technician' | 'admin' | 'supervisor' => {
    if (
      row.assigned_role === 'admin' ||
      row.assigned_role === 'supervisor' ||
      row.assigned_role === 'technician'
    ) {
      return row.assigned_role;
    }
    const notes = row.reviewer_notes ?? '';
    const match = notes.match(/\[ROLE:(admin|supervisor|technician)\]/);
    if (match?.[1] === 'admin' || match?.[1] === 'supervisor') {
      return match[1];
    }
    return 'technician';
  };

  const DEFAULT_ORG_ID = '00000000-0000-4000-8000-000000000001';
  const INVITE_TTL_HOURS = 72;
  const sandboxTechApplications = new Map<string, StoredTechnicianApplication>();

  const hashInviteToken = (rawToken: string): string =>
    createHash('sha256').update(rawToken.trim(), 'utf8').digest('hex');

  const isAdultBirthDateIso = (birthDate: string): boolean => {
    const match = birthDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return false;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const birth = new Date(Date.UTC(year, month - 1, day));
    if (
      birth.getUTCFullYear() !== year ||
      birth.getUTCMonth() !== month - 1 ||
      birth.getUTCDate() !== day
    ) {
      return false;
    }
    const now = new Date();
    let age = now.getUTCFullYear() - year;
    const mDiff = now.getUTCMonth() - (month - 1);
    if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < day)) {
      age -= 1;
    }
    return age >= 18;
  };

  const sanitizeAppForAdmin = (row: StoredTechnicianApplication) => {
    const { invite_token_hash: _hidden, ...safe } = row;
    return safe;
  };

  app.post(
    '/api/technicians/apply',
    createRateLimiter(8, 15 * 60_000),
    async (req, res) => {
      try {
        const body = req.body ?? {};
        const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : '';
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 32) : '';
        const country = typeof body.country === 'string' ? body.country.trim() : '';
        const timezone =
          typeof body.timezone === 'string' && body.timezone.trim()
            ? body.timezone.trim().slice(0, 64)
            : 'America/Guayaquil';
        const birthDate = typeof body.birth_date === 'string' ? body.birth_date.trim() : '';
        const documentType: 'cedula_dni' | 'passport' =
          body.document_type === 'passport' ? 'passport' : 'cedula_dni';
        const documentNumber =
          typeof body.document_number === 'string'
            ? body.document_number.trim().slice(0, 48)
            : '';
        const idDocumentRef = sanitizeServerKycRef(body.id_document_ref, [
          'application/pdf',
          'image/jpeg',
          'image/png',
        ]);
        const kycSelfieRef = sanitizeServerKycRef(body.kyc_selfie_ref, [
          'image/jpeg',
          'image/png',
        ]);
        const certificationFiles = Array.isArray(body.certification_files)
          ? body.certification_files
              .map((item: unknown) =>
                sanitizeServerKycRef(item, [
                  'application/pdf',
                  'image/jpeg',
                  'image/png',
                ])
              )
              .filter((item: StoredKycFileRef | null): item is StoredKycFileRef => item !== null)
              .slice(0, 2)
          : [];
        const rawLanguages = Array.isArray(body.languages)
          ? body.languages.filter(
              (lang: unknown): lang is 'ES' | 'EN' => lang === 'ES' || lang === 'EN'
            )
          : [];
        const languages: ('ES' | 'EN')[] =
          rawLanguages.length > 0 ? Array.from(new Set(rawLanguages)) : ['ES'];
        const modality = body.modality === 'full_time' ? 'full_time' : body.modality === 'half_time' ? 'half_time' : null;
        const specialties = Array.isArray(body.specialties)
          ? body.specialties.filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 8)
          : [];
        const certifications = typeof body.certifications === 'string' ? body.certifications.trim().slice(0, 500) : '';
        const ndaAccepted = body.nda_accepted === true;
        const ndaVersion = typeof body.nda_version === 'string' && body.nda_version.trim()
          ? body.nda_version.trim().slice(0, 64)
          : 'NDA-TECH-v1.0-2026';
        const ndaSignatureName =
          typeof body.nda_signature_name === 'string' && body.nda_signature_name.trim()
            ? body.nda_signature_name.trim()
            : typeof body.nda_signed_name === 'string'
            ? body.nda_signed_name.trim()
            : '';

        // Calificación estricta en servidor (nunca confiar en puntajes enviados por el cliente)
        const rawAnswers =
          body.answers && typeof body.answers === 'object' && !Array.isArray(body.answers)
            ? (body.answers as Record<string, unknown>)
            : null;
        const sanitizedAnswers: Record<string, string> = {};
        if (rawAnswers) {
          for (const [qId, optId] of Object.entries(rawAnswers)) {
            if (typeof optId === 'string' && qId.length <= 32 && optId.length <= 32) {
              sanitizedAnswers[qId] = optId;
            }
          }
        }
        const serverEval = evaluateTechnicianAssessment(sanitizedAnswers);
        const technicalScore = serverEval.technicalScore;
        const attitudeScore = serverEval.attitudeScore;
        const totalScore = serverEval.totalScore;
        const recommendation = serverEval.recommendation;
        const timedOut = Boolean(body.timed_out);

        if (fullName.length < 3 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || country.length < 2) {
          res.status(400).json({ success: false, error: 'Nombre, correo o país inválidos.' });
          return;
        }
        if (!isAdultBirthDateIso(birthDate)) {
          res.status(400).json({ success: false, error: 'Debes ser mayor de 18 años para completar tu incorporación técnica.' });
          return;
        }
        if (!modality || specialties.length === 0) {
          res.status(400).json({ success: false, error: 'Selecciona modalidad y al menos una especialidad.' });
          return;
        }
        if (!ndaAccepted || ndaSignatureName.length < 3) {
          res.status(400).json({ success: false, error: 'Debes aceptar y firmar el Acuerdo de Confidencialidad Interno (NDA).' });
          return;
        }

        const nowIso = new Date().toISOString();
        const record: StoredTechnicianApplication = {
          id: isValidUuid(body.id) ? body.id : randomUUID(),
          organization_id: DEFAULT_ORG_ID,
          full_name: fullName,
          email,
          phone,
          country,
          timezone,
          birth_date: birthDate,
          is_adult_verified: true,
          document_type: documentType,
          document_number: documentNumber,
          id_document_ref: idDocumentRef,
          kyc_selfie_ref: kycSelfieRef,
          certification_files: certificationFiles,
          languages,
          modality,
          specialties,
          certifications:
            certifications ||
            certificationFiles.map((f: StoredKycFileRef) => f.file_name).join(', '),
          nda_accepted: true,
          nda_version: ndaVersion,
          nda_signature_name: ndaSignatureName,
          nda_accepted_at: typeof body.nda_accepted_at === 'string' ? body.nda_accepted_at : nowIso,
          technical_score: technicalScore,
          attitude_score: attitudeScore,
          total_score: totalScore,
          recommendation,
          timed_out: timedOut,
          status: 'pending_review',
          reviewer_notes: null,
          reviewed_by: null,
          reviewed_at: null,
          invite_token_hash: null,
          invite_expires_at: null,
          invite_used_at: null,
          email_delivery_status: 'not_sent',
          email_sent_at: null,
          answers: sanitizedAnswers,
          approved_specialties: [],
          kyc_human_verified: false,
          created_at: nowIso,
          updated_at: nowIso,
        };

        const supabase = getSupabaseAdmin();
        if (supabase) {
          const { data, error } = await supabase
            .from('technician_applications')
            .insert(record)
            .select('*')
            .single();
          if (error || !data) {
            console.error('[apply] Supabase insert error:', error?.message);
            res.status(500).json({ success: false, error: 'No se pudo registrar la solicitud de ingreso en base de datos.' });
            return;
          }
          res.status(201).json({
            success: true,
            application: sanitizeAppForAdmin(data as StoredTechnicianApplication),
          });
          return;
        }

        if (isProduction) {
          res.status(503).json({
            success: false,
            error: 'El almacenamiento seguro de solicitudes de ingreso no está configurado en producción.',
          });
          return;
        }

        sandboxTechApplications.set(record.id, record);
        res.status(201).json({
          success: true,
          mode: 'sandbox',
          application: sanitizeAppForAdmin(record),
        });
      } catch {
        res.status(500).json({ success: false, error: 'Error interno al registrar la solicitud de ingreso.' });
      }
    }
  );

  app.get(
    '/api/admin/technician-applications',
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    async (_req, res) => {
      try {
        const supabase = getSupabaseAdmin();
        if (supabase) {
          const { data, error } = await supabase
            .from('technician_applications')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(100);
          if (error) {
            res.status(500).json({ success: false, error: 'No se pudieron consultar las solicitudes de ingreso.' });
            return;
          }
          res.json({
            success: true,
            gmailConfigured: isGmailConfigured(),
            applications: ((data ?? []) as StoredTechnicianApplication[]).map(sanitizeAppForAdmin),
          });
          return;
        }

        const list = Array.from(sandboxTechApplications.values())
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .map(sanitizeAppForAdmin);
        res.json({
          success: true,
          mode: 'sandbox',
          gmailConfigured: isGmailConfigured(),
          applications: list,
        });
      } catch {
        res.status(500).json({ success: false, error: 'Error al consultar solicitudes de ingreso.' });
      }
    }
  );

  app.post(
    '/api/admin/technician-applications/:id/decision',
    createRateLimiter(30, 60_000),
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    async (req, res) => {
      try {
        const appId = String(req.params.id ?? '').trim();
        if (!isValidUuid(appId)) {
          res.status(400).json({ success: false, error: 'ID de solicitud de ingreso inválido.' });
          return;
        }
        const decision = req.body?.decision;
        if (decision !== 'approved' && decision !== 'rejected') {
          res.status(400).json({ success: false, error: 'La decisión debe ser "approved" o "rejected".' });
          return;
        }
        const reviewerNotes =
          typeof req.body?.reviewerNotes === 'string'
            ? req.body.reviewerNotes.trim().slice(0, 500)
            : null;
        const operator = (req as express.Request & { operator?: { userId?: string } }).operator;
        const reviewedBy = operator?.userId && isValidUuid(operator.userId) ? operator.userId : null;

        const supabase = getSupabaseAdmin();
        let existing: StoredTechnicianApplication | null = null;

        if (supabase) {
          const { data, error } = await supabase
            .from('technician_applications')
            .select('*')
            .eq('id', appId)
            .maybeSingle();
          if (error || !data) {
            res.status(404).json({ success: false, error: 'Solicitud de ingreso no encontrada.' });
            return;
          }
          existing = data as StoredTechnicianApplication;
        } else {
          existing = sandboxTechApplications.get(appId) ?? null;
          if (!existing) {
            res.status(404).json({ success: false, error: 'Solicitud de ingreso no encontrada en sandbox.' });
            return;
          }
        }

        if (existing.status === 'registered') {
          res.status(409).json({ success: false, error: 'Este técnico ya completó su registro.' });
          return;
        }

        const nowIso = new Date().toISOString();
        let rawToken: string | null = null;
        let registerUrl: string | null = null;
        let inviteTokenHash: string | null = null;
        let inviteExpiresAt: string | null = null;
        let deliveryStatus: 'sent' | 'simulated' | 'failed' = 'simulated';

        if (isProduction && !supabase) {
          res.status(503).json({
            success: false,
            error: 'La base de datos de solicitudes de ingreso no está configurada en producción.',
          });
          return;
        }

        if (isProduction && !isGmailConfigured()) {
          res.status(503).json({
            success: false,
            error: 'El servicio de correo SMTP no está configurado en producción.',
          });
          return;
        }

        const approvedSpecialtiesRaw = Array.isArray(req.body?.approvedSpecialties)
          ? req.body.approvedSpecialties
              .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
              .slice(0, 8)
          : null;
        const resolvedApprovedSpecialties =
          approvedSpecialtiesRaw && approvedSpecialtiesRaw.length > 0
            ? approvedSpecialtiesRaw
            : existing.specialties;
        const kycHumanVerified =
          typeof req.body?.kycHumanVerified === 'boolean'
            ? req.body.kycHumanVerified
            : existing.kyc_human_verified ?? false;

        if (decision === 'approved') {
          const publicBaseUrl = getPublicBaseUrl();
          if (!publicBaseUrl) {
            res.status(503).json({
              success: false,
              error: 'APP_URL HTTPS es obligatoria en producción para generar enlaces de invitación seguros.',
            });
            return;
          }
          rawToken = randomBytes(32).toString('hex');
          inviteTokenHash = hashInviteToken(rawToken);
          inviteExpiresAt = new Date(Date.now() + INVITE_TTL_HOURS * 3600_000).toISOString();
          registerUrl = `${publicBaseUrl}/registro-tecnico?token=${rawToken}`;

          const emailRes = await sendTechnicianApprovedEmail({
            to: existing.email,
            fullName: existing.full_name,
            modality: existing.modality,
            specialties: resolvedApprovedSpecialties,
            registerUrl,
            expiresHours: INVITE_TTL_HOURS,
          });
          deliveryStatus = emailRes.status;
          if (isProduction && deliveryStatus !== 'sent') {
            res.status(502).json({
              success: false,
              error: 'No se pudo entregar el correo de invitación al técnico.',
            });
            return;
          }
        } else {
          const emailRes = await sendTechnicianRejectedEmail({
            to: existing.email,
            fullName: existing.full_name,
          });
          deliveryStatus = emailRes.status;
        }

        const patch: Partial<StoredTechnicianApplication> = {
          status: decision,
          reviewer_notes: reviewerNotes,
          reviewed_by: reviewedBy,
          reviewed_at: nowIso,
          invite_token_hash: inviteTokenHash,
          invite_expires_at: inviteExpiresAt,
          invite_used_at: null,
          approved_specialties:
            decision === 'approved' ? resolvedApprovedSpecialties : existing.approved_specialties ?? [],
          kyc_human_verified: kycHumanVerified,
          email_delivery_status: deliveryStatus,
          email_sent_at: deliveryStatus === 'sent' ? nowIso : null,
          updated_at: nowIso,
        };

        let updatedRecord: StoredTechnicianApplication = { ...existing, ...patch };
        if (supabase) {
          const { data, error } = await supabase
            .from('technician_applications')
            .update(patch)
            .eq('id', appId)
            .select('*')
            .single();
          if (error || !data) {
            res.status(500).json({ success: false, error: 'No se pudo actualizar la decisión en base de datos.' });
            return;
          }
          updatedRecord = data as StoredTechnicianApplication;

          const { error: auditError } = await supabase.from('audit_logs').insert({
            organization_id: updatedRecord.organization_id,
            actor_type: 'system',
            actor_label: reviewedBy ? `Admin (${reviewedBy.slice(0, 8)})` : 'Admin Operaciones',
            action:
              decision === 'approved'
                ? `Aprobó solicitud de ingreso de ${updatedRecord.full_name} (${updatedRecord.email}) · Correo: ${deliveryStatus}`
                : `Rechazó solicitud de ingreso de ${updatedRecord.full_name} (${updatedRecord.email}) · Correo: ${deliveryStatus}`,
            target_ref: `APP-${updatedRecord.id.slice(0, 8).toUpperCase()}`,
          });
          if (auditError) {
            console.error('[decision] audit_logs insert error:', auditError.message);
          }
        } else {
          sandboxTechApplications.set(appId, updatedRecord);
        }

        res.json({
          success: true,
          application: sanitizeAppForAdmin(updatedRecord),
          emailDeliveryStatus: deliveryStatus,
          // Solo devolvemos el enlace de registro en modo local no productivo (sin Gmail configurado)
          ...(!isProduction && deliveryStatus === 'simulated' && registerUrl
            ? { debugRegisterUrl: registerUrl }
            : {}),
        });
      } catch {
        res.status(500).json({ success: false, error: 'Error procesando la decisión de incorporación técnica.' });
      }
    }
  );

  app.post(
    '/api/team/invite',
    createRateLimiter(20, 60_000),
    async (req, res) => {
      try {
        const supabase = getSupabaseAdmin();
        let operator: { userId: string; role: ServerOperatorRole };

        if (supabase || deps?.verifyOperatorToken || isProduction) {
          const authResult = await resolveOperatorFromRequest(req, deps);
          if (!authResult.ok) {
            res.status(authResult.status).json({
              success: false,
              error: authResult.error,
            });
            return;
          }
          operator = authResult.operator;
        } else {
          const requestedActorRole = req.body?.actorRole;
          const devRole: ServerOperatorRole =
            requestedActorRole === 'owner' ||
            requestedActorRole === 'admin' ||
            requestedActorRole === 'supervisor' ||
            requestedActorRole === 'technician'
              ? requestedActorRole
              : 'owner';
          operator = {
            userId: '00000000-0000-4000-8000-000000000099',
            role: devRole,
          };
        }

        const body = req.body ?? {};
        const fullName =
          typeof body.fullName === 'string'
            ? body.fullName.trim().slice(0, 120)
            : typeof body.full_name === 'string'
            ? body.full_name.trim().slice(0, 120)
            : '';
        const email =
          typeof body.email === 'string'
            ? body.email.trim().toLowerCase().slice(0, 180)
            : '';
        const targetRoleRaw = typeof body.role === 'string' ? body.role.trim() : '';
        const orgId = isValidUuid(body.organizationId)
          ? body.organizationId.trim()
          : DEFAULT_ORG_ID;

        if (fullName.length < 2) {
          res.status(400).json({
            success: false,
            error: 'Ingresa el nombre completo (mínimo 2 caracteres).',
          });
          return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          res.status(400).json({
            success: false,
            error: 'Ingresa un correo electrónico válido.',
          });
          return;
        }
        if (
          targetRoleRaw !== 'admin' &&
          targetRoleRaw !== 'supervisor' &&
          targetRoleRaw !== 'technician'
        ) {
          res.status(400).json({
            success: false,
            error: 'El rol de invitación debe ser admin, supervisor o technician.',
          });
          return;
        }
        const targetRole: 'admin' | 'supervisor' | 'technician' = targetRoleRaw;

        if (targetRole === 'admin' || targetRole === 'supervisor') {
          if (operator.role !== 'owner') {
            serverTelemetryMetrics.rbacDeniedCount += 1;
            res.status(403).json({
              success: false,
              error: 'Solo el propietario (Owner) puede invitar administradores o supervisores.',
            });
            return;
          }
        } else if (
          operator.role !== 'owner' &&
          operator.role !== 'admin' &&
          operator.role !== 'supervisor'
        ) {
          serverTelemetryMetrics.rbacDeniedCount += 1;
          res.status(403).json({
            success: false,
            error: 'No tienes permisos para emitir invitaciones directas de especialistas.',
          });
          return;
        }

        const rawSpecialties = Array.isArray(body.approved_specialties)
          ? body.approved_specialties
          : Array.isArray(body.specialties)
          ? body.specialties
          : [];
        const approvedSpecialties = rawSpecialties
          .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s: string) => s.trim().slice(0, 80))
          .slice(0, 8);

        if (targetRole === 'technician' && approvedSpecialties.length === 0) {
          res.status(400).json({
            success: false,
            error: 'Selecciona al menos una especialidad aprobada para el especialista.',
          });
          return;
        }

        const publicBaseUrl =
          getPublicBaseUrl() ||
          (!isProduction && typeof req.headers.origin === 'string'
            ? req.headers.origin.replace(/\/$/, '')
            : !isProduction
            ? 'http://localhost:3000'
            : '');
        if (!publicBaseUrl) {
          res.status(503).json({
            success: false,
            error: 'APP_URL HTTPS es obligatoria en producción para generar enlaces de invitación seguros.',
          });
          return;
        }

        const nowIso = new Date().toISOString();
        const rawToken = randomBytes(32).toString('hex');
        const inviteTokenHash = hashInviteToken(rawToken);
        const inviteExpiresAt = new Date(
          Date.now() + INVITE_TTL_HOURS * 3600_000
        ).toISOString();
        const inviteUrl = `${publicBaseUrl}/registro-tecnico?token=${rawToken}`;
        const reviewedBy = isValidUuid(operator.userId) ? operator.userId : null;
        const specialtiesFinal = targetRole === 'technician' ? approvedSpecialties : [];

        const record: StoredTechnicianApplication = {
          id: randomUUID(),
          organization_id: orgId,
          full_name: fullName,
          email,
          phone: '',
          country: 'Internacional',
          timezone: 'America/Guayaquil',
          birth_date: '1990-01-01',
          is_adult_verified: true,
          document_type: 'cedula_dni',
          document_number: '',
          id_document_ref: null,
          kyc_selfie_ref: null,
          certification_files: [],
          languages: ['ES'],
          modality: 'full_time',
          specialties: specialtiesFinal,
          certifications:
            targetRole === 'technician'
              ? 'Invitación directa aprobada por coordinación'
              : `Invitación directa de equipo (${targetRole})`,
          nda_accepted: true,
          nda_version: 'NDA-TECH-v1.0-2026',
          nda_signature_name: fullName,
          nda_accepted_at: nowIso,
          technical_score: 100,
          attitude_score: 100,
          total_score: 100,
          recommendation: 'recommended_approve',
          timed_out: false,
          status: 'approved',
          reviewer_notes: `[DIRECT_INVITE][ROLE:${targetRole}] Invitación directa emitida por ${operator.role}`,
          reviewed_by: reviewedBy,
          reviewed_at: nowIso,
          invite_token_hash: inviteTokenHash,
          invite_expires_at: inviteExpiresAt,
          invite_used_at: null,
          email_delivery_status: 'not_sent',
          email_sent_at: null,
          assigned_role: targetRole,
          created_at: nowIso,
          updated_at: nowIso,
        };

        if (supabase) {
          const { error: insertErr } = await supabase
            .from('technician_applications')
            .insert(record);
          if (insertErr) {
            // Compatibilidad cero-downtime si la columna assigned_role aún no se migró
            const { assigned_role: _omitRole, ...compatRecord } = record;
            const { error: fallbackErr } = await supabase
              .from('technician_applications')
              .insert(compatRecord);
            if (fallbackErr) {
              console.error('[team-invite] insert error:', fallbackErr.message);
              res.status(500).json({
                success: false,
                error: 'No se pudo registrar la invitación en la base de datos.',
              });
              return;
            }
          }

          const { error: auditErr } = await supabase.from('audit_logs').insert({
            organization_id: orgId,
            actor_type: 'system',
            actor_label: reviewedBy ? `Operador (${reviewedBy.slice(0, 8)})` : `Operador (${operator.role})`,
            action: `Generó invitación directa de un solo uso (72 h) con rol ${targetRole} para ${fullName} (${email}).`,
            target_ref: `INV-${record.id.slice(0, 8).toUpperCase()}`,
          });
          if (auditErr) {
            console.error('[team-invite] audit_logs insert error:', auditErr.message);
          }
        } else {
          sandboxTechApplications.set(record.id, record);
        }

        res.status(201).json({
          success: true,
          inviteUrl,
          expiresAt: inviteExpiresAt,
          assignedRole: targetRole,
          fullName,
          email,
          specialties: specialtiesFinal,
        });
      } catch {
        res.status(500).json({
          success: false,
          error: 'Error generando el enlace de invitación.',
        });
      }
    }
  );

  app.patch(
    '/api/team/members/:memberId',
    createRateLimiter(30, 60_000),
    requireOperatorAuth,
    async (req, res) => {
      try {
        const operator = (req as OperatorAuthedRequest).operator;
        if (!operator || operator.role !== 'owner') {
          serverTelemetryMetrics.rbacDeniedCount += 1;
          res.status(403).json({
            success: false,
            error: 'Solo el propietario (Owner) puede cambiar roles o suspender accesos.',
          });
          return;
        }

        const memberId = String(req.params.memberId ?? '').trim();
        if (!isValidUuid(memberId)) {
          res.status(400).json({ success: false, error: 'ID de miembro inválido.' });
          return;
        }

        const nextRoleRaw = req.body?.role;
        const nextStatusRaw = req.body?.status;
        const orgId = isValidUuid(req.body?.organizationId)
          ? String(req.body.organizationId).trim()
          : null;

        const patch: { role?: 'admin' | 'supervisor' | 'technician'; status?: 'active' | 'suspended' } = {};

        if (nextRoleRaw !== undefined) {
          if (
            nextRoleRaw !== 'admin' &&
            nextRoleRaw !== 'supervisor' &&
            nextRoleRaw !== 'technician'
          ) {
            res.status(400).json({
              success: false,
              error: 'Rol inválido. Solo se permite asignar admin, supervisor o technician.',
            });
            return;
          }
          patch.role = nextRoleRaw;
        }

        if (nextStatusRaw !== undefined) {
          if (nextStatusRaw !== 'active' && nextStatusRaw !== 'suspended') {
            res.status(400).json({
              success: false,
              error: 'Estado inválido. Solo se permite active o suspended.',
            });
            return;
          }
          patch.status = nextStatusRaw;
        }

        if (!patch.role && !patch.status) {
          res.status(400).json({
            success: false,
            error: 'Indica al menos un cambio de rol o estado.',
          });
          return;
        }

        const supabase = getSupabaseAdmin();
        if (!supabase) {
          res.json({ success: true, mode: 'local', memberId, patch });
          return;
        }

        let selectQuery = supabase
          .from('organization_members')
          .select('id, organization_id, user_id, full_name, email, role, status')
          .eq('id', memberId);
        if (orgId) {
          selectQuery = selectQuery.eq('organization_id', orgId);
        }
        const { data: target, error: fetchErr } = await selectQuery.maybeSingle();
        if (fetchErr || !target) {
          res.status(404).json({ success: false, error: 'Miembro no encontrado en la organización.' });
          return;
        }

        if (target.role === 'owner' || (target.user_id && target.user_id === operator.userId)) {
          res.status(403).json({
            success: false,
            error: 'Bloqueo de seguridad: no está permitido suspender ni degradar al propietario (Owner).',
          });
          return;
        }

        const { data: updated, error: updateErr } = await supabase
          .from('organization_members')
          .update(patch)
          .eq('id', target.id)
          .eq('organization_id', target.organization_id)
          .select('id, organization_id, user_id, full_name, email, role, status')
          .single();

        if (updateErr || !updated) {
          res.status(500).json({
            success: false,
            error: 'No se pudo actualizar el acceso del miembro.',
          });
          return;
        }

        const actionParts: string[] = [];
        if (patch.role) actionParts.push(`rol cambiado a ${patch.role}`);
        if (patch.status) {
          actionParts.push(
            patch.status === 'suspended' ? 'acceso suspendido' : 'acceso reactivado'
          );
        }

        const { error: auditErr } = await supabase.from('audit_logs').insert({
          organization_id: target.organization_id,
          actor_type: 'system',
          actor_label: `Owner (${operator.userId.slice(0, 8)})`,
          action: `Actualizó miembro ${target.full_name} (${target.email}): ${actionParts.join(' · ')}.`,
          target_ref: `MEM-${target.id.slice(0, 8).toUpperCase()}`,
        });
        if (auditErr) {
          console.error('[team-member-update] audit_logs insert error:', auditErr.message);
        }

        res.json({ success: true, member: updated });
      } catch {
        res.status(500).json({
          success: false,
          error: 'Error actualizando permisos del equipo.',
        });
      }
    }
  );

  app.get(
    '/api/technicians/invite/:token',
    createRateLimiter(20, 15 * 60_000),
    async (req, res) => {
      try {
        const rawToken = String(req.params.token ?? '').trim();
        if (!/^[a-f0-9]{48,64}$/i.test(rawToken)) {
          res.status(400).json({ success: false, code: 'invalid', error: 'Enlace de invitación inválido.' });
          return;
        }
        const tokenHash = hashInviteToken(rawToken);
        const supabase = getSupabaseAdmin();
        let record: StoredTechnicianApplication | null = null;

        if (supabase) {
          const { data } = await supabase
            .from('technician_applications')
            .select('*')
            .eq('invite_token_hash', tokenHash)
            .maybeSingle();
          record = (data as StoredTechnicianApplication) ?? null;
        } else if (isProduction) {
          res.status(503).json({
            success: false,
            code: 'invalid',
            error: 'La verificación de invitaciones no está configurada en producción.',
          });
          return;
        } else {
          record =
            Array.from(sandboxTechApplications.values()).find(
              (a) => a.invite_token_hash && safeTokenEquals(tokenHash, a.invite_token_hash)
            ) ?? null;
        }

        if (!record) {
          res.status(404).json({ success: false, code: 'not_found', error: 'Enlace de registro no encontrado.' });
          return;
        }
        if (record.invite_used_at || record.status === 'registered') {
          res.status(410).json({ success: false, code: 'used', error: 'Este enlace de registro ya fue utilizado.' });
          return;
        }
        if (record.status !== 'approved') {
          res.status(403).json({ success: false, code: 'not_approved', error: 'Esta solicitud de ingreso no está aprobada.' });
          return;
        }
        if (record.invite_expires_at && new Date(record.invite_expires_at).getTime() < Date.now()) {
          res.status(410).json({ success: false, code: 'expired', error: 'Este enlace de registro ha expirado (72 h).' });
          return;
        }

        const assignedRole = resolveInviteAssignedRole(record);

        res.json({
          success: true,
          invite: {
            full_name: record.full_name,
            email: record.email,
            country: record.country,
            modality: record.modality,
            specialties: record.specialties,
            nda_version: record.nda_version,
            invite_expires_at: record.invite_expires_at,
            assigned_role: assignedRole,
          },
        });
      } catch {
        res.status(500).json({ success: false, error: 'Error verificando la invitación.' });
      }
    }
  );

  app.post(
    '/api/technicians/register',
    createRateLimiter(10, 15 * 60_000),
    async (req, res) => {
      try {
        const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
        const password = typeof req.body?.password === 'string' ? req.body.password : '';
        const confirmNda = req.body?.confirmNda === true;

        if (!/^[a-f0-9]{48,64}$/i.test(rawToken)) {
          res.status(400).json({ success: false, error: 'Token de invitación inválido.' });
          return;
        }
        if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
          res.status(400).json({
            success: false,
            error: 'La contraseña debe tener al menos 8 caracteres e incluir letras y números.',
          });
          return;
        }
        if (!confirmNda) {
          res.status(400).json({ success: false, error: 'Debes confirmar la vigencia del Acuerdo de Confidencialidad Interno.' });
          return;
        }

        const tokenHash = hashInviteToken(rawToken);
        const supabase = getSupabaseAdmin();
        let record: StoredTechnicianApplication | null = null;

        if (supabase) {
          const { data } = await supabase
            .from('technician_applications')
            .select('*')
            .eq('invite_token_hash', tokenHash)
            .maybeSingle();
          record = (data as StoredTechnicianApplication) ?? null;
        } else {
          record =
            Array.from(sandboxTechApplications.values()).find(
              (a) => a.invite_token_hash && safeTokenEquals(tokenHash, a.invite_token_hash)
            ) ?? null;
        }

        if (!record) {
          res.status(404).json({ success: false, error: 'Invitación no encontrada.' });
          return;
        }
        if (record.invite_used_at || record.status === 'registered') {
          res.status(410).json({ success: false, error: 'Este enlace ya fue utilizado.' });
          return;
        }
        if (record.status !== 'approved') {
          res.status(403).json({ success: false, error: 'Solicitud de ingreso no autorizada para registro.' });
          return;
        }
        if (record.invite_expires_at && new Date(record.invite_expires_at).getTime() < Date.now()) {
          res.status(410).json({ success: false, error: 'El enlace de registro expiró.' });
          return;
        }

        const assignedRole = resolveInviteAssignedRole(record);
        const nowIso = new Date().toISOString();
        let createdUserId: string = randomUUID();

        if (isProduction && !supabase) {
          res.status(503).json({
            success: false,
            error: 'El registro técnico seguro no está configurado en producción.',
          });
          return;
        }

        if (supabase) {
          // Consumo atómico del token de invitación (evita condición de carrera TOCTOU)
          const { data: claimedInvite, error: claimErr } = await supabase
            .from('technician_applications')
            .update({
              status: 'registered',
              invite_used_at: nowIso,
              updated_at: nowIso,
            })
            .eq('id', record.id)
            .eq('status', 'approved')
            .is('invite_used_at', null)
            .select('id')
            .maybeSingle();

          if (claimErr || !claimedInvite) {
            res.status(410).json({
              success: false,
              error: 'Este enlace de invitación ya fue utilizado o no está disponible.',
            });
            return;
          }

          const { data: authData, error: authError } = await supabase.auth.admin.createUser({
            email: record.email,
            password,
            email_confirm: true,
            user_metadata: {
              full_name: record.full_name,
              role: assignedRole,
              birth_date: record.birth_date,
              is_adult_verified: true,
              nda_version: record.nda_version,
            },
          });

          if (authError || !authData.user) {
            // Revertir consumo del token si falla la creación de usuario
            await supabase
              .from('technician_applications')
              .update({
                status: 'approved',
                invite_used_at: null,
                updated_at: new Date().toISOString(),
              })
              .eq('id', record.id);
            res.status(409).json({
              success: false,
              error: authError?.message || 'No se pudo crear la cuenta (¿el correo ya existe?).',
            });
            return;
          }
          createdUserId = authData.user.id;

          const { error: profileErr } = await supabase.from('profiles').upsert({
            id: createdUserId,
            full_name: record.full_name,
            email: record.email,
            role: 'technician',
            birth_date: record.birth_date,
            is_adult_verified: true,
            is_verified: true,
            terms_accepted_at: record.nda_accepted_at,
            terms_version: record.nda_version,
          });
          if (profileErr) {
            console.error('[complete-registration] profiles upsert error:', profileErr.message);
            res.status(500).json({ success: false, error: 'Error al persistir el perfil de operador.' });
            return;
          }

          const { error: memberErr } = await supabase.from('organization_members').upsert(
            {
              organization_id: record.organization_id,
              user_id: createdUserId,
              full_name: record.full_name,
              email: record.email,
              member_type: assignedRole === 'technician' ? 'network' : 'internal',
              role: assignedRole,
              agreed_ticket_rate_usd: assignedRole === 'technician' ? 15 : 0,
              status: 'active',
            },
            { onConflict: 'organization_id,email' }
          );
          if (memberErr) {
            console.error('[complete-registration] organization_members upsert error:', memberErr.message);
            res.status(500).json({ success: false, error: 'Error al vincular la cuenta a la organización.' });
            return;
          }

          if (assignedRole === 'technician') {
            const { error: techProfileErr } = await supabase.from('technician_profiles').upsert({
              user_id: createdUserId,
              organization_id: record.organization_id,
              full_name: record.full_name,
              email: record.email,
              specialties: record.specialties,
              availability_status: 'offline',
              accepting_requests: false,
              rating: 5.0,
              is_verified: true,
              active_sessions_count: 0,
              updated_at: nowIso,
            });
            if (techProfileErr) {
              console.error('[complete-registration] technician_profiles upsert error:', techProfileErr.message);
              res.status(500).json({ success: false, error: 'Error al crear perfil operativo del técnico.' });
              return;
            }
          }

          const { error: auditErr } = await supabase.from('audit_logs').insert({
            organization_id: record.organization_id,
            actor_type: 'technician',
            actor_label: record.full_name,
            action: `Activó cuenta de equipo (${assignedRole}) para ${record.email} mediante invitación de un solo uso.`,
            target_ref: `${assignedRole.toUpperCase().slice(0, 4)}-${createdUserId.slice(0, 8).toUpperCase()}`,
          });
          if (auditErr) {
            console.error('[complete-registration] audit_logs insert error:', auditErr.message);
          }
        } else {
          sandboxTechApplications.set(record.id, {
            ...record,
            status: 'registered',
            invite_used_at: nowIso,
            updated_at: nowIso,
          });
        }

        res.json({
          success: true,
          assignedRole,
          profile: {
            id: createdUserId,
            full_name: record.full_name,
            email: record.email,
            role: assignedRole,
            birth_date: record.birth_date,
            is_adult_verified: true,
            terms_accepted_at: record.nda_accepted_at,
            terms_version: record.nda_version,
            marketing_opt_in: false,
            subscription_status: 'none',
            created_at: nowIso,
          },
          specialties: record.specialties,
          modality: record.modality,
        });
      } catch {
        res.status(500).json({ success: false, error: 'Error completando el registro de cuenta.' });
      }
    }
  );

  // ----------------------------------------------------------------------------
  // Bloque B: Evaluación Cliente ↔ IA, Filtro Anti-Desintermediación, Sanciones y KYC Seguro
  // ----------------------------------------------------------------------------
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

  app.post(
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

  app.get(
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

  app.post(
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

  app.get(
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

  app.post(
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

  app.get(
    '/api/admin/technician-applications/:id/kyc-url',
    createRateLimiter(30, 60_000),
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    async (req, res) => {
      try {
        const appId = String(req.params.id ?? '').trim();
        const kind = req.query.kind === 'selfie' ? 'selfie' : 'id';
        if (!isValidUuid(appId)) {
          res.status(400).json({ ok: false, error: 'ID de solicitud inválido.' });
          return;
        }

        const supabase = getSupabaseAdmin();
        let existing: StoredTechnicianApplication | null = null;
        if (supabase) {
          const { data } = await supabase
            .from('technician_applications')
            .select('id, id_document_ref, kyc_selfie_ref')
            .eq('id', appId)
            .maybeSingle();
          existing = (data as StoredTechnicianApplication | null) ?? null;
        } else {
          existing = sandboxTechApplications.get(appId) ?? null;
        }

        if (!existing) {
          res.status(404).json({ ok: false, error: 'Solicitud no encontrada.' });
          return;
        }

        const docRef = kind === 'selfie' ? existing.kyc_selfie_ref : existing.id_document_ref;
        if (!docRef?.storage_path || docRef.storage_path.includes('..')) {
          res.status(404).json({ ok: false, error: 'Documento KYC no adjuntado en esta solicitud.' });
          return;
        }

        if (supabase) {
          const { data: signed, error: signErr } = await supabase.storage
            .from('kyc-documents')
            .createSignedUrl(docRef.storage_path, 120);
          if (signErr || !signed?.signedUrl) {
            res.status(404).json({
              ok: false,
              error: 'El archivo aún no está disponible en el bucket privado kyc-documents.',
            });
            return;
          }
          res.json({ ok: true, url: signed.signedUrl, expiresInSeconds: 120 });
          return;
        }

        res.json({
          ok: true,
          isLocalSandbox: true,
          url: `sandbox://kyc-documents/${encodeURIComponent(docRef.storage_path)}`,
        });
      } catch {
        res.status(500).json({ ok: false, error: 'No se pudo generar la URL firmada KYC.' });
      }
    }
  );

  app.post(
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
          sandboxTechApplications.clear();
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

  app.all('/api/*', (_req, res) => {
    res.status(404).json({
      success: false,
      error: 'Endpoint de API no encontrado.',
    });
  });

  return app;
}

export async function startServer() {
  const app = createServerApp();

  let viteServer: {
    middlewares: express.RequestHandler;
    close: () => Promise<void>;
  } | null = null;
  let vitePromise: Promise<{
    middlewares: express.RequestHandler;
    close: () => Promise<void>;
  }> | null = null;

  if (!isProduction) {
    app.use((req, res, next) => {
      if (viteServer) {
        viteServer.middlewares(req, res, next);
        return;
      }
      if (!vitePromise) {
        res.status(503).send('Inicializando servidor de desarrollo...');
        return;
      }
      vitePromise
        .then((vite) => {
          vite.middlewares(req, res, next);
        })
        .catch((err) => {
          next(err);
        });
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      if (!fs.existsSync(indexHtmlPath)) {
        res.status(503).send('Aplicación no compilada. Ejecuta npm run build antes de iniciar en modo producción.');
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  const httpServer = http.createServer(app);

  if (!isProduction) {
    const isPreviewEnv =
      process.env.DISABLE_HMR === 'true' ||
      Boolean(
        process.env.K_SERVICE ||
          process.env.K_REVISION ||
          process.env.K_CONFIGURATION ||
          process.env.CLOUD_RUN_TIMEOUT_SECONDS
      );
    vitePromise = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: {
            middlewareMode: true,
            ws: { server: httpServer },
            hmr: isPreviewEnv ? false : { server: httpServer },
          },
          appType: 'spa',
        })
      )
      .then((vite) => {
        viteServer = vite;
        return vite;
      });
    vitePromise.catch((err) => {
      console.error('Failed to initialize Vite dev middleware:', err);
    });
  }

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      httpServer.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      httpServer.off('error', onError);
      resolve();
    };
    httpServer.once('error', onError);
    httpServer.once('listening', onListening);
    httpServer.listen(PORT, HOST);
  });

  console.log(`Remote Support 365 server running on http://${HOST}:${PORT}`);

  const sweepFn = app.locals.runReconnectionSweep as
    | ((nowIso?: string) => Promise<unknown>)
    | undefined;
  const reconnectionSweepTimer =
    typeof sweepFn === 'function'
      ? setInterval(() => {
          void sweepFn().catch((err: unknown) => {
            console.error('[reconnection-sweep] Error en barrido automático:', err);
          });
        }, 60_000)
      : null;
  reconnectionSweepTimer?.unref();

  const shutdown = (signal: string) => {
    if (reconnectionSweepTimer) clearInterval(reconnectionSweepTimer);
    httpServer.close(() => {
      void (viteServer ? viteServer.close() : Promise.resolve()).finally(() => {
        process.exit(0);
      });
    });
    setTimeout(() => {
      console.error(`Forced exit after ${signal} shutdown timeout.`);
      process.exit(1);
    }, 3000).unref();
  };

  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startServer().catch((err) => {
    console.error('Failed to start Remote Support 365 server:', err);
    process.exit(1);
  });
}
