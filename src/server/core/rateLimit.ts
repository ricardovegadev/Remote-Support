import type express from 'express';
import { createHash } from 'node:crypto';
import { normalizeClientIp } from '../../utils/aiAssistantGuard.ts';

export function resolveTrustedClientIp(req: express.Request): string {
  // Usa exclusivamente req.ip resuelto por Express con `trust proxy` numérico explícito
  // (ej. 1 salto en Google Cloud Run). NUNCA leer X-Forwarded-For.split(',')[0] porque es falsificable.
  return normalizeClientIp(req.ip);
}

export function hashClientIpKey(clientIp: string): string {
  return createHash('sha256').update(`rs365-ai-ip:${clientIp}`).digest('hex').slice(0, 40);
}

export function createRateLimiter(maxRequests: number, windowMs: number) {
  const windows = new Map<string, { count: number; resetAt: number }>();
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const key = resolveTrustedClientIp(req);
    let bucket = windows.get(key);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      windows.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count > maxRequests) {
      res.status(429).json({ error: 'Demasiadas solicitudes. Inténtalo más tarde.' });
      return;
    }
    if (windows.size > 5_000) {
      for (const [activeKey, activeBucket] of windows) {
        if (now >= activeBucket.resetAt) windows.delete(activeKey);
      }
    }
    next();
  };
}
