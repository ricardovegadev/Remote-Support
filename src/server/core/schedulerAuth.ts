import type express from 'express';
import { isProduction, type ServerAppDeps } from './config.ts';
import { pushServerTelemetry, serverTelemetryMetrics } from './telemetry.ts';

const VALID_GOOGLE_ISSUERS = new Set([
  'https://accounts.google.com',
  'accounts.google.com',
]);

async function verifyGoogleOidcTokenViaTokenInfo(
  token: string
): Promise<{ valid: boolean; email?: string; audience?: string }> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`,
      { signal: controller.signal, headers: { Accept: 'application/json' } }
    );
    clearTimeout(timeoutId);
    if (!res.ok) return { valid: false };

    const claims = (await res.json()) as {
      iss?: string;
      aud?: string;
      email?: string;
      email_verified?: string | boolean;
      exp?: string;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    const expSec = Number(claims.exp ?? 0);
    if (!Number.isFinite(expSec) || expSec <= nowSec) {
      return { valid: false };
    }
    if (!claims.iss || !VALID_GOOGLE_ISSUERS.has(claims.iss)) {
      return { valid: false };
    }

    const expectedAud = process.env.SCHEDULER_OIDC_AUDIENCE?.trim();
    if (expectedAud && claims.aud !== expectedAud) {
      return { valid: false };
    }
    const expectedEmail = process.env.SCHEDULER_SERVICE_ACCOUNT_EMAIL?.trim().toLowerCase();
    const tokenEmail = String(claims.email ?? '').trim().toLowerCase();
    const verifiedEmail =
      claims.email_verified === true || claims.email_verified === 'true';
    if (expectedEmail && (!verifiedEmail || tokenEmail !== expectedEmail)) {
      return { valid: false };
    }

    return {
      valid: true,
      email: tokenEmail || undefined,
      audience: claims.aud,
    };
  } catch {
    return { valid: false };
  }
}

export function buildRequireSchedulerOidc(deps?: ServerAppDeps) {
  return async (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ): Promise<void> => {
    const authHeader = req.headers.authorization;
    const bearerToken =
      typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';

    if (!bearerToken) {
      serverTelemetryMetrics.rbacDeniedCount += 1;
      pushServerTelemetry({
        category: 'rbac',
        name: 'scheduler_oidc_missing',
        status: 'warn',
        metadata: { path: req.path },
      });
      res.status(401).json({
        success: false,
        error: 'Se requiere token OIDC de Cloud Scheduler.',
      });
      return;
    }

    if (deps?.verifySchedulerOidcToken) {
      try {
        const result = await deps.verifySchedulerOidcToken(bearerToken);
        if (!result.valid) {
          serverTelemetryMetrics.rbacDeniedCount += 1;
          pushServerTelemetry({
            category: 'rbac',
            name: 'scheduler_oidc_invalid',
            status: 'warn',
            metadata: { path: req.path },
          });
          res.status(403).json({
            success: false,
            error: 'Token OIDC de Cloud Scheduler inválido o sin autorización.',
          });
          return;
        }
        next();
        return;
      } catch {
        res.status(403).json({
          success: false,
          error: 'No se pudo verificar el token OIDC de Cloud Scheduler.',
        });
        return;
      }
    }

    if (
      isProduction &&
      (!process.env.SCHEDULER_OIDC_AUDIENCE?.trim() ||
        !process.env.SCHEDULER_SERVICE_ACCOUNT_EMAIL?.trim())
    ) {
      serverTelemetryMetrics.rbacDeniedCount += 1;
      res.status(503).json({
        success: false,
        error:
          'Configuración OIDC de Cloud Scheduler incompleta en producción (SCHEDULER_OIDC_AUDIENCE y SCHEDULER_SERVICE_ACCOUNT_EMAIL obligatorios).',
      });
      return;
    }

    const verified = await verifyGoogleOidcTokenViaTokenInfo(bearerToken);
    if (!verified.valid) {
      serverTelemetryMetrics.rbacDeniedCount += 1;
      pushServerTelemetry({
        category: 'rbac',
        name: 'scheduler_oidc_invalid',
        status: 'warn',
        metadata: { path: req.path },
      });
      res.status(403).json({
        success: false,
        error: 'Token OIDC de Cloud Scheduler inválido o expirado.',
      });
      return;
    }

    next();
  };
}
