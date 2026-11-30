import { randomUUID } from 'node:crypto';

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
