import type express from 'express';
import { createHash } from 'node:crypto';
import {
  getSupabaseAdmin,
  isValidUuid,
  type OperatorAuthedRequest,
  type ServerAppDeps,
  type ServerOperatorRole,
} from './config.ts';
import {
  pushServerTelemetry,
  serverTelemetryMetrics,
  trackActiveOperator,
  trackDbOperation,
} from './telemetry.ts';

const OPERATOR_AUTH_CACHE_TTL_MS = 30_000;
const OPERATOR_AUTH_CACHE_MAX_ENTRIES = 500;

interface CachedOperatorAuth {
  operator: { userId: string; role: ServerOperatorRole };
  expiresAtMs: number;
}

const operatorAuthCache = new Map<string, CachedOperatorAuth>();

function buildOperatorAuthCacheKey(bearerToken: string, orgId?: string): string {
  return createHash('sha256')
    .update(`${bearerToken}|${orgId ?? ''}`)
    .digest('hex');
}

function getCachedOperatorAuth(
  cacheKey: string,
  nowMs = Date.now()
): { userId: string; role: ServerOperatorRole } | null {
  const entry = operatorAuthCache.get(cacheKey);
  if (!entry) return null;
  if (entry.expiresAtMs <= nowMs) {
    operatorAuthCache.delete(cacheKey);
    return null;
  }
  return entry.operator;
}

function setCachedOperatorAuth(
  cacheKey: string,
  operator: { userId: string; role: ServerOperatorRole },
  nowMs = Date.now()
): void {
  if (operatorAuthCache.size >= OPERATOR_AUTH_CACHE_MAX_ENTRIES) {
    const firstKey = operatorAuthCache.keys().next().value;
    if (firstKey !== undefined) {
      operatorAuthCache.delete(firstKey);
    }
  }
  operatorAuthCache.set(cacheKey, {
    operator,
    expiresAtMs: nowMs + OPERATOR_AUTH_CACHE_TTL_MS,
  });
}

export function invalidateOperatorAuthCache(userId?: string): void {
  if (!userId) {
    operatorAuthCache.clear();
    return;
  }
  for (const [key, entry] of operatorAuthCache.entries()) {
    if (entry.operator.userId === userId) {
      operatorAuthCache.delete(key);
    }
  }
}

export async function resolveOperatorFromRequest(
  req: express.Request,
  deps?: ServerAppDeps
): Promise<
  | { ok: true; operator: { userId: string; role: ServerOperatorRole } }
  | { ok: false; status: number; error: string }
> {
  const authHeader = req.headers.authorization;
  const bearerToken =
    typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
  if (!bearerToken) {
    return {
      ok: false,
      status: 401,
      error: 'Autenticación de operador requerida.',
    };
  }

  const orgIdRaw = req.body?.organizationId;
  if (deps?.verifyOperatorToken) {
    try {
      const verified = await deps.verifyOperatorToken(
        bearerToken,
        isValidUuid(orgIdRaw) ? orgIdRaw.trim() : undefined
      );
      if (!verified) {
        serverTelemetryMetrics.rbacDeniedCount += 1;
        pushServerTelemetry({
          category: 'rbac',
          name: 'operator_auth_denied',
          status: 'warn',
          metadata: { path: req.path },
        });
        return {
          ok: false,
          status: 403,
          error: 'Permisos de operador requeridos para esta herramienta.',
        };
      }
      return { ok: true, operator: verified };
    } catch {
      return {
        ok: false,
        status: 401,
        error: 'Sesión de operador inválida o expirada.',
      };
    }
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      error: 'La autenticación de operadores no está configurada en el servidor.',
    };
  }

  const normalizedOrgId = isValidUuid(orgIdRaw) ? orgIdRaw.trim() : undefined;
  const authCacheKey = buildOperatorAuthCacheKey(bearerToken, normalizedOrgId);
  const cachedOperator = getCachedOperatorAuth(authCacheKey);
  if (cachedOperator) {
    return { ok: true, operator: cachedOperator };
  }

  try {
    const authStart = process.hrtime.bigint();
    const { data: userData, error: userError } = await supabase.auth.getUser(bearerToken);
    trackDbOperation({
      kind: 'read',
      target: 'auth.getUser',
      ok: !userError,
      latencyMs: Number(process.hrtime.bigint() - authStart) / 1_000_000,
    });
    const userId = userData?.user?.id;
    if (userError || !userId) {
      return {
        ok: false,
        status: 401,
        error: 'Sesión de operador inválida o expirada.',
      };
    }

    let memberQuery = supabase
      .from('organization_members')
      .select('id, role, status')
      .eq('user_id', userId)
      .in('role', ['owner', 'admin', 'supervisor', 'technician']);

    if (isValidUuid(orgIdRaw)) {
      memberQuery = memberQuery.eq('organization_id', orgIdRaw.trim());
    }

    const memberStart = process.hrtime.bigint();
    const { data: memberships, error: memberError } = await memberQuery.limit(5);
    trackDbOperation({
      kind: 'read',
      target: 'organization_members',
      ok: !memberError,
      latencyMs: Number(process.hrtime.bigint() - memberStart) / 1_000_000,
    });
    if (memberships && memberships.length > 0) {
      const activeMembership = memberships.find((m) => m.status === 'active');
      if (!activeMembership) {
        serverTelemetryMetrics.rbacDeniedCount += 1;
        pushServerTelemetry({
          category: 'rbac',
          name: 'operator_suspended_denied',
          status: 'warn',
          metadata: { path: req.path },
        });
        return {
          ok: false,
          status: 403,
          error: 'Tu acceso de operador está suspendido.',
        };
      }
      const memberRole = activeMembership.role as ServerOperatorRole;
      const resolvedOperator: { userId: string; role: ServerOperatorRole } = {
        userId,
        role:
          memberRole === 'owner' ||
          memberRole === 'admin' ||
          memberRole === 'supervisor'
            ? memberRole
            : 'technician',
      };
      setCachedOperatorAuth(authCacheKey, resolvedOperator);
      return {
        ok: true,
        operator: resolvedOperator,
      };
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', userId)
      .maybeSingle();

    if (profile?.role === 'admin') {
      const resolvedOwner: { userId: string; role: ServerOperatorRole } = {
        userId,
        role: 'owner',
      };
      setCachedOperatorAuth(authCacheKey, resolvedOwner);
      return { ok: true, operator: resolvedOwner };
    }

    serverTelemetryMetrics.rbacDeniedCount += 1;
    pushServerTelemetry({
      category: 'rbac',
      name: 'operator_auth_denied',
      status: 'warn',
      metadata: { path: req.path },
    });
    return {
      ok: false,
      status: 403,
      error: 'Permisos de operador requeridos para esta herramienta.',
    };
  } catch {
    return {
      ok: false,
      status: 503,
      error: 'No se pudo validar la sesión de operador.',
    };
  }
}

export async function verifyOperatorBelongsToTicketOrg(
  supabase: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
  operator: { userId: string; role: ServerOperatorRole },
  ticketOrganizationId: string | null | undefined
): Promise<boolean> {
  if (!ticketOrganizationId || !isValidUuid(ticketOrganizationId)) {
    return false;
  }
  const { data: membership } = await supabase
    .from('organization_members')
    .select('id')
    .eq('organization_id', ticketOrganizationId)
    .eq('user_id', operator.userId)
    .eq('status', 'active')
    .maybeSingle();
  if (membership) return true;

  if (operator.role === 'owner') {
    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', operator.userId)
      .maybeSingle();
    if (profile?.role === 'admin') return true;
  }
  return false;
}

export function buildRequireOperatorAuth(deps?: ServerAppDeps) {
  return async (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ): Promise<void> => {
    const authResult = await resolveOperatorFromRequest(req, deps);
    if (!authResult.ok) {
      res.status(authResult.status).json({
        success: false,
        error: authResult.error,
      });
      return;
    }
    (req as OperatorAuthedRequest).operator = authResult.operator;
    trackActiveOperator(authResult.operator.userId, authResult.operator.role);
    next();
  };
}

export function requireAdminOrOwnerRole(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const role = (req as OperatorAuthedRequest).operator?.role;
  if (role === 'owner' || role === 'admin') {
    next();
    return;
  }
  serverTelemetryMetrics.rbacDeniedCount += 1;
  pushServerTelemetry({
    category: 'rbac',
    name: 'admin_role_denied',
    status: 'warn',
    metadata: { path: req.path, role: role ?? 'unknown' },
  });
  res.status(403).json({
    success: false,
    error: 'Gobierno RBAC: se requiere rol Owner o Admin para esta acción.',
  });
}
