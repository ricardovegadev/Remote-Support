import type {
  AiAgentConfig,
  AiInteractionRecord,
  AnalyticsDateRange,
  AuditLogEntry,
  ChargebackEvidencePackage,
  CommissionRuleRecord,
  MemberTierType,
  OrganizationMember,
  PaymentGateway,
  PolicyInfractionRecord,
  RemoteSessionRecord,
  ServicePlanRecord,
  SpecialistRankingBadge,
  SupportTicket,
  TechnicianPayoutRecord,
  TechnicianRankingEntry,
  TechnicianSanctionAlert,
  TicketMessage,
  UserAccountProfile,
} from '../types/support';
import type { BehaviorAnalyticsSummary } from './analyticsTracker';
import { estimateGatewayFeeUsd, getServiceTierPriceUsd } from './ticketLogic';
import { PRICING_CONFIG, getSpecialistCommissionPercent } from '../config/pricing';

export const DEFAULT_ADMIN_ORG_ID = '00000000-0000-4000-8000-000000000001';

function roundUsdCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Catálogo inicial sincronizado con PRICING_CONFIG:
 * Sesión 30 min ($25), Sesión 50 min ($40), Sesión 60 min ($50),
 * más planes Pyme/SaaS en standby y add-on.
 */
export const DEFAULT_SERVICE_PLANS: ServicePlanRecord[] = [
  {
    id: '20000000-0000-4000-8000-000000000001',
    organization_id: DEFAULT_ADMIN_ORG_ID,
    slug: 'session-30',
    name: PRICING_CONFIG.plans.session_30.label.es,
    plan_group: 'one_time',
    regular_price_usd: PRICING_CONFIG.plans.session_30.priceUsd,
    promo_price_usd: PRICING_CONFIG.plans.session_30.priceUsd,
    sla_minutes: PRICING_CONFIG.plans.session_30.durationMinutes,
    tier_min_volume: 1,
    tier_max_volume: null,
    features: [
      'Resolución de 1 incidencia puntual (hasta 30 min)',
      'Conexión remota cifrada TLS 1.3',
      'Garantía de resolución 48 h',
    ],
    is_featured: false,
    is_active: true,
    updated_at: '2026-11-29T00:00:00.000Z',
  },
  {
    id: '20000000-0000-4000-8000-000000000002',
    organization_id: DEFAULT_ADMIN_ORG_ID,
    slug: 'session-50',
    name: PRICING_CONFIG.plans.session_50.label.es,
    plan_group: 'one_time',
    regular_price_usd: PRICING_CONFIG.plans.session_50.priceUsd,
    promo_price_usd: PRICING_CONFIG.plans.session_50.priceUsd,
    sla_minutes: PRICING_CONFIG.plans.session_50.durationMinutes,
    tier_min_volume: 1,
    tier_max_volume: null,
    features: [
      'Aceleración profunda del sistema operativo',
      'Limpieza de malware y procesos residentes',
      'Verificación de actualizaciones críticas',
    ],
    is_featured: true,
    is_active: true,
    updated_at: '2026-11-29T00:00:00.000Z',
  },
  {
    id: '20000000-0000-4000-8000-000000000003',
    organization_id: DEFAULT_ADMIN_ORG_ID,
    slug: 'session-60',
    name: PRICING_CONFIG.plans.session_60.label.es,
    plan_group: 'one_time',
    regular_price_usd: PRICING_CONFIG.plans.session_60.priceUsd,
    promo_price_usd: PRICING_CONFIG.plans.session_60.priceUsd,
    sla_minutes: PRICING_CONFIG.plans.session_60.durationMinutes,
    tier_min_volume: 1,
    tier_max_volume: null,
    features: [
      'Diagnóstico de pantalla azul (BSOD) y redes',
      'Configuración avanzada de VPN corporativa',
      'Recuperación de archivos e informe técnico',
    ],
    is_featured: false,
    is_active: true,
    updated_at: '2026-11-29T00:00:00.000Z',
  },
  {
    id: '20000000-0000-4000-8000-000000000004',
    organization_id: DEFAULT_ADMIN_ORG_ID,
    slug: 'pyme-esencial-39',
    name: 'Pyme Esencial (Mensual)',
    plan_group: 'pyme_monthly',
    regular_price_usd: 59,
    promo_price_usd: 39,
    sla_minutes: 30,
    tier_min_volume: 1,
    tier_max_volume: 5,
    features: [
      'Hasta 5 equipos corporativos cubiertos',
      'Agente desatendido con soporte recurrente',
      'SLA prioritario en horario hábil',
    ],
    is_featured: false,
    is_active: true,
    updated_at: '2026-11-27T00:00:00.000Z',
  },
  {
    id: '20000000-0000-4000-8000-000000000005',
    organization_id: DEFAULT_ADMIN_ORG_ID,
    slug: 'pyme-corporativo-79',
    name: 'Pyme Corporativo (Mensual)',
    plan_group: 'pyme_monthly',
    regular_price_usd: 119,
    promo_price_usd: 79,
    sla_minutes: 15,
    tier_min_volume: 6,
    tier_max_volume: 20,
    features: [
      'Hasta 20 equipos con monitoreo preventivo',
      'Especialista senior dedicado + auditoría mensual',
      'SLA crítico de 15 minutos',
    ],
    is_featured: true,
    is_active: true,
    updated_at: '2026-11-27T00:00:00.000Z',
  },
  {
    id: '20000000-0000-4000-8000-000000000006',
    organization_id: DEFAULT_ADMIN_ORG_ID,
    slug: 'saas-starter-29',
    name: 'SaaS Helpdesk Starter',
    plan_group: 'saas_monthly',
    regular_price_usd: 39,
    promo_price_usd: 29,
    sla_minutes: 60,
    tier_min_volume: 1,
    tier_max_volume: 3,
    features: [
      'Hasta 3 técnicos activos en plataforma',
      'Sala remota + triaje IA incluido',
      'Panel de métricas operativas',
    ],
    is_featured: false,
    is_active: true,
    updated_at: '2026-11-27T00:00:00.000Z',
  },
  {
    id: '20000000-0000-4000-8000-000000000007',
    organization_id: DEFAULT_ADMIN_ORG_ID,
    slug: 'saas-growth-49',
    name: 'SaaS Helpdesk Growth',
    plan_group: 'saas_monthly',
    regular_price_usd: 69,
    promo_price_usd: 49,
    sla_minutes: 30,
    tier_min_volume: 4,
    tier_max_volume: 12,
    features: [
      'Hasta 12 técnicos y despacho inteligente',
      'Liquidación semanal automatizada',
      'Acceso a red de desborde global',
    ],
    is_featured: true,
    is_active: true,
    updated_at: '2026-11-27T00:00:00.000Z',
  },
  {
    id: '20000000-0000-4000-8000-000000000008',
    organization_id: DEFAULT_ADMIN_ORG_ID,
    slug: 'saas-scale-79',
    name: 'SaaS Helpdesk Scale',
    plan_group: 'saas_monthly',
    regular_price_usd: 99,
    promo_price_usd: 79,
    sla_minutes: 15,
    tier_min_volume: 13,
    tier_max_volume: null,
    features: [
      'Técnicos ilimitados + RBAC multi-rol',
      'Telemetría avanzada y auditoría completa',
      'Marca personalizada y webhooks',
    ],
    is_featured: false,
    is_active: true,
    updated_at: '2026-11-27T00:00:00.000Z',
  },
  {
    id: '20000000-0000-4000-8000-000000000010',
    organization_id: DEFAULT_ADMIN_ORG_ID,
    slug: 'addon-backup-9',
    name: 'Add-on Respaldo & Chequeo de Seguridad',
    plan_group: 'addon',
    regular_price_usd: 15,
    promo_price_usd: 9,
    sla_minutes: 30,
    tier_min_volume: 1,
    tier_max_volume: null,
    features: [
      'Punto de restauración previo a la intervención',
      'Auditoría rápida de puertos y antivirus',
    ],
    is_featured: false,
    is_active: true,
    updated_at: '2026-11-27T00:00:00.000Z',
  },
];

/**
 * Matriz de comisiones diferenciadas sobre ingreso NETO (tras pasarela)
 * por tipo de miembro (`internal`, `freelancer`, `network`) y volumen mensual.
 */
export const DEFAULT_COMMISSION_RULES: CommissionRuleRecord[] = [
  // Freelancer Invitado (PRICING_CONFIG: 55% base, 58%–60% por incentivo de desempeño/demanda sobre neto)
  {
    id: '30000000-0000-4000-8000-000000000001',
    organization_id: DEFAULT_ADMIN_ORG_ID,
    member_type: 'freelancer',
    tier_label: 'Freelancer · Base',
    min_monthly_tickets: 0,
    max_monthly_tickets: null,
    commission_percent: PRICING_CONFIG.commission.basePercent,
    min_rating_required: PRICING_CONFIG.commission.minRatingStars,
    warranty_hold_hours: 48,
    is_active: true,
    updated_at: '2026-11-29T00:00:00.000Z',
  },
  {
    id: '30000000-0000-4000-8000-000000000002',
    organization_id: DEFAULT_ADMIN_ORG_ID,
    member_type: 'freelancer',
    tier_label: 'Freelancer · Incentivo Respuesta Rápida',
    min_monthly_tickets: 0,
    max_monthly_tickets: null,
    commission_percent: PRICING_CONFIG.commission.incentiveMinPercent,
    min_rating_required: PRICING_CONFIG.commission.minRatingStars,
    warranty_hold_hours: 48,
    is_active: true,
    updated_at: '2026-11-29T00:00:00.000Z',
  },
  {
    id: '30000000-0000-4000-8000-000000000003',
    organization_id: DEFAULT_ADMIN_ORG_ID,
    member_type: 'freelancer',
    tier_label: 'Freelancer · Incentivo Alta Demanda 4.8★+',
    min_monthly_tickets: 0,
    max_monthly_tickets: null,
    commission_percent: PRICING_CONFIG.commission.incentiveMaxPercent,
    min_rating_required: 4.8,
    warranty_hold_hours: 48,
    is_active: true,
    updated_at: '2026-11-29T00:00:00.000Z',
  },
  // Técnico Interno (sueldo base + bono variable menor sobre neto)
  {
    id: '30000000-0000-4000-8000-000000000005',
    organization_id: DEFAULT_ADMIN_ORG_ID,
    member_type: 'internal',
    tier_label: 'Interno · Bono Estándar',
    min_monthly_tickets: 0,
    max_monthly_tickets: 30,
    commission_percent: 15,
    min_rating_required: 4.2,
    warranty_hold_hours: 48,
    is_active: true,
    updated_at: '2026-11-27T00:00:00.000Z',
  },
  {
    id: '30000000-0000-4000-8000-000000000006',
    organization_id: DEFAULT_ADMIN_ORG_ID,
    member_type: 'internal',
    tier_label: 'Interno · Alto Desempeño',
    min_monthly_tickets: 31,
    max_monthly_tickets: 100,
    commission_percent: 20,
    min_rating_required: 4.5,
    warranty_hold_hours: 48,
    is_active: true,
    updated_at: '2026-11-27T00:00:00.000Z',
  },
  {
    id: '30000000-0000-4000-8000-000000000007',
    organization_id: DEFAULT_ADMIN_ORG_ID,
    member_type: 'internal',
    tier_label: 'Interno · Líder SLA',
    min_monthly_tickets: 101,
    max_monthly_tickets: null,
    commission_percent: 25,
    min_rating_required: 4.7,
    warranty_hold_hours: 48,
    is_active: true,
    updated_at: '2026-11-27T00:00:00.000Z',
  },
  // Red Global Desborde (tarifa diferenciada por capacidad de desborde)
  {
    id: '30000000-0000-4000-8000-000000000008',
    organization_id: DEFAULT_ADMIN_ORG_ID,
    member_type: 'network',
    tier_label: 'Red Global · Desborde Inicial',
    min_monthly_tickets: 0,
    max_monthly_tickets: 50,
    commission_percent: 70,
    min_rating_required: 4.4,
    warranty_hold_hours: 48,
    is_active: true,
    updated_at: '2026-11-27T00:00:00.000Z',
  },
  {
    id: '30000000-0000-4000-8000-000000000009',
    organization_id: DEFAULT_ADMIN_ORG_ID,
    member_type: 'network',
    tier_label: 'Red Global · Partner Activo',
    min_monthly_tickets: 51,
    max_monthly_tickets: 180,
    commission_percent: 78,
    min_rating_required: 4.6,
    warranty_hold_hours: 48,
    is_active: true,
    updated_at: '2026-11-27T00:00:00.000Z',
  },
  {
    id: '30000000-0000-4000-8000-000000000010',
    organization_id: DEFAULT_ADMIN_ORG_ID,
    member_type: 'network',
    tier_label: 'Red Global · Partner Premier',
    min_monthly_tickets: 181,
    max_monthly_tickets: null,
    commission_percent: 82,
    min_rating_required: 4.8,
    warranty_hold_hours: 48,
    is_active: true,
    updated_at: '2026-11-27T00:00:00.000Z',
  },
];

export interface AdminAccessDecision {
  allowed: boolean;
  reason: 'authorized' | 'unauthenticated' | 'insufficient_role' | 'suspended';
  resolvedRole: UserAccountProfile['role'] | 'anonymous';
}

/**
 * Guardia RBAC fail-closed para el Panel Ejecutivo `/admin`.
 * Solo permite acceso a usuarios autenticados con rol 'owner' o 'admin' que NO estén suspendidos.
 */
export function canAccessAdminPanel(
  currentUser: UserAccountProfile | null,
  members: OrganizationMember[] = []
): AdminAccessDecision {
  if (!currentUser) {
    return {
      allowed: false,
      reason: 'unauthenticated',
      resolvedRole: 'anonymous',
    };
  }

  const normalizedEmail = currentUser.email.trim().toLowerCase();
  const matchedMember = members.find(
    (member) =>
      (member.user_id && member.user_id === currentUser.id) ||
      member.email.trim().toLowerCase() === normalizedEmail
  );

  if (matchedMember && matchedMember.status === 'suspended') {
    return {
      allowed: false,
      reason: 'suspended',
      resolvedRole: matchedMember.role,
    };
  }

  const effectiveRole: UserAccountProfile['role'] = matchedMember
    ? matchedMember.role
    : currentUser.role;

  if (effectiveRole === 'owner' || effectiveRole === 'admin') {
    return {
      allowed: true,
      reason: 'authorized',
      resolvedRole: effectiveRole,
    };
  }

  return {
    allowed: false,
    reason: 'insufficient_role',
    resolvedRole: effectiveRole,
  };
}

export interface RoleCommissionNetSplit {
  grossUsd: number;
  gateway: PaymentGateway;
  gatewayFeeUsd: number;
  netAmountUsd: number;
  memberType: MemberTierType;
  monthlyResolvedCount: number;
  commissionPercent: number;
  tierLabel: string;
  warrantyHoldHours: number;
  technicianNetUsd: number;
  platformNetUsd: number;
}

/**
 * Resuelve la comisión diferenciada por tipo de miembro + volumen mensual
 * estrictamente sobre el neto post-pasarela con exactitud al centavo.
 */
export function resolveRoleCommissionOnNet(params: {
  grossUsd: number;
  memberType: MemberTierType;
  monthlyResolvedCount: number;
  gateway: PaymentGateway;
  rules?: CommissionRuleRecord[];
  ratingStars?: number;
  avgResponseMinutes?: number;
  highDemandEligible?: boolean;
}): RoleCommissionNetSplit {
  const safeGross =
    Number.isFinite(params.grossUsd) && params.grossUsd > 0
      ? roundUsdCents(params.grossUsd)
      : 0;
  const safeCount = Math.max(0, Math.floor(params.monthlyResolvedCount || 0));
  const gatewayFeeUsd = estimateGatewayFeeUsd(safeGross, params.gateway);
  const netAmountUsd = Math.max(0, roundUsdCents(safeGross - gatewayFeeUsd));

  const sourceRules = (
    params.rules && params.rules.length > 0 ? params.rules : DEFAULT_COMMISSION_RULES
  ).filter((rule) => rule.is_active && rule.member_type === params.memberType);

  let matchedRule: CommissionRuleRecord;
  let resolvedPercent: number;

  if (params.memberType === 'freelancer') {
    const targetPct = getSpecialistCommissionPercent({
      ratingStars: params.ratingStars,
      avgResponseMinutes: params.avgResponseMinutes,
      highDemandEligible: params.highDemandEligible,
    });
    matchedRule =
      sourceRules.find((rule) => Number(rule.commission_percent) === targetPct) ??
      sourceRules[0] ??
      DEFAULT_COMMISSION_RULES[0];
    resolvedPercent =
      params.rules && params.rules.length > 0 && sourceRules.length > 0
        ? Number(matchedRule.commission_percent) || targetPct
        : targetPct;
  } else {
    const sortedRules = [...sourceRules].sort(
      (a, b) => a.min_monthly_tickets - b.min_monthly_tickets
    );
    matchedRule =
      sortedRules.find(
        (rule) =>
          safeCount >= rule.min_monthly_tickets &&
          (rule.max_monthly_tickets === null || safeCount <= rule.max_monthly_tickets)
      ) ??
      sortedRules[sortedRules.length - 1] ??
      DEFAULT_COMMISSION_RULES[0];
    resolvedPercent = Number(matchedRule.commission_percent) || 0;
  }

  const clampedPercent = Math.min(95, Math.max(0, resolvedPercent));
  const technicianNetUsd = roundUsdCents((netAmountUsd * clampedPercent) / 100);
  const platformNetUsd = roundUsdCents(netAmountUsd - technicianNetUsd);

  return {
    grossUsd: safeGross,
    gateway: params.gateway,
    gatewayFeeUsd,
    netAmountUsd,
    memberType: params.memberType,
    monthlyResolvedCount: safeCount,
    commissionPercent: clampedPercent,
    tierLabel: matchedRule.tier_label,
    warrantyHoldHours: matchedRule.warranty_hold_hours,
    technicianNetUsd,
    platformNetUsd,
  };
}

export interface TechnicianPayableGroup {
  technicianId: string;
  technicianName: string;
  pendingValidationUsd: number;
  availableUsd: number;
  paidOutUsd: number;
  totalPendingUsd: number;
  availablePayoutIds: string[];
  pendingValidationCount: number;
  availableCount: number;
  paidOutCount: number;
}

export interface AdminFinancialSummary {
  grossPaidUsd: number;
  authorizedHoldUsd: number;
  voidedOrRefundedUsd: number;
  gatewayFeesUsd: number;
  platformNetProfitUsd: number;
  pendingValidationPayableUsd: number;
  availablePayableUsd: number;
  paidOutTotalUsd: number;
  totalAccountsPayableUsd: number;
  paidTicketsCount: number;
  authorizedTicketsCount: number;
  byTechnician: TechnicianPayableGroup[];
}

export function computeAdminFinancialSummary(
  tickets: SupportTicket[],
  payouts: TechnicianPayoutRecord[],
  nowMs: number = Date.now()
): AdminFinancialSummary {
  let grossPaidUsd = 0;
  let authorizedHoldUsd = 0;
  let voidedOrRefundedUsd = 0;
  let paidTicketsCount = 0;
  let authorizedTicketsCount = 0;

  for (const ticket of tickets) {
    const amount = getServiceTierPriceUsd(ticket.service_tier);
    if (ticket.payment_status === 'paid') {
      grossPaidUsd = roundUsdCents(grossPaidUsd + amount);
      paidTicketsCount += 1;
    } else if (ticket.payment_status === 'authorized') {
      authorizedHoldUsd = roundUsdCents(authorizedHoldUsd + amount);
      authorizedTicketsCount += 1;
    } else if (
      ticket.payment_status === 'voided' ||
      ticket.payment_status === 'refunded'
    ) {
      voidedOrRefundedUsd = roundUsdCents(voidedOrRefundedUsd + amount);
    }
  }

  let gatewayFeesUsd = 0;
  let platformNetProfitUsd = 0;
  let pendingValidationPayableUsd = 0;
  let availablePayableUsd = 0;
  let paidOutTotalUsd = 0;

  const techMap = new Map<string, TechnicianPayableGroup>();

  for (const payout of payouts) {
    if (payout.status === 'cancelled' || payout.status === 'reversed') continue;

    gatewayFeesUsd = roundUsdCents(gatewayFeesUsd + (payout.gateway_fee_usd || 0));
    platformNetProfitUsd = roundUsdCents(
      platformNetProfitUsd + (payout.platform_net_usd || 0)
    );

    const existing = techMap.get(payout.technician_id) ?? {
      technicianId: payout.technician_id,
      technicianName: payout.technician_name || 'Especialista',
      pendingValidationUsd: 0,
      availableUsd: 0,
      paidOutUsd: 0,
      totalPendingUsd: 0,
      availablePayoutIds: [],
      pendingValidationCount: 0,
      availableCount: 0,
      paidOutCount: 0,
    };

    if (payout.status === 'paid_out' || payout.status === 'paid') {
      paidOutTotalUsd = roundUsdCents(paidOutTotalUsd + payout.payout_amount_usd);
      existing.paidOutUsd = roundUsdCents(
        existing.paidOutUsd + payout.payout_amount_usd
      );
      existing.paidOutCount += 1;
    } else {
      const releaseMs = payout.warranty_releases_at
        ? Date.parse(payout.warranty_releases_at)
        : 0;
      const isAvailable =
        payout.status === 'scheduled' ||
        (payout.status === 'pending' &&
          (!Number.isFinite(releaseMs) || releaseMs <= nowMs));

      if (isAvailable) {
        availablePayableUsd = roundUsdCents(
          availablePayableUsd + payout.payout_amount_usd
        );
        existing.availableUsd = roundUsdCents(
          existing.availableUsd + payout.payout_amount_usd
        );
        existing.availablePayoutIds.push(payout.id);
        existing.availableCount += 1;
      } else {
        pendingValidationPayableUsd = roundUsdCents(
          pendingValidationPayableUsd + payout.payout_amount_usd
        );
        existing.pendingValidationUsd = roundUsdCents(
          existing.pendingValidationUsd + payout.payout_amount_usd
        );
        existing.pendingValidationCount += 1;
      }

      existing.totalPendingUsd = roundUsdCents(
        existing.availableUsd + existing.pendingValidationUsd
      );
    }

    techMap.set(payout.technician_id, existing);
  }

  const byTechnician = Array.from(techMap.values()).sort(
    (a, b) => b.availableUsd - a.availableUsd || b.totalPendingUsd - a.totalPendingUsd
  );

  return {
    grossPaidUsd,
    authorizedHoldUsd,
    voidedOrRefundedUsd,
    gatewayFeesUsd,
    platformNetProfitUsd,
    pendingValidationPayableUsd,
    availablePayableUsd,
    paidOutTotalUsd,
    totalAccountsPayableUsd: roundUsdCents(
      pendingValidationPayableUsd + availablePayableUsd
    ),
    paidTicketsCount,
    authorizedTicketsCount,
    byTechnician,
  };
}

export interface WorkforceUtilizationSummary {
  totalMembers: number;
  activeMembers: number;
  available: number;
  busy: number;
  paused: number;
  offline: number;
  occupancyPercent: number;
}

export function computeWorkforceUtilization(
  members: OrganizationMember[]
): WorkforceUtilizationSummary {
  let available = 0;
  let busy = 0;
  let paused = 0;
  let offline = 0;
  let activeMembers = 0;

  for (const member of members) {
    if (member.status === 'active') activeMembers += 1;
    switch (member.availability_status) {
      case 'available':
        available += 1;
        break;
      case 'busy':
        busy += 1;
        break;
      case 'paused':
        paused += 1;
        break;
      default:
        offline += 1;
        break;
    }
  }

  const onlineCapacity = available + busy;
  const occupancyPercent =
    onlineCapacity > 0 ? Math.round((busy / onlineCapacity) * 100) : 0;

  return {
    totalMembers: members.length,
    activeMembers,
    available,
    busy,
    paused,
    offline,
    occupancyPercent,
  };
}

export interface PlanTierEconomicsSimulation {
  unitPriceUsd: number;
  volume: number;
  gateway: PaymentGateway;
  totalGrossUsd: number;
  unitGatewayFeeUsd: number;
  totalGatewayFeesUsd: number;
  estimatedNetUsd: number;
  effectiveGatewayRatePercent: number;
}

export function simulatePlanTierEconomics(
  unitPriceUsd: number,
  gateway: PaymentGateway,
  volume: number
): PlanTierEconomicsSimulation {
  const safePrice = Number.isFinite(unitPriceUsd) && unitPriceUsd > 0 ? roundUsdCents(unitPriceUsd) : 0;
  const safeVolume = Math.max(1, Math.floor(volume || 1));
  const unitGatewayFeeUsd = estimateGatewayFeeUsd(safePrice, gateway);
  const totalGrossUsd = roundUsdCents(safePrice * safeVolume);
  const totalGatewayFeesUsd = roundUsdCents(unitGatewayFeeUsd * safeVolume);
  const estimatedNetUsd = Math.max(0, roundUsdCents(totalGrossUsd - totalGatewayFeesUsd));
  const effectiveGatewayRatePercent =
    totalGrossUsd > 0
      ? roundUsdCents((totalGatewayFeesUsd / totalGrossUsd) * 100)
      : 0;

  return {
    unitPriceUsd: safePrice,
    volume: safeVolume,
    gateway,
    totalGrossUsd,
    unitGatewayFeeUsd,
    totalGatewayFeesUsd,
    estimatedNetUsd,
    effectiveGatewayRatePercent,
  };
}

function roundOneDecimal(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

const DATE_RANGE_DAYS: Record<Exclude<AnalyticsDateRange, 'all'>, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

/**
 * Filtra cualquier colección con timestamp `created_at` según la ventana seleccionada (`7d`, `30d`, `90d`, `all`).
 */
export function filterByDateRange<T extends { created_at?: string | null }>(
  items: T[],
  range: AnalyticsDateRange,
  nowMs: number = Date.now()
): T[] {
  if (range === 'all') return items;
  const days = DATE_RANGE_DAYS[range];
  const cutoffMs = nowMs - days * 86_400_000;
  return items.filter((item) => {
    if (!item.created_at) return false;
    const ts = Date.parse(item.created_at);
    return Number.isFinite(ts) && ts >= cutoffMs && ts <= nowMs + 60_000;
  });
}

export interface AiCategoryBreakdown {
  category: string;
  count: number;
  selfSolvedCount: number;
  escalatedCount: number;
}

export interface AiReceptionistAnalyticsSummary {
  totalInteractions: number;
  selfServiceCount: number;
  selfServiceRatePercent: number;
  escalationCount: number;
  escalationRatePercent: number;
  helpfulCount: number;
  needsImprovementCount: number;
  helpfulRatioPercent: number;
  aiCreditsUsed: number;
  topCategories: AiCategoryBreakdown[];
}

export function computeAiReceptionistAnalytics(
  interactions: AiInteractionRecord[],
  aiAgents: AiAgentConfig[],
  tickets: SupportTicket[] = []
): AiReceptionistAnalyticsSummary {
  const totalInteractions = interactions.length;
  let selfServiceCount = 0;
  let escalationCount = 0;
  let helpfulCount = 0;
  let needsImprovementCount = 0;

  const categoryMap = new Map<string, AiCategoryBreakdown>();

  for (const item of interactions) {
    const isSelfSolved =
      item.resolved_without_ticket ||
      item.feedback === 'self_solved' ||
      item.feedback === 'helpful';
    const isEscalated =
      item.escalated_to_specialist || item.feedback === 'needs_specialist';

    if (isSelfSolved) {
      selfServiceCount += 1;
      helpfulCount += 1;
    }
    if (isEscalated) {
      escalationCount += 1;
      needsImprovementCount += 1;
    }

    const catKey = item.category?.trim() || 'Diagnóstico general';
    const existing = categoryMap.get(catKey) ?? {
      category: catKey,
      count: 0,
      selfSolvedCount: 0,
      escalatedCount: 0,
    };
    existing.count += 1;
    if (isSelfSolved) existing.selfSolvedCount += 1;
    if (isEscalated) existing.escalatedCount += 1;
    categoryMap.set(catKey, existing);
  }

  // Fallback category signal from tickets if no AI interaction feedback was logged yet
  if (categoryMap.size === 0 && tickets.length > 0) {
    for (const ticket of tickets) {
      const catKey = ticket.category?.trim() || 'Diagnóstico general';
      const existing = categoryMap.get(catKey) ?? {
        category: catKey,
        count: 0,
        selfSolvedCount: 0,
        escalatedCount: 0,
      };
      existing.count += 1;
      existing.escalatedCount += 1;
      categoryMap.set(catKey, existing);
    }
  }

  const aiCreditsUsed = aiAgents.reduce(
    (sum, agent) => sum + (Number.isFinite(agent.credits_used) ? agent.credits_used : 0),
    0
  );

  const totalFeedback = helpfulCount + needsImprovementCount;

  const topCategories = Array.from(categoryMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  return {
    totalInteractions,
    selfServiceCount,
    selfServiceRatePercent:
      totalInteractions > 0
        ? roundOneDecimal((selfServiceCount / totalInteractions) * 100)
        : 0,
    escalationCount,
    escalationRatePercent:
      totalInteractions > 0
        ? roundOneDecimal((escalationCount / totalInteractions) * 100)
        : 0,
    helpfulCount,
    needsImprovementCount,
    helpfulRatioPercent:
      totalFeedback > 0 ? roundOneDecimal((helpfulCount / totalFeedback) * 100) : 0,
    aiCreditsUsed,
    topCategories,
  };
}

export interface CategorySlaBreakdown {
  category: string;
  ticketCount: number;
  avgResponseMinutes: number | null;
  avgDurationMinutes: number | null;
}

export interface OperationalContingencyAnalytics {
  totalTickets: number;
  resolvedTickets: number;
  averageCsat: number | null;
  ratedCount: number;
  fcrRatePercent: number;
  avgSlaResponseMinutes: number | null;
  avgResolutionDurationMinutes: number | null;
  slaByCategory: CategorySlaBreakdown[];
  hardwareFaultCount: number;
  hardwareFaultRatePercent: number;
  reassignmentCount: number;
  reassignmentRatePercent: number;
  pausedConnectionCount: number;
  pausedConnectionRatePercent: number;
  priceAdjustments: {
    proposedCount: number;
    approvedCount: number;
    rejectedCount: number;
    pendingCount: number;
    approvalRatePercent: number;
  };
}

export function computeOperationalContingencyAnalytics(
  tickets: SupportTicket[],
  sessions: RemoteSessionRecord[] = [],
  auditLogs: AuditLogEntry[] = []
): OperationalContingencyAnalytics {
  const totalTickets = tickets.length;
  const ticketCodes = new Set(tickets.map((t) => t.ticket_code));

  let resolvedTickets = 0;
  let fcrCount = 0;
  let csatSum = 0;
  let ratedCount = 0;
  let hardwareFaultCount = 0;
  let pausedConnectionCount = 0;

  let proposedAdjustments = 0;
  let approvedAdjustments = 0;
  let rejectedAdjustments = 0;
  let pendingAdjustments = 0;

  let totalResponseMinutes = 0;
  let responseSamples = 0;
  let totalDurationMinutes = 0;
  let durationSamples = 0;

  const reassignedTicketCodes = new Set<string>();
  for (const log of auditLogs) {
    if (
      /reasign|escal/i.test(log.action) &&
      (!ticketCodes.size || !log.target_ref || ticketCodes.has(log.target_ref))
    ) {
      reassignedTicketCodes.add(log.target_ref || log.id);
    }
  }

  const sessionDurationByCode = new Map<string, number>();
  for (const session of sessions) {
    if (session.duration_minutes > 0) {
      sessionDurationByCode.set(
        session.ticket_code,
        (sessionDurationByCode.get(session.ticket_code) ?? 0) + session.duration_minutes
      );
    }
  }

  const catAccumulator = new Map<
    string,
    {
      ticketCount: number;
      responseSum: number;
      responseSamples: number;
      durationSum: number;
      durationSamples: number;
    }
  >();

  for (const ticket of tickets) {
    const catKey = ticket.category?.trim() || 'Soporte general';
    const catStats = catAccumulator.get(catKey) ?? {
      ticketCount: 0,
      responseSum: 0,
      responseSamples: 0,
      durationSum: 0,
      durationSamples: 0,
    };
    catStats.ticketCount += 1;

    const isResolved =
      ticket.status === 'resolved' || ticket.resolution_outcome === 'resolved';
    if (isResolved) {
      resolvedTickets += 1;
      const wasDisputed = Boolean(ticket.disputed_at || ticket.dispute_reason);
      const wasReassigned = reassignedTicketCodes.has(ticket.ticket_code);
      if (!wasDisputed && !wasReassigned) {
        fcrCount += 1;
      }
    }

    if (
      typeof ticket.client_rating === 'number' &&
      ticket.client_rating >= 1 &&
      ticket.client_rating <= 5
    ) {
      csatSum += ticket.client_rating;
      ratedCount += 1;
    }

    if (
      ticket.status === 'closed_hardware_fault' ||
      ticket.resolution_outcome === 'hardware_fault'
    ) {
      hardwareFaultCount += 1;
    }

    if (
      ticket.status === 'paused_connection_lost' ||
      ticket.status === 'reconnecting_standby' ||
      ticket.status === 'paused_disconnected' ||
      Boolean(ticket.paused_at) ||
      Boolean(ticket.disconnected_at)
    ) {
      pausedConnectionCount += 1;
    }

    if (ticket.price_adjustment_proposal) {
      proposedAdjustments += 1;
      if (ticket.price_adjustment_proposal.status === 'approved') {
        approvedAdjustments += 1;
      } else if (ticket.price_adjustment_proposal.status === 'rejected') {
        rejectedAdjustments += 1;
      } else {
        pendingAdjustments += 1;
      }
    }

    if (ticket.created_at && ticket.claimed_at) {
      const diffMinutes =
        (Date.parse(ticket.claimed_at) - Date.parse(ticket.created_at)) / 60_000;
      if (Number.isFinite(diffMinutes) && diffMinutes >= 0 && diffMinutes <= 1440) {
        totalResponseMinutes += diffMinutes;
        responseSamples += 1;
        catStats.responseSum += diffMinutes;
        catStats.responseSamples += 1;
      }
    }

    const sessionMinutes = sessionDurationByCode.get(ticket.ticket_code);
    let resolvedDuration: number | null =
      typeof sessionMinutes === 'number' && sessionMinutes > 0 ? sessionMinutes : null;

    if (resolvedDuration === null && ticket.claimed_at && ticket.resolved_at) {
      const diffMinutes =
        (Date.parse(ticket.resolved_at) - Date.parse(ticket.claimed_at)) / 60_000;
      if (Number.isFinite(diffMinutes) && diffMinutes >= 0 && diffMinutes <= 1440) {
        resolvedDuration = diffMinutes;
      }
    }

    if (resolvedDuration !== null) {
      totalDurationMinutes += resolvedDuration;
      durationSamples += 1;
      catStats.durationSum += resolvedDuration;
      catStats.durationSamples += 1;
    }

    catAccumulator.set(catKey, catStats);
  }

  const reassignmentCount = reassignedTicketCodes.size;
  const closedForFcr = resolvedTickets + hardwareFaultCount;
  const decidedAdjustments = approvedAdjustments + rejectedAdjustments;

  const slaByCategory: CategorySlaBreakdown[] = Array.from(catAccumulator.entries())
    .map(([category, stats]) => ({
      category,
      ticketCount: stats.ticketCount,
      avgResponseMinutes:
        stats.responseSamples > 0
          ? roundOneDecimal(stats.responseSum / stats.responseSamples)
          : null,
      avgDurationMinutes:
        stats.durationSamples > 0
          ? roundOneDecimal(stats.durationSum / stats.durationSamples)
          : null,
    }))
    .sort((a, b) => b.ticketCount - a.ticketCount);

  return {
    totalTickets,
    resolvedTickets,
    averageCsat: ratedCount > 0 ? roundOneDecimal(csatSum / ratedCount) : null,
    ratedCount,
    fcrRatePercent:
      closedForFcr > 0
        ? roundOneDecimal((fcrCount / closedForFcr) * 100)
        : resolvedTickets > 0
          ? 100
          : 0,
    avgSlaResponseMinutes:
      responseSamples > 0
        ? roundOneDecimal(totalResponseMinutes / responseSamples)
        : null,
    avgResolutionDurationMinutes:
      durationSamples > 0
        ? roundOneDecimal(totalDurationMinutes / durationSamples)
        : null,
    slaByCategory,
    hardwareFaultCount,
    hardwareFaultRatePercent:
      totalTickets > 0
        ? roundOneDecimal((hardwareFaultCount / totalTickets) * 100)
        : 0,
    reassignmentCount,
    reassignmentRatePercent:
      totalTickets > 0
        ? roundOneDecimal((reassignmentCount / totalTickets) * 100)
        : 0,
    pausedConnectionCount,
    pausedConnectionRatePercent:
      totalTickets > 0
        ? roundOneDecimal((pausedConnectionCount / totalTickets) * 100)
        : 0,
    priceAdjustments: {
      proposedCount: proposedAdjustments,
      approvedCount: approvedAdjustments,
      rejectedCount: rejectedAdjustments,
      pendingCount: pendingAdjustments,
      approvalRatePercent:
        decidedAdjustments > 0
          ? roundOneDecimal((approvedAdjustments / decidedAdjustments) * 100)
          : 0,
    },
  };
}

/**
 * Compila un paquete estructurado de evidencia anti-contracargos (chargeback defense)
 * con trazabilidad legal +18, consentimiento remoto, chat, sesiones, informe técnico y CSAT.
 * Nunca incluye tokens secretos (`client_session_token`) ni datos de tarjeta.
 */
export function buildChargebackEvidencePackage(
  ticket: SupportTicket,
  messages: TicketMessage[] = [],
  sessions: RemoteSessionRecord[] = [],
  auditLogs: AuditLogEntry[] = []
): ChargebackEvidencePackage {
  const ticketMessages = messages
    .filter((m) => m.ticket_id === ticket.id)
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));

  const ticketSessions = sessions
    .filter((s) => s.ticket_code === ticket.ticket_code)
    .sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));

  const ticketAudit = auditLogs
    .filter((log) => log.target_ref === ticket.ticket_code)
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));

  return {
    exported_at: new Date().toISOString(),
    schema_version: 'rs365-dispute-evidence-v1',
    ticket_code: ticket.ticket_code,
    ticket_id: ticket.id,
    organization_name: ticket.organization_name || 'Remote Support 365',
    service_tier: ticket.service_tier,
    amount_usd: getServiceTierPriceUsd(ticket.service_tier),
    payment: {
      status: ticket.payment_status,
      gateway: ticket.payment_gateway ?? null,
      authorization_id: ticket.payment_authorization_id ?? null,
      reference: ticket.payment_reference ?? null,
      paid_at: ticket.paid_at ?? null,
    },
    legal_compliance: {
      client_name: ticket.client_name,
      is_adult_verified: Boolean(ticket.is_adult_verified),
      terms_accepted_at: ticket.terms_accepted_at ?? null,
      terms_version: ticket.terms_version ?? 'v1.0-2026',
      remote_consent_accepted: Boolean(ticket.consent_accepted),
      remote_consent_accepted_at: ticket.consent_accepted_at ?? null,
    },
    price_adjustment: ticket.price_adjustment_proposal ?? null,
    session_log: {
      created_at: ticket.created_at,
      claimed_at: ticket.claimed_at ?? null,
      resolved_at: ticket.resolved_at ?? null,
      assigned_technician_name: ticket.assigned_technician_name ?? null,
      remote_sessions: ticketSessions.map((s) => ({
        started_at: s.started_at,
        ended_at: s.ended_at ?? null,
        duration_minutes: s.duration_minutes,
        agent_type: s.agent_type,
        status: s.status,
      })),
      chat_timeline: ticketMessages.map((m) => ({
        sender_role: m.sender_role,
        created_at: m.created_at,
        message_length: m.message.length,
        excerpt:
          m.message.length > 220 ? `${m.message.slice(0, 217)}...` : m.message,
      })),
    },
    technical_report: {
      status: ticket.status,
      resolution_outcome: ticket.resolution_outcome ?? null,
      resolution_notes: ticket.resolution_notes ?? null,
      hardware_diagnosis_report: ticket.hardware_diagnosis_report ?? null,
    },
    client_satisfaction: {
      client_confirmed_at: ticket.client_confirmed_at ?? null,
      client_rating: ticket.client_rating ?? null,
      client_feedback: ticket.client_feedback ?? null,
      dispute_reason: ticket.dispute_reason ?? null,
      disputed_at: ticket.disputed_at ?? null,
    },
    audit_trail: ticketAudit.map((entry) => ({
      actor_label: entry.actor_label,
      action: entry.action,
      created_at: entry.created_at,
    })),
  };
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  const escaped = neutralized.replace(/"/g, '""');
  return `"${escaped}"`;
}

export interface AnalyticsExportPayload {
  dateRange: AnalyticsDateRange;
  behavior: BehaviorAnalyticsSummary;
  ai: AiReceptionistAnalyticsSummary;
  operations: OperationalContingencyAnalytics;
}

export function buildAnalyticsExportCsv(payload: AnalyticsExportPayload): string {
  const rows: Array<[string, string, string | number]> = [
    ['Resumen', 'Ventana de tiempo', payload.dateRange],
    ['Comportamental', 'Clics e interacciones totales', payload.behavior.totalEvents],
    ['Comportamental', 'Sesiones únicas', payload.behavior.uniqueSessions],
    ['Comportamental', 'Dispositivo Desktop', payload.behavior.byDevice.desktop],
    ['Comportamental', 'Dispositivo Tablet', payload.behavior.byDevice.tablet],
    ['Comportamental', 'Dispositivo Móvil', payload.behavior.byDevice.mobile],
    [
      'Comportamental',
      'Conversión Diagnóstico → Checkout (%)',
      payload.behavior.diagnosticToCheckoutRate,
    ],
    [
      'Comportamental',
      'Conversión Checkout → Pago (%)',
      payload.behavior.checkoutCompletionRate,
    ],
    ['AI Receptionist', 'Interacciones evaluadas', payload.ai.totalInteractions],
    ['AI Receptionist', 'Tasa de autoservicio (%)', payload.ai.selfServiceRatePercent],
    ['AI Receptionist', 'Tasa de escalamiento (%)', payload.ai.escalationRatePercent],
    ['AI Receptionist', 'Votos Útil / Resuelto', payload.ai.helpfulCount],
    ['AI Receptionist', 'Votos Necesita Especialista', payload.ai.needsImprovementCount],
    ['AI Receptionist', 'Créditos IA consumidos', payload.ai.aiCreditsUsed],
    [
      'Operaciones',
      'CSAT promedio (1-5)',
      payload.operations.averageCsat ?? 'Sin calificaciones',
    ],
    ['Operaciones', 'Tickets calificados', payload.operations.ratedCount],
    ['Operaciones', 'First Contact Resolution FCR (%)', payload.operations.fcrRatePercent],
    [
      'Operaciones',
      'SLA respuesta promedio (min)',
      payload.operations.avgSlaResponseMinutes ?? 'N/D',
    ],
    [
      'Operaciones',
      'Duración promedio resolución (min)',
      payload.operations.avgResolutionDurationMinutes ?? 'N/D',
    ],
    [
      'Contingencias',
      'Fallo de Hardware ($0) (%)',
      payload.operations.hardwareFaultRatePercent,
    ],
    [
      'Contingencias',
      'Reasignaciones / Escalamientos (%)',
      payload.operations.reassignmentRatePercent,
    ],
    [
      'Contingencias',
      'Sesiones pausadas por corte (%)',
      payload.operations.pausedConnectionRatePercent,
    ],
    [
      'Contingencias',
      'Ajustes de tarifa aprobados (%)',
      payload.operations.priceAdjustments.approvalRatePercent,
    ],
  ];

  for (const stage of payload.behavior.funnel) {
    rows.push([
      'Embudo',
      stage.label,
      `${stage.count} (${stage.conversionFromStartPercent}%)`,
    ]);
  }

  for (const sla of payload.operations.slaByCategory) {
    rows.push([
      'SLA por Categoría',
      sla.category,
      `${sla.ticketCount} tickets · Resp: ${sla.avgResponseMinutes ?? 'N/D'}m · Dur: ${sla.avgDurationMinutes ?? 'N/D'}m`,
    ]);
  }

  const header = ['Sección', 'Métrica', 'Valor'].map(escapeCsvCell).join(',');
  const body = rows
    .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
    .join('\n');

  return `${header}\n${body}`;
}

export function buildAnalyticsExportJson(payload: AnalyticsExportPayload): string {
  return JSON.stringify(
    {
      exported_at: new Date().toISOString(),
      schema_version: 'rs365-admin-analytics-v1',
      ...payload,
    },
    null,
    2
  );
}

function matchesMemberTicket(
  member: OrganizationMember,
  ticket: SupportTicket
): boolean {
  if (member.user_id && ticket.assigned_technician_id === member.user_id) return true;
  if (member.user_id && ticket.assigned_to === member.user_id) return true;
  if (ticket.assigned_technician_id === member.id) return true;
  if (ticket.assigned_to === member.id) return true;
  if (
    ticket.assigned_technician_name &&
    ticket.assigned_technician_name.trim().toLowerCase() ===
      member.full_name.trim().toLowerCase()
  ) {
    return true;
  }
  return false;
}

/**
 * Ranking Interno Top 5 / Top 10 (estrictamente interno para /dashboard y /admin).
 * Pondera CSAT (40%), FCR (25%), SLA respuesta (20%) y volumen resuelto (15%) con penalización por disputas.
 */
export function computeInternalSpecialistRanking(
  members: OrganizationMember[],
  tickets: SupportTicket[],
  limit: number = 10
): TechnicianRankingEntry[] {
  const candidates = members.filter(
    (member) =>
      member.status !== 'suspended' &&
      member.sanction_level !== 'banned' &&
      (member.role === 'technician' ||
        member.role === 'supervisor' ||
        member.resolved_count > 0)
  );

  const entries: TechnicianRankingEntry[] = candidates.map((member) => {
    const memberTickets = tickets.filter((t) => matchesMemberTicket(member, t));
    const ratedTickets = memberTickets.filter(
      (t) => typeof t.client_rating === 'number' && t.client_rating >= 1 && t.client_rating <= 5
    );
    const avgCsat =
      ratedTickets.length > 0
        ? roundOneDecimal(
            ratedTickets.reduce((acc, t) => acc + (t.client_rating ?? 0), 0) /
              ratedTickets.length
          )
        : roundOneDecimal(member.rating || 0);

    const resolvedTicketCount = memberTickets.filter(
      (t) => t.status === 'resolved' || t.resolution_outcome === 'resolved'
    ).length;
    const effectiveResolved = Math.max(member.resolved_count || 0, resolvedTicketCount);

    const disputesCount = memberTickets.filter(
      (t) =>
        Boolean(t.disputed_at || t.dispute_reason) ||
        t.status === 'refunded' ||
        t.payment_status === 'refunded'
    ).length;

    const closedTickets = memberTickets.filter((t) =>
      ['resolved', 'refunded', 'closed_hardware_fault'].includes(t.status)
    );
    const fcrRatePercent =
      closedTickets.length > 0
        ? roundOneDecimal(
            (closedTickets.filter(
              (t) =>
                t.status === 'resolved' &&
                !t.disputed_at &&
                !t.dispute_reason
            ).length /
              closedTickets.length) *
              100
          )
        : effectiveResolved > 0 && disputesCount === 0
          ? 100
          : 0;

    let slaSum = 0;
    let slaCount = 0;
    for (const ticket of memberTickets) {
      if (ticket.created_at && ticket.claimed_at) {
        const mins =
          (Date.parse(ticket.claimed_at) - Date.parse(ticket.created_at)) / 60_000;
        if (Number.isFinite(mins) && mins >= 0 && mins <= 1440) {
          slaSum += mins;
          slaCount += 1;
        }
      }
    }
    const avgSlaMinutes = slaCount > 0 ? roundOneDecimal(slaSum / slaCount) : null;

    // Composite 0-100 score
    const csatScore = Math.min(100, (avgCsat / 5) * 100);
    const fcrScore = Math.min(100, fcrRatePercent);
    const slaScore =
      avgSlaMinutes === null
        ? 75
        : Math.max(0, Math.min(100, 100 - Math.max(0, avgSlaMinutes - 5) * 2.5));
    const volumeScore = Math.min(100, (effectiveResolved / 25) * 100);
    const disputePenalty = disputesCount * 12;

    const compositeScore = Math.max(
      0,
      Math.min(
        100,
        roundOneDecimal(
          csatScore * 0.4 +
            fcrScore * 0.25 +
            slaScore * 0.2 +
            volumeScore * 0.15 -
            disputePenalty
        )
      )
    );

    const badges: SpecialistRankingBadge[] = [];
    if (compositeScore >= 80 && avgCsat >= 4.7 && effectiveResolved >= 10) {
      badges.push('Élite');
    }
    if (avgSlaMinutes !== null && avgSlaMinutes <= 15) {
      badges.push('Top SLA');
    }
    if (disputesCount === 0 && effectiveResolved >= 3) {
      badges.push('0 Disputas');
    }

    return {
      memberId: member.id,
      userId: member.user_id,
      fullName: member.full_name,
      memberType: member.member_type,
      specialties: member.specialties ?? [],
      compositeScore,
      avgCsat,
      fcrRatePercent,
      avgSlaMinutes,
      resolvedCount: effectiveResolved,
      disputesCount,
      badges,
    };
  });

  return entries
    .sort(
      (a, b) =>
        b.compositeScore - a.compositeScore ||
        b.avgCsat - a.avgCsat ||
        b.resolvedCount - a.resolvedCount
    )
    .slice(0, Math.max(1, limit));
}

/**
 * Evalúa alertas preventivas de desempeño y cumplimiento para especialistas:
 * - >= 2 reembolsos o disputas consecutivas
 * - Calificación promedio < 4.2★
 * - Infracciones abiertas de política de chat / anti-desintermediación
 */
export function evaluateTechnicianSanctionAlerts(
  members: OrganizationMember[],
  tickets: SupportTicket[],
  infractions: PolicyInfractionRecord[]
): TechnicianSanctionAlert[] {
  const alerts: TechnicianSanctionAlert[] = [];

  for (const member of members) {
    if (member.role === 'owner') continue;

    const memberTickets = tickets
      .filter((t) => matchesMemberTicket(member, t))
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));

    let maxConsecutiveDisputes = 0;
    let currentStreak = 0;
    for (const ticket of memberTickets) {
      const isDisputeOrRefund =
        ticket.status === 'refunded' ||
        ticket.payment_status === 'refunded' ||
        Boolean(ticket.disputed_at || ticket.dispute_reason);
      if (isDisputeOrRefund) {
        currentStreak += 1;
        if (currentStreak > maxConsecutiveDisputes) {
          maxConsecutiveDisputes = currentStreak;
        }
      } else if (ticket.status === 'resolved') {
        currentStreak = 0;
      }
    }

    const ratedTickets = memberTickets.filter(
      (t) => typeof t.client_rating === 'number' && t.client_rating >= 1 && t.client_rating <= 5
    );
    const ticketRatingAvg =
      ratedTickets.length > 0
        ? roundOneDecimal(
            ratedTickets.reduce((sum, t) => sum + (t.client_rating ?? 0), 0) /
              ratedTickets.length
          )
        : null;
    const effectiveRating =
      ticketRatingAvg !== null
        ? Math.min(ticketRatingAvg, member.rating || ticketRatingAvg)
        : roundOneDecimal(member.rating || 5);

    const openInfractionsCount = infractions.filter((inf) => {
      if (inf.status !== 'open') return false;
      if (inf.sender_id && (inf.sender_id === member.user_id || inf.sender_id === member.id)) {
        return true;
      }
      return (
        inf.sender_label.trim().toLowerCase() ===
        member.full_name.trim().toLowerCase()
      );
    }).length;

    const reasons: string[] = [];
    if (maxConsecutiveDisputes >= 2) {
      reasons.push(
        `${maxConsecutiveDisputes} reembolsos o disputas consecutivas`
      );
    }
    if (effectiveRating < 4.2) {
      reasons.push(
        `Calificación promedio bajo el umbral (${effectiveRating.toFixed(1)}★ < 4.2★)`
      );
    }
    if (openInfractionsCount > 0) {
      reasons.push(
        `${openInfractionsCount} alerta(s) de política anti-desintermediación / seguridad en chat`
      );
    }

    if (reasons.length === 0) continue;

    const severity: 'high' | 'medium' =
      maxConsecutiveDisputes >= 2 ||
      openInfractionsCount >= 1 ||
      effectiveRating < 3.8
        ? 'high'
        : 'medium';

    alerts.push({
      memberId: member.id,
      fullName: member.full_name,
      email: member.email,
      role: member.role,
      status: member.status,
      sanctionLevel: member.sanction_level ?? 'none',
      effectiveRating,
      consecutiveRefundsOrDisputes: maxConsecutiveDisputes,
      openInfractionsCount,
      reasons,
      severity,
    });
  }

  return alerts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'high' ? -1 : 1;
    return (
      b.openInfractionsCount - a.openInfractionsCount ||
      b.consecutiveRefundsOrDisputes - a.consecutiveRefundsOrDisputes ||
      a.effectiveRating - b.effectiveRating
    );
  });
}

export const PLATFORM_RESET_CONFIRMATION_PHRASE = 'LIMPIAR PLATAFORMA' as const;

/**
 * Validación estricta RBAC para Reinicio / Limpieza Total de Plataforma.
 * Permite únicamente roles `owner` o `admin` con estado `active`.
 * Rechaza `supervisor`, `technician`, `client`, anónimos o cuentas suspendidas/invitadas.
 */
export function canExecutePlatformReset(
  role: string | null | undefined,
  status: string | null | undefined = 'active'
): boolean {
  if (status !== 'active') return false;
  return role === 'owner' || role === 'admin';
}

/**
 * Valida coincidencia exacta y sensible a mayúsculas de la frase de confirmación.
 */
export function isValidPlatformResetPhrase(phrase: unknown): boolean {
  return typeof phrase === 'string' && phrase === PLATFORM_RESET_CONFIRMATION_PHRASE;
}

export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  removeItem(key: string): void;
}

/**
 * Elimina únicamente las claves operativas `rs365_*` de localStorage y sessionStorage
 * preservando intactas las credenciales de sesión de Supabase Auth (`sb-*`).
 */
export function clearPlatformClientStorage(
  localStore: StorageLike | null | undefined,
  sessionStore: StorageLike | null | undefined
): {
  removedLocalKeys: string[];
  removedSessionKeys: string[];
  preservedAuthKeys: string[];
} {
  const removedLocalKeys: string[] = [];
  const removedSessionKeys: string[] = [];
  const preservedAuthKeys: string[] = [];

  const purgeStore = (
    store: StorageLike | null | undefined,
    removedOut: string[]
  ): void => {
    if (!store) return;
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const k = store.key(i);
      if (k) keys.push(k);
    }
    for (const k of keys) {
      if (k.startsWith('sb-')) {
        preservedAuthKeys.push(k);
        continue;
      }
      if (k.startsWith('rs365_')) {
        store.removeItem(k);
        removedOut.push(k);
      }
    }
  };

  purgeStore(localStore, removedLocalKeys);
  purgeStore(sessionStore, removedSessionKeys);

  return { removedLocalKeys, removedSessionKeys, preservedAuthKeys };
}


