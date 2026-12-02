import type {
  NetAnalyticsAlert,
  NetAnalyticsSnapshot,
} from '../types/support.ts';

const UUID_SEGMENT_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TICKET_CODE_SEGMENT_RE = /^(RS|TKT)-[A-Z0-9]{3,16}$/i;
const NUMERIC_SEGMENT_RE = /^\d+$/;
const LONG_TOKEN_SEGMENT_RE = /^[A-Za-z0-9_.-]{24,}$/;
const IPV6_HEXTET_RE = /^[0-9a-f]{1,4}$/i;
const MAX_NORMALIZED_ROUTE_LENGTH = 160;

export function normalizeApiRoutePath(rawPath: string): string {
  const withoutQuery = (rawPath || '/').split('?')[0].split('#')[0].trim();
  if (!withoutQuery) return '/';

  const collapsed = withoutQuery.replace(/\/{2,}/g, '/');
  const segments = collapsed.split('/').map((segment) => {
    if (!segment) return '';
    if (UUID_SEGMENT_RE.test(segment)) return ':uuid';
    if (TICKET_CODE_SEGMENT_RE.test(segment)) return ':code';
    if (NUMERIC_SEGMENT_RE.test(segment)) return ':id';
    if (LONG_TOKEN_SEGMENT_RE.test(segment)) return ':token';
    return segment;
  });

  const normalized = segments.join('/') || '/';
  const trimmed =
    normalized.length > 1 && normalized.endsWith('/')
      ? normalized.slice(0, -1)
      : normalized;
  return trimmed.slice(0, MAX_NORMALIZED_ROUTE_LENGTH);
}

export function maskIpAddress(rawIp: string | null | undefined): string {
  const cleaned = (rawIp ?? '').trim().split(',')[0].trim();
  if (!cleaned) return 'unknown';

  // Strip IPv4-mapped IPv6 prefix ::ffff:1.2.3.4 or bracketed [::1]
  let candidate = cleaned.toLowerCase().startsWith('::ffff:')
    ? cleaned.slice(7)
    : cleaned;

  // Strip optional :port from IPv4:port (e.g. 190.85.12.44:54321)
  const ipv4WithPortMatch = /^(\d{1,3}(?:\.\d{1,3}){3}):\d{1,5}$/.exec(candidate);
  if (ipv4WithPortMatch) {
    candidate = ipv4WithPortMatch[1];
  }

  const ipv4Parts = candidate.split('.');
  if (
    ipv4Parts.length === 4 &&
    ipv4Parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
  ) {
    return `${ipv4Parts[0]}.${ipv4Parts[1]}.${ipv4Parts[2]}.xxx`;
  }

  if (cleaned.includes(':')) {
    const rawParts = cleaned.replace(/^\[|\]$/g, '').split(':');
    const nonEmptyParts = rawParts.filter((part) => part.length > 0);
    if (nonEmptyParts.length === 0) return '::xxxx';
    if (!nonEmptyParts.every((part) => IPV6_HEXTET_RE.test(part))) {
      return 'unknown';
    }
    const prefix = nonEmptyParts.slice(0, 2).join(':');
    return `${prefix}::xxxx`;
  }

  return 'unknown';
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export type NetAnalyticsAlertInput = Omit<
  NetAnalyticsSnapshot,
  'alerts' | 'healthScore' | 'healthStatus'
>;

const SEVERITY_ORDER: Record<NetAnalyticsAlert['severity'], number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

const MB = 1024 * 1024;

export function evaluateScalingAndSecurityAlerts(
  snapshot: NetAnalyticsAlertInput
): {
  alerts: NetAnalyticsAlert[];
  healthScore: number;
  healthStatus: 'healthy' | 'warning' | 'critical';
} {
  const alerts: NetAnalyticsAlert[] = [];

  // 1. Security: Rate Limit (429) spikes
  if (snapshot.traffic.errors429Last5m >= 30) {
    alerts.push({
      id: 'security_rate_limit_critical',
      category: 'security',
      severity: 'critical',
      title: 'Tormenta de peticiones bloqueadas (HTTP 429)',
      detail:
        'El rate limiter está rechazando un volumen crítico de solicitudes en los últimos 5 minutos.',
      metricValue: `${snapshot.traffic.errors429Last5m} req/5m`,
      threshold: '>= 30 req/5m',
      recommendedAction:
        'Activa reglas WAF/Cloud Armor en el borde para bloquear origen abusivo y revisa la tabla de Top IPs enmascaradas.',
    });
  } else if (snapshot.traffic.errors429Last5m >= 10) {
    alerts.push({
      id: 'security_rate_limit_warning',
      category: 'security',
      severity: 'warning',
      title: 'Incremento de bloqueos por rate limit (HTTP 429)',
      detail:
        'Se detectan reintentos agresivos o posible scraping contra endpoints protegidos.',
      metricValue: `${snapshot.traffic.errors429Last5m} req/5m`,
      threshold: '>= 10 req/5m',
      recommendedAction:
        'Verifica si proviene de un loop en el frontend o de una IP externa repetitiva.',
    });
  }

  // 2. Security: Auth / RBAC denials (401/403)
  if (snapshot.traffic.authDeniedLast5m >= 25) {
    alerts.push({
      id: 'security_rbac_abuse_critical',
      category: 'security',
      severity: 'critical',
      title: 'Ráfaga de accesos denegados (401/403)',
      detail:
        'Múltiples intentos fallidos de autenticación o escalación de privilegios en los últimos 5 minutos.',
      metricValue: `${snapshot.traffic.authDeniedLast5m} intentos/5m`,
      threshold: '>= 25 intentos/5m',
      recommendedAction:
        'Audita los eventos RBAC recientes, rota tokens comprometidos si aplica y endurece el rate-limit en rutas /api/admin.',
    });
  } else if (snapshot.traffic.authDeniedLast5m >= 10) {
    alerts.push({
      id: 'security_rbac_abuse_warning',
      category: 'security',
      severity: 'warning',
      title: 'Accesos no autorizados elevados (401/403)',
      detail:
        'Se registran rechazos frecuentes de sesión o permisos de operador.',
      metricValue: `${snapshot.traffic.authDeniedLast5m} intentos/5m`,
      threshold: '>= 10 intentos/5m',
      recommendedAction:
        'Confirma si hay sesiones expiradas reintentando en bucle o sondeos externos.',
    });
  }

  // 3. Security: Single IP flood
  const loudestTalker = snapshot.topTalkers[0];
  if (loudestTalker && loudestTalker.requestsLast5m >= 150) {
    alerts.push({
      id: 'security_top_talker_critical',
      category: 'security',
      severity: 'critical',
      title: `Origen con tráfico anómalo (${loudestTalker.maskedIp})`,
      detail: `Un solo origen concentra ${loudestTalker.requestsLast5m} peticiones en 5 min (ruta principal: ${loudestTalker.topRoute}).`,
      metricValue: `${loudestTalker.requestsLast5m} req/5m`,
      threshold: '>= 150 req/5m',
      recommendedAction:
        'Valida si corresponde a una oficina corporativa legítima o aplica bloqueo temporal en Cloud Run / WAF.',
    });
  } else if (loudestTalker && loudestTalker.requestsLast5m >= 60) {
    alerts.push({
      id: 'security_top_talker_warning',
      category: 'security',
      severity: 'warning',
      title: `Alto volumen desde un origen (${loudestTalker.maskedIp})`,
      detail: `Concentración de tráfico sobre ${loudestTalker.topRoute} en ventana de 5 minutos.`,
      metricValue: `${loudestTalker.requestsLast5m} req/5m`,
      threshold: '>= 60 req/5m',
      recommendedAction:
        'Monitorea la ruta afectada y confirma que el polling cliente respete el intervalo mínimo de 60s.',
    });
  }

  // 4. Database / Supabase pressure
  if (snapshot.dbTraffic.callsPerMinute >= 250) {
    alerts.push({
      id: 'db_supabase_rpm_critical',
      category: 'database',
      severity: 'critical',
      title: 'Presión crítica de consultas hacia Supabase',
      detail:
        'El BFF está enviando un volumen sostenido muy alto de operaciones hacia la base de datos.',
      metricValue: `${snapshot.dbTraffic.callsPerMinute} ops/min`,
      threshold: '>= 250 ops/min',
      recommendedAction:
        'Revisa el Top de tablas/RPC, activa caché TTL en lecturas repetitivas y evalúa subir el tier de cómputo en Supabase.',
    });
  } else if (snapshot.dbTraffic.callsPerMinute >= 120) {
    alerts.push({
      id: 'db_supabase_rpm_warning',
      category: 'database',
      severity: 'warning',
      title: 'Consumo elevado de operaciones hacia Supabase',
      detail:
        'El ritmo de lecturas/escrituras hacia Supabase está por encima de la línea base recomendada.',
      metricValue: `${snapshot.dbTraffic.callsPerMinute} ops/min`,
      threshold: '>= 120 ops/min',
      recommendedAction:
        'Audita qué endpoints disparan múltiples queries por petición y reduce payloads o frecuencia de refresco.',
    });
  }

  if (
    snapshot.dbTraffic.totalCalls >= 5 &&
    snapshot.dbTraffic.errorRatePercent >= 15
  ) {
    alerts.push({
      id: 'db_supabase_errors_critical',
      category: 'database',
      severity: 'critical',
      title: 'Tasa crítica de errores en Supabase',
      detail:
        'Un porcentaje alto de consultas o RPC hacia Supabase están fallando.',
      metricValue: `${snapshot.dbTraffic.errorRatePercent}%`,
      threshold: '>= 15%',
      recommendedAction:
        'Revisa límites de conexiones (PgBouncer), políticas RLS y estado del proyecto en Supabase Dashboard.',
    });
  } else if (
    snapshot.dbTraffic.totalCalls >= 5 &&
    snapshot.dbTraffic.errorRatePercent >= 5
  ) {
    alerts.push({
      id: 'db_supabase_errors_warning',
      category: 'database',
      severity: 'warning',
      title: 'Errores elevados en consultas a Supabase',
      detail:
        'Se detectan fallos intermitentes en lecturas, escrituras o RPC de base de datos.',
      metricValue: `${snapshot.dbTraffic.errorRatePercent}%`,
      threshold: '>= 5%',
      recommendedAction:
        'Inspecciona los objetivos con más fallos en la sección de Presión DB y verifica timeouts.',
    });
  }

  // 5. Scaling: HTTP 5xx errors
  if (snapshot.traffic.errors5xxLast5m >= 10) {
    alerts.push({
      id: 'scaling_5xx_critical',
      category: 'scaling',
      severity: 'critical',
      title: 'Errores críticos de servidor (HTTP 5xx)',
      detail:
        'El backend Express está devolviendo múltiples respuestas 5xx en los últimos 5 minutos.',
      metricValue: `${snapshot.traffic.errors5xxLast5m} errores/5m`,
      threshold: '>= 10 errores/5m',
      recommendedAction:
        'Inspecciona logs de Cloud Run de inmediato, verifica saturación de instancias o despliega rollback si es tras un release.',
    });
  } else if (snapshot.traffic.errors5xxLast5m >= 3) {
    alerts.push({
      id: 'scaling_5xx_warning',
      category: 'scaling',
      severity: 'warning',
      title: 'Errores de servidor detectados (HTTP 5xx)',
      detail:
        'Existen fallos internos en rutas del BFF durante los últimos 5 minutos.',
      metricValue: `${snapshot.traffic.errors5xxLast5m} errores/5m`,
      threshold: '>= 3 errores/5m',
      recommendedAction:
        'Identifica el endpoint con 5xx en Top Endpoints y revisa dependencias externas.',
    });
  }

  // 6. Scaling: Latency p95 (require >= 20 requests to avoid single cold-start false alarms)
  if (snapshot.traffic.totalRequests >= 20 && snapshot.traffic.p95LatencyMs >= 1800) {
    alerts.push({
      id: 'scaling_latency_critical',
      category: 'scaling',
      severity: 'critical',
      title: 'Latencia p95 crítica en el BFF',
      detail:
        'El percentil 95 de respuesta supera el umbral aceptable para sesiones de soporte en vivo.',
      metricValue: `${snapshot.traffic.p95LatencyMs} ms`,
      threshold: '>= 1800 ms',
      recommendedAction:
        'Escala instancias mínimas/máximas en Cloud Run, revisa concurrencia por contenedor y optimiza los endpoints más lentos.',
    });
  } else if (snapshot.traffic.totalRequests >= 20 && snapshot.traffic.p95LatencyMs >= 800) {
    alerts.push({
      id: 'scaling_latency_warning',
      category: 'scaling',
      severity: 'warning',
      title: 'Latencia p95 elevada en el BFF',
      detail:
        'Las respuestas más lentas comienzan a degradar la experiencia de clientes y operadores.',
      metricValue: `${snapshot.traffic.p95LatencyMs} ms`,
      threshold: '>= 800 ms',
      recommendedAction:
        'Revisa el Top Endpoints ordenados por p95 y comprueba si corresponde a llamadas a IA o DB.',
    });
  }

  // 7. Scaling: Memory & CPU (require >= 256 MB heapUsed to avoid false positives on small dynamic heaps)
  if (snapshot.runtime.heapUsedPercent >= 90 && snapshot.runtime.heapUsedMb >= 256) {
    alerts.push({
      id: 'scaling_memory_critical',
      category: 'scaling',
      severity: 'critical',
      title: 'Saturación de memoria Heap Node.js',
      detail:
        'El uso del heap se acerca al límite máximo configurado en V8 y puede provocar reinicios OOM.',
      metricValue: `${snapshot.runtime.heapUsedPercent}% (${snapshot.runtime.heapUsedMb} MB)`,
      threshold: '>= 90%',
      recommendedAction:
        'Incrementa la memoria asignada del servicio en Cloud Run (p. ej. 1 GiB -> 2 GiB) y verifica buffers en memoria.',
    });
  } else if (snapshot.runtime.heapUsedPercent >= 78 && snapshot.runtime.heapUsedMb >= 256) {
    alerts.push({
      id: 'scaling_memory_warning',
      category: 'scaling',
      severity: 'warning',
      title: 'Uso alto de memoria Heap Node.js',
      detail:
        'La presión de memoria respecto al límite V8 está subiendo sostenidamente.',
      metricValue: `${snapshot.runtime.heapUsedPercent}% (${snapshot.runtime.heapUsedMb} MB)`,
      threshold: '>= 78%',
      recommendedAction:
        'Planifica aumento vertical de RAM o reduce concurrencia máxima por instancia.',
    });
  }

  if (snapshot.runtime.cpuLoadPercent >= 90) {
    alerts.push({
      id: 'scaling_cpu_critical',
      category: 'scaling',
      severity: 'critical',
      title: 'CPU saturada en el servidor',
      detail:
        'La carga de CPU supera el 90% de los núcleos disponibles.',
      metricValue: `${snapshot.runtime.cpuLoadPercent}%`,
      threshold: '>= 90%',
      recommendedAction:
        'Sube vCPU por instancia o reduce max-concurrency para disparar escalado horizontal antes.',
    });
  } else if (snapshot.runtime.cpuLoadPercent >= 75) {
    alerts.push({
      id: 'scaling_cpu_warning',
      category: 'scaling',
      severity: 'warning',
      title: 'Carga de CPU elevada',
      detail:
        'El servidor está trabajando cerca de su capacidad de cómputo nominal.',
      metricValue: `${snapshot.runtime.cpuLoadPercent}%`,
      threshold: '>= 75%',
      recommendedAction:
        'Monitorea tendencia de RPM y prepara escalado horizontal del backend.',
    });
  }

  // 8. Scaling: High Egress bandwidth
  if (snapshot.traffic.egressBytesLast5m >= 100 * MB) {
    alerts.push({
      id: 'scaling_egress_critical',
      category: 'scaling',
      severity: 'critical',
      title: 'Consumo crítico de tráfico saliente (Egress)',
      detail:
        'El volumen de datos transferidos hacia clientes en 5 minutos es excesivo y puede disparar costos de red.',
      metricValue: `${formatBytesCompact(snapshot.traffic.egressBytesLast5m)}/5m`,
      threshold: '>= 100 MB/5m',
      recommendedAction:
        'Audita endpoints con mayor Egress, aplica paginación estricta y compresión HTTP/CDN.',
    });
  } else if (snapshot.traffic.egressBytesLast5m >= 25 * MB) {
    alerts.push({
      id: 'scaling_egress_warning',
      category: 'scaling',
      severity: 'warning',
      title: 'Tráfico saliente elevado (Egress)',
      detail:
        'El volumen de salida de los últimos 5 minutos supera la línea base habitual.',
      metricValue: `${formatBytesCompact(snapshot.traffic.egressBytesLast5m)}/5m`,
      threshold: '>= 25 MB/5m',
      recommendedAction:
        'Verifica payloads grandes en Top Endpoints y asegura proyecciones de columnas mínimas.',
    });
  }

  // 9. External Providers health
  for (const provider of snapshot.externalProviders) {
    if (provider.totalCalls >= 3 && provider.errorRatePercent >= 20) {
      alerts.push({
        id: `provider_degraded_${provider.provider}`,
        category: 'providers',
        severity: provider.errorRatePercent >= 50 ? 'critical' : 'warning',
        title: `Degradación en proveedor externo (${provider.label})`,
        detail: `${provider.errors} de ${provider.totalCalls} llamadas recientes a ${provider.label} fallaron.`,
        metricValue: `${provider.errorRatePercent}% fallos`,
        threshold: '>= 20%',
        recommendedAction:
          'Verifica cuotas, llaves API y página de estado del proveedor; confirma que los fallbacks sigan operando.',
      });
    }
  }

  alerts.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  const criticalCount = alerts.filter((a) => a.severity === 'critical').length;
  const warningCount = alerts.filter((a) => a.severity === 'warning').length;

  const healthScore = Math.max(
    0,
    Math.min(100, 100 - criticalCount * 28 - warningCount * 12)
  );
  const healthStatus: 'healthy' | 'warning' | 'critical' =
    criticalCount > 0 ? 'critical' : warningCount > 0 ? 'warning' : 'healthy';

  if (alerts.length === 0) {
    alerts.push({
      id: 'system_all_clear',
      category: 'scaling',
      severity: 'info',
      title: 'Operación dentro de parámetros saludables',
      detail:
        'Tráfico entrante/saliente, presión sobre Supabase, seguridad y recursos del servidor están bajo control.',
      metricValue: `Score ${healthScore}/100`,
      threshold: 'Sin umbrales excedidos',
      recommendedAction:
        'No se requiere escalado inmediato. Mantén el monitoreo periódico sin polling agresivo.',
    });
  }

  return { alerts, healthScore, healthStatus };
}
