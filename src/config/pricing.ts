/**
 * Fuente única de verdad para tarifas, planes por tiempo y esquema de comisiones
 * de Remote Support 365 (ES / EN).
 *
 * INSTRUCCIÓN DE EDICIÓN:
 * Modifica únicamente las constantes marcadas con [EDITABLE] para actualizar
 * automáticamente toda la landing, el asistente IA, el checkout y /red-especialistas.
 */

export type SupportedLocale = 'es' | 'en';

export type TimePlanId = 'session_30' | 'session_50' | 'session_60';

export interface TimePlanConfig {
  id: TimePlanId;
  durationMinutes: number;
  priceUsd: number;
  isBasePlan?: boolean;
  label: Record<SupportedLocale, string>;
  description: Record<SupportedLocale, string>;
}

export interface SpecialistCommissionConfig {
  basePercent: number;
  incentiveMinPercent: number;
  incentiveMaxPercent: number;
  minRatingStars: number;
  maxRatingStars: number;
  fastResponseTargetMinutes: number;
  calculationBasis: Record<SupportedLocale, string>;
}

export const PRICING_CONFIG = {
  currency: 'USD' as const,

  /** [EDITABLE] Precio base del ticket (sesión de hasta 30 minutos) */
  baseTicketUsd: 25,

  /** [EDITABLE] Planes por tiempo recomendados tras el diagnóstico gratuito */
  plans: {
    session_30: {
      id: 'session_30',
      durationMinutes: 30,
      priceUsd: 25, // [EDITABLE] Base fija: 25 USD
      isBasePlan: true,
      label: {
        es: 'Sesión 30 min',
        en: '30-min Session',
      },
      description: {
        es: 'Ideal para incidencias puntuales, correo, Wi-Fi o impresoras.',
        en: 'Ideal for quick fixes, email, Wi-Fi, or printer issues.',
      },
    },
    session_50: {
      id: 'session_50',
      durationMinutes: 50,
      priceUsd: 40, // [EDITABLE] Ajusta aquí el precio del plan de 50 min
      label: {
        es: 'Sesión 50 min',
        en: '50-min Session',
      },
      description: {
        es: 'Optimización profunda, limpieza de malware o fallos de sistema.',
        en: 'Deep optimization, malware removal, or system errors.',
      },
    },
    session_60: {
      id: 'session_60',
      durationMinutes: 60,
      priceUsd: 50, // [EDITABLE] Ajusta aquí el precio del plan de 60 min
      label: {
        es: 'Sesión 60 min',
        en: '60-min Session',
      },
      description: {
        es: 'Casos complejos: BSOD, VPN corporativa o recuperación de archivos.',
        en: 'Complex cases: BSOD, corporate VPN, or file recovery.',
      },
    },
  } satisfies Record<TimePlanId, TimePlanConfig>,

  /** [EDITABLE] Tarifa menor opcional para casos de hardware dañado o falta de cooperación */
  hardwareDiagnosticFeeUsd: 10,

  /** [EDITABLE] Bandera de activación para captura parcial diagnóstica (desactivada: void $0 vigente) */
  hardwareDiagnosticFeeEnabled: false,

  /** [EDITABLE] Esquema real de comisiones para especialistas independientes */
  commission: {
    basePercent: 55,
    incentiveMinPercent: 58,
    incentiveMaxPercent: 60,
    minRatingStars: 4,
    maxRatingStars: 5,
    fastResponseTargetMinutes: 5,
    calculationBasis: {
      es: 'Calculado sobre el neto del caso resuelto',
      en: 'Calculated on the net amount of the resolved case',
    },
  } satisfies SpecialistCommissionConfig,

  /** Textos oficiales de métodos de pago (ES / EN) */
  paymentSecurityCopy: {
    es: 'Pago seguro con cifrado. Procesado por Stripe, PayPal y Google Pay.',
    en: 'Encrypted secure payment. Processed by Stripe, PayPal, and Google Pay.',
  },
} as const;

export function formatUsd(amount: number): string {
  return `$${amount} USD`;
}

export function getFromBasePriceCopy(locale: SupportedLocale): string {
  return locale === 'en'
    ? `From ${formatUsd(PRICING_CONFIG.baseTicketUsd)}`
    : `Desde ${formatUsd(PRICING_CONFIG.baseTicketUsd)}`;
}

export function getTimePlanPriceUsd(planId: TimePlanId): number {
  return PRICING_CONFIG.plans[planId].priceUsd;
}

export function getSpecialistCommissionPercent(params: {
  ratingStars?: number;
  avgResponseMinutes?: number;
  highDemandEligible?: boolean;
}): number {
  const {
    basePercent,
    incentiveMinPercent,
    incentiveMaxPercent,
    minRatingStars,
    fastResponseTargetMinutes,
  } = PRICING_CONFIG.commission;

  const meetsRating = (params.ratingStars ?? 0) >= minRatingStars;
  const meetsSpeed =
    params.avgResponseMinutes !== undefined &&
    params.avgResponseMinutes <= fastResponseTargetMinutes;

  if (meetsRating && meetsSpeed && params.highDemandEligible) {
    return (params.ratingStars ?? 0) >= 4.8 ? incentiveMaxPercent : incentiveMinPercent;
  }

  return basePercent;
}
