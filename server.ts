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
  recordHttpTrafficSample,
  serverHttpMetrics,
  serverStartTimeMs,
  serverTelemetryEvents,
  serverTelemetryMetrics,
  type ServerTelemetryEvent,
} from './src/server/core/telemetry.ts';
import { createPublicRouter } from './src/server/routes/publicRoutes.ts';
import { createRustdeskRouter } from './src/server/routes/rustdeskRoutes.ts';
import { createAiRouter } from './src/server/routes/aiRoutes.ts';
import { createPaymentRouter } from './src/server/routes/paymentRoutes.ts';
import { createPrivacyRouter } from './src/server/routes/privacyRoutes.ts';
import { createTeamGovernanceRouter } from './src/server/routes/teamGovernanceRoutes.ts';
import { createTechnicianRouter } from './src/server/routes/technicianRoutes.ts';
import { createTicketRouter } from './src/server/routes/ticketRoutes.ts';
import {
  createStripeClient,
  fetchPayPalAccessToken,
  getPayPalBaseUrl,
  getPublicBaseUrl,
  normalizeSecret,
} from './src/server/services/paymentService.ts';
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
    const rawReqLength = req.headers['content-length'];
    const parsedReqBytes =
      typeof rawReqLength === 'string' ? Number(rawReqLength) : 0;
    const ingressBytes =
      Number.isFinite(parsedReqBytes) && parsedReqBytes > 0 ? parsedReqBytes : 0;
    res.on('finish', () => {
      const rawPath = req.originalUrl || req.path;
      if (rawPath.startsWith('/api/')) {
        const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
        const rawResLength = res.getHeader('content-length');
        const parsedResBytes =
          typeof rawResLength === 'number'
            ? rawResLength
            : typeof rawResLength === 'string'
              ? Number(rawResLength)
              : 0;
        const egressBytes =
          Number.isFinite(parsedResBytes) && parsedResBytes > 0
            ? parsedResBytes
            : 0;
        recordHttpTrafficSample({
          method: req.method,
          path: rawPath,
          statusCode: res.statusCode,
          durationMs: elapsedMs,
          ingressBytes,
          egressBytes,
          rawIp: resolveTrustedClientIp(req),
        });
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

  app.use(createPaymentRouter({ deps, requireOperatorAuth, requireAdminOrOwnerRole }));


  const { router: technicianRouter, clearSandboxApplications } = createTechnicianRouter({
    deps,
    requireOperatorAuth,
    requireAdminOrOwnerRole,
  });
  app.use(technicianRouter);
  app.use(
    createTeamGovernanceRouter({
      requireOperatorAuth,
      requireAdminOrOwnerRole,
      clearSandboxApplications,
    })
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
