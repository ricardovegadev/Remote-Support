import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateScalingAndSecurityAlerts,
  formatBytesCompact,
  maskIpAddress,
  normalizeApiRoutePath,
  type NetAnalyticsAlertInput,
} from './netAnalyticsLogic.ts';

function buildHealthyBaseSnapshot(
  overrides: Partial<NetAnalyticsAlertInput> = {}
): NetAnalyticsAlertInput {
  return {
    collectedAt: '2026-12-01T12:00:00.000Z',
    zeroDbQueriesGuaranteed: true,
    runtime: {
      uptimeSeconds: 3600,
      uptimeFormatted: '1h 0m 0s',
      cpuCores: 2,
      cpuLoadPercent: 22,
      rssMb: 180,
      heapUsedMb: 95,
      heapTotalMb: 200,
      heapLimitMb: 2048,
      heapUsedPercent: 5,
    },
    traffic: {
      totalRequests: 420,
      requestsLast1m: 12,
      requestsLast5m: 55,
      rpm1m: 12,
      rpm5m: 11,
      ingressBytesTotal: 150_000,
      egressBytesTotal: 1_200_000,
      ingressBytesLast5m: 20_000,
      egressBytesLast5m: 240_000,
      errors4xxTotal: 2,
      errors429Total: 0,
      errors5xxTotal: 0,
      errors4xxLast5m: 0,
      errors429Last5m: 0,
      errors5xxLast5m: 0,
      authDeniedLast5m: 0,
      errorRatePercent: 0.5,
      p50LatencyMs: 42,
      p95LatencyMs: 185,
      avgLatencyMs: 65,
    },
    activeUsers: {
      activeClients5m: 4,
      activeOperators5m: 2,
      activeOperators15m: 3,
      operatorsByRole: {
        owner: 1,
        admin: 0,
        supervisor: 0,
        technician: 1,
      },
    },
    dbTraffic: {
      totalCalls: 120,
      callsLast1m: 8,
      callsLast5m: 35,
      callsPerMinute: 7,
      reads: 90,
      writes: 20,
      rpc: 10,
      errors: 0,
      errorRatePercent: 0,
      avgLatencyMs: 38,
      topTargets: [],
    },
    externalProviders: [
      {
        provider: 'supabase',
        label: 'Supabase',
        totalCalls: 120,
        callsLast5m: 35,
        errors: 0,
        errorRatePercent: 0,
        avgLatencyMs: 38,
      },
    ],
    topEndpoints: [],
    topTalkers: [],
    ...overrides,
  };
}

test('normalizeApiRoutePath strips query strings and redacts dynamic IDs, UUIDs, ticket codes, and tokens', () => {
  assert.equal(
    normalizeApiRoutePath('/api/tickets/RS-4821/claim?source=pool'),
    '/api/tickets/:code/claim'
  );
  assert.equal(
    normalizeApiRoutePath(
      '/api/admin/members/550e8400-e29b-41d4-a716-446655440000/status'
    ),
    '/api/admin/members/:uuid/status'
  );
  assert.equal(
    normalizeApiRoutePath('/api/invoices/98412/download/'),
    '/api/invoices/:id/download'
  );
  assert.equal(
    normalizeApiRoutePath(
      '/api/invitations/aBcDeFgHiJkLmNoPqRsTuVwXyZ123456/accept'
    ),
    '/api/invitations/:token/accept'
  );
  assert.equal(
    normalizeApiRoutePath('/api/auth/eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc.def'),
    '/api/auth/:token'
  );
  assert.ok(
    normalizeApiRoutePath(`/api/${'segment/'.repeat(40)}`).length <= 160
  );
});

test('maskIpAddress masks IPv4, IPv4:port, IPv4-mapped IPv6, and IPv6 without exposing full addresses', () => {
  assert.equal(maskIpAddress('190.85.12.44'), '190.85.12.xxx');
  assert.equal(maskIpAddress('190.85.12.44:54321'), '190.85.12.xxx');
  assert.equal(maskIpAddress('::ffff:10.0.4.99'), '10.0.4.xxx');
  assert.equal(
    maskIpAddress('2001:0db8:85a3:0000:0000:8a2e:0370:7334'),
    '2001:0db8::xxxx'
  );
  assert.equal(maskIpAddress('192.168.1.50, 10.0.0.1'), '192.168.1.xxx');
  assert.equal(maskIpAddress('not:a:valid:ipv6:addr!'), 'unknown');
  assert.equal(maskIpAddress(''), 'unknown');
  assert.equal(maskIpAddress(null), 'unknown');
});

test('formatBytesCompact formats bytes across B, KB, MB, and GB', () => {
  assert.equal(formatBytesCompact(0), '0 B');
  assert.equal(formatBytesCompact(512), '512 B');
  assert.equal(formatBytesCompact(2048), '2.0 KB');
  assert.equal(formatBytesCompact(5 * 1024 * 1024), '5.00 MB');
  assert.equal(formatBytesCompact(2 * 1024 * 1024 * 1024), '2.00 GB');
});

test('evaluateScalingAndSecurityAlerts returns healthy score 100 and info baseline when all metrics are nominal', () => {
  const result = evaluateScalingAndSecurityAlerts(buildHealthyBaseSnapshot());
  assert.equal(result.healthStatus, 'healthy');
  assert.equal(result.healthScore, 100);
  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].severity, 'info');
  assert.equal(result.alerts[0].id, 'system_all_clear');
});

test('evaluateScalingAndSecurityAlerts detects critical security spikes and orders critical before warning', () => {
  const base = buildHealthyBaseSnapshot();
  const snapshot = buildHealthyBaseSnapshot({
    traffic: {
      ...base.traffic,
      errors429Last5m: 34,
      authDeniedLast5m: 14,
      p95LatencyMs: 950,
    },
    topTalkers: [
      {
        maskedIp: '181.50.12.xxx',
        requestsLast5m: 175,
        errors4xxLast5m: 20,
        errors429Last5m: 34,
        egressBytesLast5m: 800_000,
        topRoute: '/api/tickets/public-create',
      },
    ],
  });

  const result = evaluateScalingAndSecurityAlerts(snapshot);
  assert.equal(result.healthStatus, 'critical');
  assert.ok(result.healthScore < 50);
  assert.equal(result.alerts[0].severity, 'critical');
  assert.ok(result.alerts.some((a) => a.id === 'security_rate_limit_critical'));
  assert.ok(result.alerts.some((a) => a.id === 'security_top_talker_critical'));
  assert.ok(result.alerts.some((a) => a.id === 'security_rbac_abuse_warning'));
  assert.ok(result.alerts.some((a) => a.id === 'scaling_latency_warning'));
});

test('evaluateScalingAndSecurityAlerts detects Supabase pressure, server scaling pressure, and degraded external provider', () => {
  const base = buildHealthyBaseSnapshot();
  const snapshot = buildHealthyBaseSnapshot({
    runtime: {
      ...base.runtime,
      cpuLoadPercent: 82,
      heapUsedPercent: 92,
      heapUsedMb: 460,
    },
    traffic: {
      ...base.traffic,
      errors5xxLast5m: 4,
      egressBytesLast5m: 32 * 1024 * 1024,
    },
    dbTraffic: {
      ...base.dbTraffic,
      totalCalls: 400,
      callsPerMinute: 275,
      errors: 28,
      errorRatePercent: 7,
    },
    externalProviders: [
      {
        provider: 'gemini',
        label: 'Google AI (Gemini)',
        totalCalls: 10,
        callsLast5m: 6,
        errors: 4,
        errorRatePercent: 40,
        avgLatencyMs: 2100,
      },
    ],
  });

  const result = evaluateScalingAndSecurityAlerts(snapshot);
  assert.equal(result.healthStatus, 'critical');
  assert.ok(result.alerts.some((a) => a.id === 'db_supabase_rpm_critical'));
  assert.ok(result.alerts.some((a) => a.id === 'db_supabase_errors_warning'));
  assert.ok(result.alerts.some((a) => a.id === 'scaling_memory_critical'));
  assert.ok(result.alerts.some((a) => a.id === 'scaling_cpu_warning'));
  assert.ok(result.alerts.some((a) => a.id === 'scaling_5xx_warning'));
  assert.ok(result.alerts.some((a) => a.id === 'scaling_egress_warning'));
  assert.ok(result.alerts.some((a) => a.id === 'provider_degraded_gemini'));
});

test('evaluateScalingAndSecurityAlerts does not fire false-positive OOM alert for small dynamic heaps (< 256 MB)', () => {
  const base = buildHealthyBaseSnapshot();
  const snapshot = buildHealthyBaseSnapshot({
    runtime: {
      ...base.runtime,
      heapUsedMb: 79.6,
      heapTotalMb: 82,
      heapLimitMb: 4096,
      heapUsedPercent: 97,
    },
  });

  const result = evaluateScalingAndSecurityAlerts(snapshot);
  assert.equal(result.healthStatus, 'healthy');
  assert.ok(!result.alerts.some((a) => a.id.startsWith('scaling_memory_')));
});

test('evaluateScalingAndSecurityAlerts does not fire latency p95 alert when totalRequests < 20 (cold start)', () => {
  const base = buildHealthyBaseSnapshot();
  const snapshot = buildHealthyBaseSnapshot({
    traffic: {
      ...base.traffic,
      totalRequests: 14,
      p95LatencyMs: 967.4,
    },
  });

  const result = evaluateScalingAndSecurityAlerts(snapshot);
  assert.equal(result.healthStatus, 'healthy');
  assert.ok(!result.alerts.some((a) => a.id.startsWith('scaling_latency_')));
});
