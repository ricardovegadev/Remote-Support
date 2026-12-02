import { randomUUID } from 'node:crypto';
import os from 'node:os';
import v8 from 'node:v8';
import type {
  NetAnalyticsEndpointStat,
  NetAnalyticsProviderStat,
  NetAnalyticsSnapshot,
  NetAnalyticsTopTalker,
} from '../../types/support.ts';
import {
  evaluateScalingAndSecurityAlerts,
  maskIpAddress,
  normalizeApiRoutePath,
} from '../../utils/netAnalyticsLogic.ts';

export interface ServerTelemetryEvent {
  id: string;
  category: 'ai' | 'rustdesk' | 'payment' | 'rbac' | 'system';
  name: string;
  status: 'ok' | 'warn' | 'error';
  latencyMs?: number;
  metadata?: Record<string, string | number | boolean>;
  createdAt: string;
}

export const serverStartTimeMs = Date.now();
export const serverTelemetryEvents: ServerTelemetryEvent[] = [];
export const serverTelemetryMetrics = {
  totalRequestsTracked: 0,
  aiRequestsCount: 0,
  aiFallbackCount: 0,
  aiTotalLatencyMs: 0,
  rustdeskDownloadCount: 0,
  paymentIntentsCount: 0,
  rbacDeniedCount: 0,
};

const HTTP_LATENCY_BUFFER_LIMIT = 200;
export const serverHttpMetrics = {
  totalRequests: 0,
  errors4xx: 0,
  errors5xx: 0,
  latenciesMs: [] as number[],
};

const MAX_TRAFFIC_EVENTS = 2000;
const MAX_ENDPOINT_BUCKETS = 100;
const MAX_OPERATOR_ENTRIES = 500;
const MAX_DB_EVENTS = 2000;
const MAX_DB_TARGET_BUCKETS = 100;
const MAX_PROVIDER_EVENTS = 2000;
const ONE_MINUTE_MS = 60_000;
const FIVE_MINUTES_MS = 5 * 60_000;
const FIFTEEN_MINUTES_MS = 15 * 60_000;

interface TrafficSampleEvent {
  ts: number;
  method: string;
  route: string;
  statusCode: number;
  durationMs: number;
  ingressBytes: number;
  egressBytes: number;
  maskedIp: string;
}

interface EndpointAccumulator {
  method: string;
  route: string;
  requests: number;
  errors4xx: number;
  errors429: number;
  errors5xx: number;
  totalLatencyMs: number;
  latenciesMs: number[];
  ingressBytes: number;
  egressBytes: number;
  lastSeenMs: number;
}

interface DbOperationEvent {
  ts: number;
  kind: 'read' | 'write' | 'rpc';
  target: string;
  ok: boolean;
  latencyMs: number;
}

interface DbTargetAccumulator {
  target: string;
  kind: 'read' | 'write' | 'rpc';
  calls: number;
  errors: number;
  lastSeenMs: number;
}

export type ExternalProviderKey =
  | 'supabase'
  | 'gemini'
  | 'stripe'
  | 'paypal'
  | 'resend';

const PROVIDER_LABELS: Record<ExternalProviderKey, string> = {
  supabase: 'Supabase (DB / Auth)',
  gemini: 'Google AI (Gemini)',
  stripe: 'Stripe Payments',
  paypal: 'PayPal Payments',
  resend: 'Email (Resend / SMTP)',
};

interface ProviderCallEvent {
  ts: number;
  provider: ExternalProviderKey;
  ok: boolean;
  latencyMs: number;
}

interface ProviderAccumulator {
  totalCalls: number;
  errors: number;
  totalLatencyMs: number;
}

const trafficEventsRing: TrafficSampleEvent[] = [];
const endpointBuckets = new Map<string, EndpointAccumulator>();
const activeOperatorSessions = new Map<
  string,
  { role: 'owner' | 'admin' | 'supervisor' | 'technician'; lastSeenMs: number }
>();
const dbEventsRing: DbOperationEvent[] = [];
const dbTargetBuckets = new Map<string, DbTargetAccumulator>();
const providerEventsRing: ProviderCallEvent[] = [];

const trafficTotals = {
  ingressBytesTotal: 0,
  egressBytesTotal: 0,
  errors429Total: 0,
};

const dbTotals = {
  totalCalls: 0,
  reads: 0,
  writes: 0,
  rpc: 0,
  errors: 0,
  totalLatencyMs: 0,
};

const providerTotals: Record<ExternalProviderKey, ProviderAccumulator> = {
  supabase: { totalCalls: 0, errors: 0, totalLatencyMs: 0 },
  gemini: { totalCalls: 0, errors: 0, totalLatencyMs: 0 },
  stripe: { totalCalls: 0, errors: 0, totalLatencyMs: 0 },
  paypal: { totalCalls: 0, errors: 0, totalLatencyMs: 0 },
  resend: { totalCalls: 0, errors: 0, totalLatencyMs: 0 },
};

function evictOldestMapEntry<K, V extends { lastSeenMs: number }>(
  map: Map<K, V>,
  maxSize: number
): void {
  if (map.size < maxSize) return;
  let oldestKey: K | undefined;
  let oldestTs = Infinity;
  for (const [k, v] of map.entries()) {
    if (v.lastSeenMs < oldestTs) {
      oldestTs = v.lastSeenMs;
      oldestKey = k;
    }
  }
  if (oldestKey !== undefined) {
    map.delete(oldestKey);
  }
}

function computePercentile(sortedValues: number[], percentile: number): number {
  if (sortedValues.length === 0) return 0;
  const idx = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.floor(sortedValues.length * percentile))
  );
  return Math.round(sortedValues[idx] * 10) / 10;
}

export function recordHttpSample(statusCode: number, durationMs: number): void {
  serverHttpMetrics.totalRequests += 1;
  if (statusCode >= 400 && statusCode < 500) {
    serverHttpMetrics.errors4xx += 1;
  } else if (statusCode >= 500) {
    serverHttpMetrics.errors5xx += 1;
  }
  const safeLatency =
    Number.isFinite(durationMs) && durationMs >= 0 ? Math.round(durationMs * 10) / 10 : 0;
  serverHttpMetrics.latenciesMs.push(safeLatency);
  if (serverHttpMetrics.latenciesMs.length > HTTP_LATENCY_BUFFER_LIMIT) {
    serverHttpMetrics.latenciesMs.shift();
  }
}

export function recordHttpTrafficSample(sample: {
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  ingressBytes: number;
  egressBytes: number;
  rawIp?: string | null;
  nowMs?: number;
}): void {
  const nowMs = sample.nowMs ?? Date.now();
  const safeLatency =
    Number.isFinite(sample.durationMs) && sample.durationMs >= 0
      ? Math.round(sample.durationMs * 10) / 10
      : 0;
  const safeIngress =
    Number.isFinite(sample.ingressBytes) && sample.ingressBytes > 0
      ? Math.round(sample.ingressBytes)
      : 0;
  const safeEgress =
    Number.isFinite(sample.egressBytes) && sample.egressBytes > 0
      ? Math.round(sample.egressBytes)
      : 0;
  const method = (sample.method || 'GET').toUpperCase().slice(0, 10);
  const route = normalizeApiRoutePath(sample.path || '/api');
  const maskedIp = maskIpAddress(sample.rawIp);

  recordHttpSample(sample.statusCode, safeLatency);

  trafficTotals.ingressBytesTotal += safeIngress;
  trafficTotals.egressBytesTotal += safeEgress;
  if (sample.statusCode === 429) {
    trafficTotals.errors429Total += 1;
  }

  trafficEventsRing.push({
    ts: nowMs,
    method,
    route,
    statusCode: sample.statusCode,
    durationMs: safeLatency,
    ingressBytes: safeIngress,
    egressBytes: safeEgress,
    maskedIp,
  });
  if (trafficEventsRing.length > MAX_TRAFFIC_EVENTS) {
    trafficEventsRing.shift();
  }

  const endpointKey = `${method} ${route}`;
  let acc = endpointBuckets.get(endpointKey);
  if (!acc) {
    evictOldestMapEntry(endpointBuckets, MAX_ENDPOINT_BUCKETS);
    acc = {
      method,
      route,
      requests: 0,
      errors4xx: 0,
      errors429: 0,
      errors5xx: 0,
      totalLatencyMs: 0,
      latenciesMs: [],
      ingressBytes: 0,
      egressBytes: 0,
      lastSeenMs: nowMs,
    };
    endpointBuckets.set(endpointKey, acc);
  }
  acc.requests += 1;
  if (sample.statusCode >= 400 && sample.statusCode < 500) acc.errors4xx += 1;
  if (sample.statusCode === 429) acc.errors429 += 1;
  if (sample.statusCode >= 500) acc.errors5xx += 1;
  acc.totalLatencyMs += safeLatency;
  acc.latenciesMs.push(safeLatency);
  if (acc.latenciesMs.length > 80) {
    acc.latenciesMs.shift();
  }
  acc.ingressBytes += safeIngress;
  acc.egressBytes += safeEgress;
  acc.lastSeenMs = nowMs;
}

export function trackActiveOperator(
  userId: string,
  role: 'owner' | 'admin' | 'supervisor' | 'technician',
  nowMs = Date.now()
): void {
  if (!userId) return;
  if (!activeOperatorSessions.has(userId)) {
    evictOldestMapEntry(activeOperatorSessions, MAX_OPERATOR_ENTRIES);
  }
  activeOperatorSessions.set(userId, { role, lastSeenMs: nowMs });
}

export function trackExternalCall(call: {
  provider: ExternalProviderKey;
  ok: boolean;
  latencyMs?: number;
  nowMs?: number;
}): void {
  const nowMs = call.nowMs ?? Date.now();
  const safeLatency =
    Number.isFinite(call.latencyMs) && (call.latencyMs ?? 0) >= 0
      ? Math.round((call.latencyMs ?? 0) * 10) / 10
      : 0;
  const bucket = providerTotals[call.provider];
  bucket.totalCalls += 1;
  if (!call.ok) bucket.errors += 1;
  bucket.totalLatencyMs += safeLatency;

  providerEventsRing.push({
    ts: nowMs,
    provider: call.provider,
    ok: call.ok,
    latencyMs: safeLatency,
  });
  if (providerEventsRing.length > MAX_PROVIDER_EVENTS) {
    providerEventsRing.shift();
  }
}

export function trackDbOperation(op: {
  kind: 'read' | 'write' | 'rpc';
  target: string;
  ok: boolean;
  latencyMs?: number;
  nowMs?: number;
}): void {
  const nowMs = op.nowMs ?? Date.now();
  const safeLatency =
    Number.isFinite(op.latencyMs) && (op.latencyMs ?? 0) >= 0
      ? Math.round((op.latencyMs ?? 0) * 10) / 10
      : 0;
  const safeTarget = (op.target || 'unknown').trim().slice(0, 64);

  dbTotals.totalCalls += 1;
  if (op.kind === 'read') dbTotals.reads += 1;
  else if (op.kind === 'write') dbTotals.writes += 1;
  else dbTotals.rpc += 1;
  if (!op.ok) dbTotals.errors += 1;
  dbTotals.totalLatencyMs += safeLatency;

  dbEventsRing.push({
    ts: nowMs,
    kind: op.kind,
    target: safeTarget,
    ok: op.ok,
    latencyMs: safeLatency,
  });
  if (dbEventsRing.length > MAX_DB_EVENTS) {
    dbEventsRing.shift();
  }

  const targetKey = `${op.kind}:${safeTarget}`;
  let bucket = dbTargetBuckets.get(targetKey);
  if (!bucket) {
    evictOldestMapEntry(dbTargetBuckets, MAX_DB_TARGET_BUCKETS);
    bucket = {
      target: safeTarget,
      kind: op.kind,
      calls: 0,
      errors: 0,
      lastSeenMs: nowMs,
    };
    dbTargetBuckets.set(targetKey, bucket);
  }
  bucket.calls += 1;
  if (!op.ok) bucket.errors += 1;
  bucket.lastSeenMs = nowMs;

  trackExternalCall({
    provider: 'supabase',
    ok: op.ok,
    latencyMs: safeLatency,
    nowMs,
  });
}

export function buildNetAnalyticsSnapshot(options: {
  activeClients5m: number;
  nowMs?: number;
}): NetAnalyticsSnapshot {
  const nowMs = options.nowMs ?? Date.now();
  const cutoff1m = nowMs - ONE_MINUTE_MS;
  const cutoff5m = nowMs - FIVE_MINUTES_MS;
  const cutoff15m = nowMs - FIFTEEN_MINUTES_MS;

  const uptimeSeconds = Math.max(0, Math.round((nowMs - serverStartTimeMs) / 1000));
  const mem = process.memoryUsage();
  const rssMb = Math.round((mem.rss / (1024 * 1024)) * 10) / 10;
  const heapUsedMb = Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10;
  const heapTotalMb = Math.round((mem.heapTotal / (1024 * 1024)) * 10) / 10;
  const heapLimitMb =
    Math.round((v8.getHeapStatistics().heap_size_limit / (1024 * 1024)) * 10) / 10;
  const heapUsedPercent =
    heapLimitMb > 0 ? Math.min(100, Math.round((heapUsedMb / heapLimitMb) * 100)) : 0;
  const cpuCores = Math.max(1, os.cpus().length);
  const [load1m = 0] = os.loadavg();
  const cpuLoadPercent = Math.min(100, Math.round((load1m / cpuCores) * 100));

  let requestsLast1m = 0;
  let requestsLast5m = 0;
  let ingressBytesLast5m = 0;
  let egressBytesLast5m = 0;
  let errors4xxLast5m = 0;
  let errors429Last5m = 0;
  let errors5xxLast5m = 0;
  let authDeniedLast5m = 0;

  const endpoint5mCounts = new Map<string, number>();
  const talkerMap = new Map<
    string,
    {
      requestsLast5m: number;
      errors4xxLast5m: number;
      errors429Last5m: number;
      egressBytesLast5m: number;
      routeCounts: Map<string, number>;
    }
  >();

  for (const ev of trafficEventsRing) {
    if (ev.ts >= cutoff1m) {
      requestsLast1m += 1;
    }
    if (ev.ts >= cutoff5m) {
      requestsLast5m += 1;
      ingressBytesLast5m += ev.ingressBytes;
      egressBytesLast5m += ev.egressBytes;
      if (ev.statusCode >= 400 && ev.statusCode < 500) errors4xxLast5m += 1;
      if (ev.statusCode === 429) errors429Last5m += 1;
      if (ev.statusCode >= 500) errors5xxLast5m += 1;
      if (ev.statusCode === 401 || ev.statusCode === 403) authDeniedLast5m += 1;

      const epKey = `${ev.method} ${ev.route}`;
      endpoint5mCounts.set(epKey, (endpoint5mCounts.get(epKey) ?? 0) + 1);

      let talker = talkerMap.get(ev.maskedIp);
      if (!talker) {
        talker = {
          requestsLast5m: 0,
          errors4xxLast5m: 0,
          errors429Last5m: 0,
          egressBytesLast5m: 0,
          routeCounts: new Map<string, number>(),
        };
        talkerMap.set(ev.maskedIp, talker);
      }
      talker.requestsLast5m += 1;
      if (ev.statusCode >= 400 && ev.statusCode < 500) talker.errors4xxLast5m += 1;
      if (ev.statusCode === 429) talker.errors429Last5m += 1;
      talker.egressBytesLast5m += ev.egressBytes;
      talker.routeCounts.set(ev.route, (talker.routeCounts.get(ev.route) ?? 0) + 1);
    }
  }

  const latencies = serverHttpMetrics.latenciesMs;
  const sortedLatencies = [...latencies].sort((a, b) => a - b);
  const avgLatencyMs =
    latencies.length > 0
      ? Math.round(
          (latencies.reduce((acc, v) => acc + v, 0) / latencies.length) * 10
        ) / 10
      : 0;
  const p50LatencyMs = computePercentile(sortedLatencies, 0.5);
  const p95LatencyMs = computePercentile(sortedLatencies, 0.95);

  const totalReqs = serverHttpMetrics.totalRequests;
  const totalErrors = serverHttpMetrics.errors4xx + serverHttpMetrics.errors5xx;
  const errorRatePercent =
    totalReqs > 0 ? Math.round((totalErrors / totalReqs) * 1000) / 10 : 0;

  // Active operators (5m and 15m) + prune stale (> 15m)
  let activeOperators5m = 0;
  let activeOperators15m = 0;
  const operatorsByRole = {
    owner: 0,
    admin: 0,
    supervisor: 0,
    technician: 0,
  };
  for (const [uid, info] of activeOperatorSessions.entries()) {
    if (info.lastSeenMs < cutoff15m) {
      activeOperatorSessions.delete(uid);
      continue;
    }
    activeOperators15m += 1;
    if (info.lastSeenMs >= cutoff5m) {
      activeOperators5m += 1;
      operatorsByRole[info.role] += 1;
    }
  }

  // DB Traffic window
  let dbCallsLast1m = 0;
  let dbCallsLast5m = 0;
  for (const ev of dbEventsRing) {
    if (ev.ts >= cutoff1m) dbCallsLast1m += 1;
    if (ev.ts >= cutoff5m) dbCallsLast5m += 1;
  }
  const dbErrorRatePercent =
    dbTotals.totalCalls > 0
      ? Math.round((dbTotals.errors / dbTotals.totalCalls) * 1000) / 10
      : 0;
  const dbAvgLatencyMs =
    dbTotals.totalCalls > 0
      ? Math.round((dbTotals.totalLatencyMs / dbTotals.totalCalls) * 10) / 10
      : 0;
  const topDbTargets = [...dbTargetBuckets.values()]
    .sort((a, b) => b.calls - a.calls)
    .slice(0, 8)
    .map((item) => ({
      target: item.target,
      kind: item.kind,
      calls: item.calls,
      errors: item.errors,
    }));

  // External providers
  const provider5mCounts: Record<ExternalProviderKey, number> = {
    supabase: 0,
    gemini: 0,
    stripe: 0,
    paypal: 0,
    resend: 0,
  };
  for (const ev of providerEventsRing) {
    if (ev.ts >= cutoff5m) {
      provider5mCounts[ev.provider] += 1;
    }
  }
  const externalProviders: NetAnalyticsProviderStat[] = (
    Object.keys(PROVIDER_LABELS) as ExternalProviderKey[]
  ).map((key) => {
    const acc = providerTotals[key];
    return {
      provider: key,
      label: PROVIDER_LABELS[key],
      totalCalls: acc.totalCalls,
      callsLast5m: provider5mCounts[key],
      errors: acc.errors,
      errorRatePercent:
        acc.totalCalls > 0
          ? Math.round((acc.errors / acc.totalCalls) * 1000) / 10
          : 0,
      avgLatencyMs:
        acc.totalCalls > 0
          ? Math.round((acc.totalLatencyMs / acc.totalCalls) * 10) / 10
          : 0,
    };
  });

  // Top endpoints
  const topEndpoints: NetAnalyticsEndpointStat[] = [...endpointBuckets.entries()]
    .map(([key, acc]) => {
      const sortedEp = [...acc.latenciesMs].sort((a, b) => a - b);
      return {
        method: acc.method,
        route: acc.route,
        requests: acc.requests,
        requestsLast5m: endpoint5mCounts.get(key) ?? 0,
        errors4xx: acc.errors4xx,
        errors429: acc.errors429,
        errors5xx: acc.errors5xx,
        avgLatencyMs:
          acc.requests > 0
            ? Math.round((acc.totalLatencyMs / acc.requests) * 10) / 10
            : 0,
        p95LatencyMs: computePercentile(sortedEp, 0.95),
        ingressBytes: acc.ingressBytes,
        egressBytes: acc.egressBytes,
      };
    })
    .sort((a, b) => b.requestsLast5m - a.requestsLast5m || b.requests - a.requests)
    .slice(0, 12);

  // Top talkers (masked IPs only, zero PII)
  const topTalkers: NetAnalyticsTopTalker[] = [...talkerMap.entries()]
    .map(([maskedIp, data]) => {
      let topRoute = '/api';
      let topRouteCount = 0;
      for (const [r, count] of data.routeCounts.entries()) {
        if (count > topRouteCount) {
          topRouteCount = count;
          topRoute = r;
        }
      }
      return {
        maskedIp,
        requestsLast5m: data.requestsLast5m,
        errors4xxLast5m: data.errors4xxLast5m,
        errors429Last5m: data.errors429Last5m,
        egressBytesLast5m: data.egressBytesLast5m,
        topRoute,
      };
    })
    .sort((a, b) => b.requestsLast5m - a.requestsLast5m)
    .slice(0, 8);

  const baseSnapshot = {
    success: true as const,
    collectedAt: new Date(nowMs).toISOString(),
    zeroDbQueriesGuaranteed: true as const,
    runtime: {
      uptimeSeconds,
      uptimeFormatted: formatServerUptime(uptimeSeconds),
      cpuCores,
      cpuLoadPercent,
      rssMb,
      heapUsedMb,
      heapTotalMb,
      heapLimitMb,
      heapUsedPercent,
    },
    traffic: {
      totalRequests: totalReqs,
      requestsLast1m,
      requestsLast5m,
      rpm1m: requestsLast1m,
      rpm5m: Math.round((requestsLast5m / 5) * 10) / 10,
      ingressBytesTotal: trafficTotals.ingressBytesTotal,
      egressBytesTotal: trafficTotals.egressBytesTotal,
      ingressBytesLast5m,
      egressBytesLast5m,
      errors4xxTotal: serverHttpMetrics.errors4xx,
      errors429Total: trafficTotals.errors429Total,
      errors5xxTotal: serverHttpMetrics.errors5xx,
      errors4xxLast5m,
      errors429Last5m,
      errors5xxLast5m,
      authDeniedLast5m,
      errorRatePercent,
      p50LatencyMs,
      p95LatencyMs,
      avgLatencyMs,
    },
    activeUsers: {
      activeClients5m: Math.max(0, Math.floor(options.activeClients5m)),
      activeOperators5m,
      activeOperators15m,
      operatorsByRole,
    },
    dbTraffic: {
      totalCalls: dbTotals.totalCalls,
      callsLast1m: dbCallsLast1m,
      callsLast5m: dbCallsLast5m,
      callsPerMinute: Math.max(
        dbCallsLast1m,
        Math.round((dbCallsLast5m / 5) * 10) / 10
      ),
      reads: dbTotals.reads,
      writes: dbTotals.writes,
      rpc: dbTotals.rpc,
      errors: dbTotals.errors,
      errorRatePercent: dbErrorRatePercent,
      avgLatencyMs: dbAvgLatencyMs,
      topTargets: topDbTargets,
    },
    externalProviders,
    topEndpoints,
    topTalkers,
  };

  const evaluated = evaluateScalingAndSecurityAlerts(baseSnapshot);

  return {
    ...baseSnapshot,
    healthStatus: evaluated.healthStatus,
    healthScore: evaluated.healthScore,
    alerts: evaluated.alerts,
  };
}

export function formatServerUptime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m ${secs}s`;
  return `${mins}m ${secs}s`;
}

export function pushServerTelemetry(
  event: Omit<ServerTelemetryEvent, 'id' | 'createdAt'>
): void {
  serverTelemetryMetrics.totalRequestsTracked += 1;
  const full: ServerTelemetryEvent = {
    ...event,
    id: randomUUID(),
    createdAt: new Date().toISOString(),
  };
  serverTelemetryEvents.unshift(full);
  if (serverTelemetryEvents.length > 100) {
    serverTelemetryEvents.length = 100;
  }
}
