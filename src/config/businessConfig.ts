import type {
  BusinessConfig,
  BusinessFeeConfig,
  NetCommissionBreakdown,
  PymePlanConfig,
  SaasPlanConfig,
  ServiceTier,
  ServiceTierConfig,
  TechnicianCommissionTier,
} from '../types/support';
import { PRICING_CONFIG, getSpecialistCommissionPercent } from './pricing';

function readEnvNumber(key: string, fallback: number, min = 0): number {
  const raw =
    typeof process !== 'undefined' && process.env
      ? process.env[key]?.trim()
      : undefined;
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return Number(parsed.toFixed(2));
}

function roundUsd(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Number((value * 100).toFixed(6))) / 100;
}

const DEFAULT_FEE_CONFIG: BusinessFeeConfig = {
  paymentFeePercent: 2.9,
  paymentFeeFixedUsd: 0.3,
  operationalCostUsd: 1.5,
};

const DEFAULT_SERVICE_TIERS: ServiceTierConfig[] = [
  {
    id: 'session_30',
    priceUsd: PRICING_CONFIG.plans.session_30.priceUsd,
    eyebrow: 'Sesión Base · Hasta 30 min',
    summary: PRICING_CONFIG.plans.session_30.description.es,
    features: [
      'Impresoras y escáneres',
      'Correo Outlook / Microsoft 365',
      'Wi-Fi, red y configuración rápida',
    ],
  },
  {
    id: 'session_50',
    priceUsd: PRICING_CONFIG.plans.session_50.priceUsd,
    recommended: true,
    eyebrow: 'Rendimiento Integral · Hasta 50 min',
    summary: PRICING_CONFIG.plans.session_50.description.es,
    features: [
      'Limpieza profunda en Windows',
      'Eliminación de malware y procesos lentos',
      'Optimización de arranque y actualizaciones',
    ],
  },
  {
    id: 'session_60',
    priceUsd: PRICING_CONFIG.plans.session_60.priceUsd,
    eyebrow: 'Soporte Complejo · Hasta 60 min',
    summary: PRICING_CONFIG.plans.session_60.description.es,
    features: [
      'Pantallazos azules (BSOD) y fallos críticos',
      'Configuración de VPN corporativa',
      'Recuperación de archivos y respaldos',
    ],
  },
];

const DEFAULT_PYME_PLANS: PymePlanConfig[] = [
  {
    id: 'pyme-39',
    name: 'Pyme Esencial',
    serviceTier: 'Pyme Esencial $39/mes',
    priceUsd: 39,
    devicesLimit: 'Hasta 5 equipos',
    summary: 'Agente instalado desatendido y mesa de ayuda prioritaria mensual.',
    features: [
      'Hasta 5 equipos protegidos en red',
      'Agente RustDesk instalado desatendido',
      'Acceso a la información técnica disponible en la plataforma',
    ],
  },
  {
    id: 'pyme-79',
    name: 'Pyme Corporativo',
    serviceTier: 'Pyme Corporativo $79/mes',
    priceUsd: 79,
    devicesLimit: 'Hasta 15 equipos',
    summary: 'Plan mensual para equipos de una pequeña empresa; alcance sujeto a configuración.',
    features: [
      'Atención de solicitudes según condiciones del plan',
      'Herramientas disponibles según la configuración contratada',
      'Consulta de registros disponibles en la plataforma',
    ],
  },
];

const DEFAULT_SAAS_PLANS: SaasPlanConfig[] = [
  {
    id: 'starter-29',
    name: 'Starter MSP',
    priceUsd: 29,
    seats: 'Hasta 3 técnicos internos',
    summary: 'Para firmas de soporte IT que digitalizan su mesa de ayuda remota.',
    features: [
      'Sala de conexión white-label (/sesion/RS-XXXX)',
      'Despacho manual y cola en tiempo real',
      'Herramientas de mesa de ayuda disponibles en la plataforma',
    ],
  },
  {
    id: 'growth-49',
    name: 'Growth Helpdesk',
    priceUsd: 49,
    seats: 'Hasta 10 técnicos independientes',
    summary: 'Plan de crecimiento con funciones de soporte y automatización sujetas a disponibilidad.',
    highlighted: true,
    features: [
      'Asignación de tickets según las funciones disponibles',
      'Gestión de miembros de la organización',
      'Herramientas de automatización sujetas a disponibilidad',
    ],
  },
  {
    id: 'scale-79',
    name: 'Scale Marketplace',
    priceUsd: 79,
    seats: 'Capacidad y alcance por confirmar',
    summary: 'Funciones avanzadas sujetas a configuración y acuerdo de servicio.',
    features: [
      'Funciones de gestión multiempresa sujetas a disponibilidad del producto',
      'Integraciones remotas según configuración contratada',
      'Volumen y tiempos de atención por definir en el acuerdo de servicio',
    ],
  },
];

const DEFAULT_COMMISSION_TIERS: TechnicianCommissionTier[] = [
  {
    id: 'base',
    label: 'Tarifa Base',
    minIncidents: 0,
    maxIncidents: null,
    rangeLabel: 'Estándar sobre neto resuelto',
    commissionPercent: PRICING_CONFIG.commission.basePercent,
    description: `${PRICING_CONFIG.commission.calculationBasis.es} para especialistas independientes verificados.`,
  },
  {
    id: 'incentive_fast',
    label: 'Incentivo Alta Demanda (4.0–4.7★)',
    minIncidents: 0,
    maxIncidents: null,
    rangeLabel: `Respuesta ≤ ${PRICING_CONFIG.commission.fastResponseTargetMinutes} min · 4.0–4.7★`,
    commissionPercent: PRICING_CONFIG.commission.incentiveMinPercent,
    description:
      'Incentivo sobre el neto en franjas de alta demanda con respuesta rápida y calificación 4.0–4.7★.',
  },
  {
    id: 'incentive_elite',
    label: 'Incentivo Alta Demanda (4.8–5.0★)',
    minIncidents: 0,
    maxIncidents: null,
    rangeLabel: `Respuesta ≤ ${PRICING_CONFIG.commission.fastResponseTargetMinutes} min · 4.8–5.0★`,
    commissionPercent: PRICING_CONFIG.commission.incentiveMaxPercent,
    description:
      'Incentivo máximo sobre el neto en franjas de alta demanda con respuesta rápida y calificación 4.8–5.0★.',
  },
];

/**
 * Single authoritative business configuration built on the server
 * (reading optional environment overrides) and exposed to the UI via GET /api/config/business.
 */
export function buildServerBusinessConfig(): BusinessConfig {
  const feeConfig: BusinessFeeConfig = {
    paymentFeePercent: readEnvNumber('BUSINESS_PAYMENT_FEE_PERCENT', DEFAULT_FEE_CONFIG.paymentFeePercent, 0),
    paymentFeeFixedUsd: readEnvNumber('BUSINESS_PAYMENT_FEE_FIXED_USD', DEFAULT_FEE_CONFIG.paymentFeeFixedUsd, 0),
    operationalCostUsd: readEnvNumber('BUSINESS_OPERATIONAL_COST_USD', DEFAULT_FEE_CONFIG.operationalCostUsd, 0),
  };

  const serviceTiers: ServiceTierConfig[] = DEFAULT_SERVICE_TIERS.map((tier) => {
    const envPrice =
      tier.id === 'session_30'
        ? readEnvNumber(
            'BUSINESS_TIER_SESSION_30_USD',
            readEnvNumber('BUSINESS_TIER_EXPRESS_USD', tier.priceUsd, 1),
            1
          )
        : tier.id === 'session_50'
          ? readEnvNumber(
              'BUSINESS_TIER_SESSION_50_USD',
              readEnvNumber('BUSINESS_TIER_OPTIMIZATION_USD', tier.priceUsd, 1),
              1
            )
          : readEnvNumber(
              'BUSINESS_TIER_SESSION_60_USD',
              readEnvNumber('BUSINESS_TIER_ADVANCED_USD', tier.priceUsd, 1),
              1
            );
    return {
      ...tier,
      priceUsd: envPrice,
      features: [...tier.features],
    };
  });

  const pymePlans: PymePlanConfig[] = DEFAULT_PYME_PLANS.map((plan) => ({
    ...plan,
    priceUsd:
      plan.serviceTier === 'Pyme Esencial $39/mes'
        ? readEnvNumber('BUSINESS_PLAN_PYME_ESENCIAL_USD', plan.priceUsd, 1)
        : readEnvNumber('BUSINESS_PLAN_PYME_CORP_USD', plan.priceUsd, 1),
    features: [...plan.features],
  }));

  const saasPlans: SaasPlanConfig[] = DEFAULT_SAAS_PLANS.map((plan) => ({
    ...plan,
    features: [...plan.features],
  }));

  const commissionTiers: TechnicianCommissionTier[] = DEFAULT_COMMISSION_TIERS.map((tier) => {
    const commissionPercent =
      tier.id === 'base'
        ? readEnvNumber('BUSINESS_COMMISSION_BASE_PCT', tier.commissionPercent, 1)
        : tier.id === 'incentive_fast'
          ? readEnvNumber('BUSINESS_COMMISSION_INCENTIVE_MIN_PCT', tier.commissionPercent, 1)
          : readEnvNumber('BUSINESS_COMMISSION_INCENTIVE_MAX_PCT', tier.commissionPercent, 1);
    return {
      ...tier,
      commissionPercent: Math.min(95, Math.max(1, commissionPercent)),
    };
  });

  return {
    currency: 'USD',
    feeConfig,
    serviceTiers,
    pymePlans,
    saasPlans,
    commissionTiers,
  };
}

let activeBusinessConfig: BusinessConfig = buildServerBusinessConfig();
const configListeners = new Set<(config: BusinessConfig) => void>();

export function getActiveBusinessConfig(): BusinessConfig {
  return activeBusinessConfig;
}

export function applyBusinessConfigFromServer(next: Partial<BusinessConfig> | null | undefined): BusinessConfig {
  if (!next || typeof next !== 'object') return activeBusinessConfig;

  const base = buildServerBusinessConfig();
  const merged: BusinessConfig = {
    currency: 'USD',
    feeConfig: {
      paymentFeePercent:
        typeof next.feeConfig?.paymentFeePercent === 'number' &&
        Number.isFinite(next.feeConfig.paymentFeePercent) &&
        next.feeConfig.paymentFeePercent >= 0
          ? next.feeConfig.paymentFeePercent
          : base.feeConfig.paymentFeePercent,
      paymentFeeFixedUsd:
        typeof next.feeConfig?.paymentFeeFixedUsd === 'number' &&
        Number.isFinite(next.feeConfig.paymentFeeFixedUsd) &&
        next.feeConfig.paymentFeeFixedUsd >= 0
          ? next.feeConfig.paymentFeeFixedUsd
          : base.feeConfig.paymentFeeFixedUsd,
      operationalCostUsd:
        typeof next.feeConfig?.operationalCostUsd === 'number' &&
        Number.isFinite(next.feeConfig.operationalCostUsd) &&
        next.feeConfig.operationalCostUsd >= 0
          ? next.feeConfig.operationalCostUsd
          : base.feeConfig.operationalCostUsd,
    },
    serviceTiers:
      Array.isArray(next.serviceTiers) && next.serviceTiers.length > 0
        ? next.serviceTiers
        : base.serviceTiers,
    pymePlans:
      Array.isArray(next.pymePlans) && next.pymePlans.length > 0
        ? next.pymePlans
        : base.pymePlans,
    saasPlans:
      Array.isArray(next.saasPlans) && next.saasPlans.length > 0
        ? next.saasPlans
        : base.saasPlans,
    commissionTiers:
      Array.isArray(next.commissionTiers) && next.commissionTiers.length > 0
        ? next.commissionTiers
        : base.commissionTiers,
  };

  activeBusinessConfig = merged;
  for (const listener of configListeners) {
    listener(merged);
  }
  return merged;
}

export function subscribeBusinessConfig(listener: (config: BusinessConfig) => void): () => void {
  configListeners.add(listener);
  return () => {
    configListeners.delete(listener);
  };
}

const LEGACY_ONE_TIME_PRICES: Record<string, number> = {
  'Express $15': 15,
  'Optimización $29': 29,
  'Avanzado $39': 39,
};

export function getConfiguredTierPriceUsd(
  tier: ServiceTier | string,
  billingMode?: 'one_time' | 'pyme_monthly',
  config: BusinessConfig = activeBusinessConfig
): number | null {
  const oneTimeMatch = config.serviceTiers.find((t) => t.id === tier);
  if (oneTimeMatch) {
    if (billingMode && billingMode !== 'one_time') return null;
    return oneTimeMatch.priceUsd;
  }
  if (tier in LEGACY_ONE_TIME_PRICES) {
    if (billingMode && billingMode !== 'one_time') return null;
    return LEGACY_ONE_TIME_PRICES[tier];
  }
  const pymeMatch = config.pymePlans.find((p) => p.serviceTier === tier);
  if (pymeMatch) {
    if (billingMode && billingMode !== 'pyme_monthly') return null;
    return pymeMatch.priceUsd;
  }
  return null;
}

export function getConfiguredCommissionTier(
  monthlyResolvedCountOrPerf:
    | number
    | {
        ratingStars?: number;
        avgResponseMinutes?: number;
        highDemandEligible?: boolean;
      } = 0,
  config: BusinessConfig = activeBusinessConfig
): TechnicianCommissionTier {
  const baseTier =
    config.commissionTiers.find((t) => t.id === 'base') ??
    config.commissionTiers[0] ??
    DEFAULT_COMMISSION_TIERS[0];

  if (typeof monthlyResolvedCountOrPerf === 'object' && monthlyResolvedCountOrPerf !== null) {
    const resolvedPct = getSpecialistCommissionPercent(monthlyResolvedCountOrPerf);
    if (resolvedPct >= PRICING_CONFIG.commission.incentiveMaxPercent) {
      return (
        config.commissionTiers.find((t) => t.id === 'incentive_elite') ?? {
          ...DEFAULT_COMMISSION_TIERS[2],
          commissionPercent: resolvedPct,
        }
      );
    }
    if (resolvedPct >= PRICING_CONFIG.commission.incentiveMinPercent) {
      return (
        config.commissionTiers.find((t) => t.id === 'incentive_fast') ?? {
          ...DEFAULT_COMMISSION_TIERS[1],
          commissionPercent: resolvedPct,
        }
      );
    }
    return baseTier;
  }

  return baseTier;
}

/**
 * Calculates technician earnings on NET revenue after payment gateway fees
 * and operational cost per ticket.
 */
export function computeNetCommissionBreakdown(input: {
  grossUsd: number;
  commissionPercent: number;
  feeConfig?: BusinessFeeConfig;
}): NetCommissionBreakdown {
  const feeConfig = input.feeConfig ?? activeBusinessConfig.feeConfig;
  const grossUsd = Math.max(0, roundUsd(input.grossUsd));
  const commissionPercent = Math.min(100, Math.max(0, Number(input.commissionPercent) || 0));

  if (grossUsd <= 0) {
    return {
      grossUsd: 0,
      paymentFeeUsd: 0,
      operationalCostUsd: 0,
      netDistributableUsd: 0,
      commissionPercent,
      technicianPayoutUsd: 0,
      platformMarginUsd: 0,
    };
  }

  const rawPaymentFee =
    grossUsd * (feeConfig.paymentFeePercent / 100) + feeConfig.paymentFeeFixedUsd;
  const paymentFeeUsd = Math.min(grossUsd, roundUsd(rawPaymentFee));
  const remainingAfterPayment = Math.max(0, roundUsd(grossUsd - paymentFeeUsd));
  const operationalCostUsd = Math.min(
    remainingAfterPayment,
    roundUsd(feeConfig.operationalCostUsd)
  );
  const netDistributableUsd = Math.max(
    0,
    roundUsd(grossUsd - paymentFeeUsd - operationalCostUsd)
  );
  const technicianPayoutUsd = roundUsd((netDistributableUsd * commissionPercent) / 100);
  const platformMarginUsd = Math.max(
    0,
    roundUsd(netDistributableUsd - technicianPayoutUsd)
  );

  return {
    grossUsd,
    paymentFeeUsd,
    operationalCostUsd,
    netDistributableUsd,
    commissionPercent,
    technicianPayoutUsd,
    platformMarginUsd,
  };
}
