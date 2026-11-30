import type {
  AgentInstallType,
  AppView,
  CategoryOption,
  ClosureChecklistKey,
  ClosureChecklistState,
  DashboardMetrics,
  DispatchMode,
  HardwareDiagnosisReport,
  IssueCategory,
  MemberTierType,
  NetTechnicianPayoutBreakdown,
  OperatingSystem,
  OrganizationMember,
  PaymentGateway,
  PaymentStatus,
  PriceAdjustmentProposal,
  RemoteSessionRecord,
  ResolutionOutcome,
  ServiceTier,
  SupportTicket,
  TechnicianAvailability,
  TechnicianCommissionTier,
  TechnicianSpecialty,
  TicketPriority,
  TicketStatus,
  UnassignedPoolTicket,
  ValidationResult,
  WizardDraft,
} from '../types/support';
import {
  computeNetCommissionBreakdown,
  getActiveBusinessConfig,
  getConfiguredCommissionTier,
  getConfiguredTierPriceUsd,
} from '../config/businessConfig';
import { PRICING_CONFIG } from '../config/pricing';

export const FIXED_SERVICE_PRICE_USD = PRICING_CONFIG.baseTicketUsd;
export const LEGAL_TERMS_VERSION = 'v1.0-2026';
export const NDA_CLIENT_VERSION = 'NDA-CLIENT-v1.0-2026';
export const NDA_TECH_VERSION = 'NDA-TECH-v1.0-2026';
export const ADULT_RESTRICTION_ERROR =
  'Remote Support 365 está disponible únicamente para personas mayores de 18 años.';

export const SERVICE_TIER_PRICES: Record<ServiceTier, number> = {
  session_30: getActiveBusinessConfig().serviceTiers[0]?.priceUsd ?? PRICING_CONFIG.plans.session_30.priceUsd,
  session_50: getActiveBusinessConfig().serviceTiers[1]?.priceUsd ?? PRICING_CONFIG.plans.session_50.priceUsd,
  session_60: getActiveBusinessConfig().serviceTiers[2]?.priceUsd ?? PRICING_CONFIG.plans.session_60.priceUsd,
  'Express $15': 15,
  'Optimización $29': 29,
  'Avanzado $39': 39,
  'Pyme Esencial $39/mes': getActiveBusinessConfig().pymePlans[0]?.priceUsd ?? 39,
  'Pyme Corporativo $79/mes': getActiveBusinessConfig().pymePlans[1]?.priceUsd ?? 79,
};

export const SERVICE_TIER_OPTIONS = getActiveBusinessConfig().serviceTiers;

export const PYME_PLANS = getActiveBusinessConfig().pymePlans;

export const SAAS_PLANS = getActiveBusinessConfig().saasPlans;

export const CATEGORY_OPTIONS: CategoryOption[] = [
  {
    id: 'Windows lento o bajo rendimiento',
    label: 'Windows lento o con bajo rendimiento',
    summary:
      'Dejamos tu equipo rápido y fluido al encender, sin trabas ni programas que frenan tu trabajo.',
    typicalResolutionTime: '25–35 min',
    suggestedTier: 'session_50',
    examples: ['Tarda en encender', 'Se congela al abrir apps', 'Ventilador al máximo'],
  },
  {
    id: 'Aplicaciones que no arrancan',
    label: 'Aplicaciones que no arrancan o se cierran',
    summary:
      'Hacemos que tus programas vuelvan a abrir normalmente sin cierres inesperados ni mensajes de error.',
    typicalResolutionTime: '15–25 min',
    suggestedTier: 'session_30',
    examples: ['Programa no abre', 'Se cierra solo', 'Error al instalar'],
  },
  {
    id: 'Pantallazos azules (BSOD)',
    label: 'Pantallazos azules o reinicios inesperados',
    summary:
      'Identificamos la causa de los reinicios repentinos o pantallas azules y devolvemos estabilidad a tu equipo.',
    typicalResolutionTime: '30–45 min',
    suggestedTier: 'session_60',
    examples: ['Pantalla azul repentina', 'Se reinicia solo', 'Se apaga trabajando'],
  },
  {
    id: 'Problemas de Wi-Fi o red',
    label: 'Problemas de conexión Wi-Fi o red',
    summary:
      'Recuperamos tu conexión estable a internet y red local sin cortes durante videollamadas o trabajo.',
    typicalResolutionTime: '15–25 min',
    suggestedTier: 'session_30',
    examples: ['Sin acceso a internet', 'Wi-Fi se desconecta', 'Red lenta en tu PC'],
  },
  {
    id: 'Errores de Microsoft 365 y Outlook',
    label: 'Errores de Microsoft 365 y Outlook',
    summary:
      'Dejamos Outlook, Word, Excel y OneDrive funcionando al día sin perder tus correos ni archivos.',
    typicalResolutionTime: '20–30 min',
    suggestedTier: 'session_30',
    examples: ['Outlook no abre', 'Pide contraseña sin parar', 'Activar Microsoft 365'],
  },
  {
    id: 'Configuración de impresoras',
    label: 'Configuración de impresoras',
    summary:
      'Dejamos tu impresora conectada por Wi-Fi o cable e imprimiendo tus documentos al instante.',
    typicalResolutionTime: '15–25 min',
    suggestedTier: 'session_30',
    examples: ['Aparece sin conexión', 'Documentos atascados', 'Instalar en PC nueva'],
  },
  {
    id: 'Eliminación de malware y virus',
    label: 'Eliminación de malware y virus',
    summary:
      'Limpiamos anuncios invasivos, ventanas sospechosas y virus protegiendo tus archivos personales.',
    typicalResolutionTime: '25–40 min',
    suggestedTier: 'session_50',
    examples: ['Ventanas emergentes', 'Navegador con publicidad', 'Sospecha de virus'],
  },
  {
    id: 'Recuperación de archivos',
    label: 'Recuperación de archivos',
    summary:
      'Te ayudamos a rescatar documentos, fotos o carpetas borradas por error y respaldarlas de forma segura.',
    typicalResolutionTime: '35–50 min',
    suggestedTier: 'session_60',
    examples: ['Archivos borrados', 'USB o disco no abre', 'Respaldo seguro'],
  },
  {
    id: 'Actualizaciones de Windows',
    label: 'Problemas de actualizaciones de Windows',
    summary:
      'Desbloqueamos actualizaciones atascadas o que fallan al reiniciar para que tu PC vuelva a operar normal.',
    typicalResolutionTime: '25–40 min',
    suggestedTier: 'session_50',
    examples: ['Atascado actualizando', 'Falla al reiniciar', 'Error tras actualizar'],
  },
  {
    id: 'VPN y acceso remoto',
    label: 'Configuración de VPN y acceso remoto',
    summary:
      'Configuramos tu acceso seguro a la oficina o teletrabajo para que te conectes sin bloqueos.',
    typicalResolutionTime: '25–40 min',
    suggestedTier: 'session_60',
    examples: ['VPN no conecta', 'Acceso al trabajo', 'Escritorio remoto'],
  },
];

export const CATEGORY_SUGGESTED_TIER_MAP: Record<IssueCategory, ServiceTier> = {
  'Windows lento o bajo rendimiento': 'session_50',
  'Aplicaciones que no arrancan': 'session_30',
  'Pantallazos azules (BSOD)': 'session_60',
  'Problemas de Wi-Fi o red': 'session_30',
  'Errores de Microsoft 365 y Outlook': 'session_30',
  'Configuración de impresoras': 'session_30',
  'Eliminación de malware y virus': 'session_50',
  'Recuperación de archivos': 'session_60',
  'Actualizaciones de Windows': 'session_50',
  'VPN y acceso remoto': 'session_60',
  Impresoras: 'session_30',
  'Correo/Office': 'session_30',
  'Sistema Operativo/Lentitud': 'session_50',
  'Redes/Wi-Fi': 'session_30',
  Otro: 'session_30',
};

export function getSuggestedTierForCategory(category: IssueCategory): ServiceTier {
  return CATEGORY_SUGGESTED_TIER_MAP[category] ?? 'session_30';
}

export function getOsCompatibleCategory(
  category: IssueCategory,
  osType: OperatingSystem | null | undefined
): IssueCategory {
  if (!osType || osType === 'Windows') {
    return category;
  }
  if (
    category === 'Windows lento o bajo rendimiento' ||
    category === 'Actualizaciones de Windows'
  ) {
    return 'Sistema Operativo/Lentitud';
  }
  return category;
}

export function formatCategoryForOs(
  category: IssueCategory | string,
  osType?: OperatingSystem | null
): string {
  if (!osType || osType === 'Windows') {
    return category;
  }

  if (osType === 'Mac') {
    if (
      category === 'Windows lento o bajo rendimiento' ||
      category === 'Sistema Operativo/Lentitud'
    ) {
      return 'macOS lento o bajo rendimiento';
    }
    if (category === 'Actualizaciones de Windows') {
      return 'Actualizaciones de macOS';
    }
    if (category === 'Pantallazos azules (BSOD)') {
      return 'Reinicios inesperados / Kernel Panic';
    }
  }

  if (osType === 'Linux') {
    if (
      category === 'Windows lento o bajo rendimiento' ||
      category === 'Sistema Operativo/Lentitud'
    ) {
      return 'Linux lento o alto consumo';
    }
    if (category === 'Actualizaciones de Windows') {
      return 'Actualizaciones y paquetes del sistema';
    }
    if (category === 'Pantallazos azules (BSOD)') {
      return 'Fallos de arranque o Kernel Panic';
    }
  }

  if (osType === 'Mobile') {
    if (
      category === 'Windows lento o bajo rendimiento' ||
      category === 'Sistema Operativo/Lentitud'
    ) {
      return 'Dispositivo móvil lento o sin espacio';
    }
    if (category === 'Actualizaciones de Windows') {
      return 'Actualizaciones del sistema móvil';
    }
    if (category === 'Pantallazos azules (BSOD)') {
      return 'Reinicios o bloqueos del dispositivo';
    }
  }

  return category;
}

const CATEGORY_TO_SPECIALTIES: Record<IssueCategory, TechnicianSpecialty[]> = {
  'Windows lento o bajo rendimiento': ['Windows & BSOD'],
  'Aplicaciones que no arrancan': ['Windows & BSOD'],
  'Pantallazos azules (BSOD)': ['Windows & BSOD'],
  'Problemas de Wi-Fi o red': ['Redes & VPN'],
  'Errores de Microsoft 365 y Outlook': ['Microsoft 365 & Outlook'],
  'Configuración de impresoras': ['Impresoras'],
  'Eliminación de malware y virus': ['Seguridad & Malware'],
  'Recuperación de archivos': ['Recuperación de Datos'],
  'Actualizaciones de Windows': ['Windows & BSOD'],
  'VPN y acceso remoto': ['Redes & VPN'],
  Impresoras: ['Impresoras'],
  'Correo/Office': ['Microsoft 365 & Outlook'],
  'Sistema Operativo/Lentitud': ['Windows & BSOD'],
  'Redes/Wi-Fi': ['Redes & VPN'],
  Otro: ['Windows & BSOD'],
};

export function matchTechnicianForTicket(
  ticket: Pick<SupportTicket, 'os_type' | 'category'>,
  member: Pick<OrganizationMember, 'specialties' | 'full_name'>
): {
  compatible: boolean;
  score: number;
  reason: string;
  matchedSpecialties: TechnicianSpecialty[];
} {
  const specialties = Array.isArray(member.specialties) ? member.specialties : [];
  const rawCategorySpecs = CATEGORY_TO_SPECIALTIES[ticket.category] ?? [];
  const categorySpecs: TechnicianSpecialty[] =
    ticket.os_type === 'Windows'
      ? rawCategorySpecs
      : rawCategorySpecs.filter((spec) => spec !== 'Windows & BSOD');

  const matchedSpecialties: TechnicianSpecialty[] = [];

  if (ticket.os_type === 'Mac') {
    if (!specialties.includes('Soporte macOS')) {
      return {
        compatible: false,
        score: 0,
        reason: 'Requiere especialidad Soporte macOS.',
        matchedSpecialties: [],
      };
    }
    matchedSpecialties.push('Soporte macOS');
  } else if (ticket.os_type === 'Linux') {
    if (!specialties.includes('Soporte Linux & Servidores')) {
      return {
        compatible: false,
        score: 0,
        reason: 'Requiere especialidad Soporte Linux & Servidores.',
        matchedSpecialties: [],
      };
    }
    matchedSpecialties.push('Soporte Linux & Servidores');
  } else if (ticket.os_type === 'Windows') {
    const requiresWindowsOs =
      ticket.category === 'Pantallazos azules (BSOD)' ||
      ticket.category === 'Actualizaciones de Windows' ||
      ticket.category === 'Windows lento o bajo rendimiento';

    if (requiresWindowsOs && !specialties.includes('Windows & BSOD')) {
      return {
        compatible: false,
        score: 0,
        reason: 'Requiere especialidad Windows & BSOD.',
        matchedSpecialties: [],
      };
    }
    if (specialties.includes('Windows & BSOD')) {
      matchedSpecialties.push('Windows & BSOD');
    }
  }

  for (const spec of categorySpecs) {
    if (specialties.includes(spec) && !matchedSpecialties.includes(spec)) {
      matchedSpecialties.push(spec);
    }
  }

  if (ticket.os_type === 'Windows' && matchedSpecialties.length === 0) {
    return {
      compatible: false,
      score: 0,
      reason: `Sin especialidad Windows o ${categorySpecs[0] ?? 'categoría compatible'}.`,
      matchedSpecialties: [],
    };
  }

  const matchedCategory = categorySpecs.some((spec) => specialties.includes(spec));
  const score =
    (ticket.os_type === 'Mac' || ticket.os_type === 'Linux' || specialties.includes('Windows & BSOD')
      ? 60
      : 30) + (matchedCategory ? 40 : 0);

  return {
    compatible: true,
    score,
    reason:
      matchedSpecialties.length > 0
        ? `Compatible: ${matchedSpecialties.join(' · ')}`
        : `Compatible con ${ticket.os_type}`,
    matchedSpecialties,
  };
}

export const INITIAL_WIZARD_DRAFT: WizardDraft = {
  step: 1,
  category: null,
  operatingSystem: null,
  serviceTier: 'session_30',
  billingMode: 'one_time',
  description: '',
  clientName: '',
  clientEmail: '',
  birthDate: '',
  termsAccepted: false,
  marketingOptIn: false,
  aiTriage: null,
};

export function generateTicketCode(randomFn: () => number = Math.random): string {
  const numericPart = Math.floor(1000 + randomFn() * 9000);
  return `RS-${numericPart}`;
}

export function generateUuid(randomFn: () => number = Math.random): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const hex = () => Math.floor(randomFn() * 0xffff).toString(16).padStart(4, '0');
  return `${hex()}${hex()}-${hex()}-4${hex().slice(1)}-8${hex().slice(1)}-${hex()}${hex()}${hex()}`;
}

export function isValidUuid(value: string | null | undefined): boolean {
  if (!value) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value.trim()
  );
}

export function getServiceTierPriceUsd(tier: ServiceTier): number {
  return (
    getConfiguredTierPriceUsd(tier, undefined, getActiveBusinessConfig()) ??
    SERVICE_TIER_PRICES[tier] ??
    getActiveBusinessConfig().serviceTiers[0]?.priceUsd ??
    FIXED_SERVICE_PRICE_USD
  );
}

export { computeNetCommissionBreakdown };

export function getInitials(name: string | null | undefined): string {
  const parts = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'RS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function deriveTicketPriority(ticket: SupportTicket): TicketPriority {
  if (ticket.priority) return ticket.priority;
  if (
    ticket.service_tier === 'session_60' ||
    ticket.service_tier === 'Avanzado $39' ||
    ticket.service_tier === 'Pyme Corporativo $79/mes' ||
    ticket.status === 'in_progress'
  ) {
    return 'high';
  }
  if (
    ticket.service_tier === 'session_50' ||
    ticket.service_tier === 'Optimización $29' ||
    ticket.service_tier === 'Pyme Esencial $39/mes' ||
    ticket.status === 'ready_to_connect'
  ) {
    return 'medium';
  }
  return 'low';
}

export function getPriorityMeta(priority: TicketPriority): {
  label: string;
  badgeClass: string;
} {
  switch (priority) {
    case 'high':
      return {
        label: 'ALTA',
        badgeClass: 'bg-[#FEE2E2] text-[#DC2626]',
      };
    case 'medium':
      return {
        label: 'MEDIA',
        badgeClass: 'bg-[#FEF3C7] text-amber-800',
      };
    case 'low':
      return {
        label: 'BAJA',
        badgeClass: 'bg-[#E0F2FE] text-sky-800',
      };
  }
}

const PRIORITY_URGENCY_RANK: Record<TicketPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

const ACTIVE_STATUS_SLA_RANK: Record<TicketStatus, number> = {
  ready_to_connect: 0,
  in_progress: 1,
  reconnecting_standby: 2,
  waiting_payment: 3,
  pending_client_confirmation: 4,
  paused_disconnected: 5,
  paused_connection_lost: 6,
  resolved: 7,
  closed_hardware_fault: 8,
  closed_partial: 9,
  refunded: 10,
};

export function sortTicketsByUrgencyAndSla(
  tickets: SupportTicket[]
): SupportTicket[] {
  return [...tickets].sort((a, b) => {
    const aResolved =
      a.status === 'resolved' ||
      a.status === 'closed_hardware_fault' ||
      a.status === 'closed_partial' ||
      a.status === 'refunded'
        ? 1
        : 0;
    const bResolved =
      b.status === 'resolved' ||
      b.status === 'closed_hardware_fault' ||
      b.status === 'closed_partial' ||
      b.status === 'refunded'
        ? 1
        : 0;
    if (aResolved !== bResolved) {
      return aResolved - bResolved;
    }

    if (aResolved === 0) {
      const aPriority = PRIORITY_URGENCY_RANK[deriveTicketPriority(a)];
      const bPriority = PRIORITY_URGENCY_RANK[deriveTicketPriority(b)];
      if (aPriority !== bPriority) {
        return aPriority - bPriority;
      }

      const aStatusRank = ACTIVE_STATUS_SLA_RANK[a.status] ?? 99;
      const bStatusRank = ACTIVE_STATUS_SLA_RANK[b.status] ?? 99;
      if (aStatusRank !== bStatusRank) {
        return aStatusRank - bStatusRank;
      }

      const aCreated = Date.parse(a.created_at) || 0;
      const bCreated = Date.parse(b.created_at) || 0;
      if (aCreated !== bCreated) {
        return aCreated - bCreated;
      }
      return a.ticket_code.localeCompare(b.ticket_code);
    }

    const aClosed = Date.parse(a.resolved_at ?? a.created_at) || 0;
    const bClosed = Date.parse(b.resolved_at ?? b.created_at) || 0;
    return bClosed - aClosed;
  });
}

export function formatElapsedSessionDuration(
  startedAtIso: string | null | undefined,
  nowMs: number = Date.now()
): string {
  const startMs = startedAtIso ? Date.parse(startedAtIso) : Number.NaN;
  if (Number.isNaN(startMs)) return '00:00';
  const totalSeconds = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function getStatusBadgeClass(status: TicketStatus): string {
  switch (status) {
    case 'in_progress':
      return 'bg-[#DBEAFE] text-[#1D4ED8]';
    case 'ready_to_connect':
      return 'bg-[#D1FAE5] text-emerald-800';
    case 'waiting_payment':
      return 'bg-[#FEF3C7] text-amber-800';
    case 'reconnecting_standby':
      return 'bg-amber-100 text-amber-900';
    case 'paused_disconnected':
    case 'paused_connection_lost':
      return 'bg-amber-100 text-amber-900';
    case 'pending_client_confirmation':
      return 'bg-indigo-100 text-indigo-800';
    case 'resolved':
      return 'bg-[#D1FAE5] text-emerald-800';
    case 'closed_hardware_fault':
      return 'bg-rose-100 text-rose-800';
    case 'closed_partial':
      return 'bg-slate-200 text-slate-800';
    case 'refunded':
      return 'bg-slate-200 text-slate-700';
  }
}

export function normalizeRustDeskId(input: string): string {
  return input.replace(/\D/g, '').slice(0, 9);
}

export function formatRustDeskId(rawCode: string | null | undefined): string {
  if (!rawCode) return '';
  const digits = normalizeRustDeskId(rawCode);
  if (digits.length !== 9) return digits;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`;
}

export function validateRustDeskId(input: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = normalizeRustDeskId(input);
  if (normalized.length !== 9) {
    return {
      valid: false,
      normalized,
      error: 'El ID de RustDesk debe contener exactamente 9 dígitos numéricos.',
    };
  }
  return { valid: true, normalized };
}

export function buildRustDeskDeepLink(
  rustdeskId: string | null | undefined
): string | null {
  if (!rustdeskId) return null;
  const digits = normalizeRustDeskId(rustdeskId);
  if (digits.length !== 9) return null;
  return `rustdesk://connection/new/${digits}`;
}

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function calculateAgeFromBirthDate(
  birthDateIso: string | null | undefined,
  referenceDate: Date = new Date()
): number | null {
  if (!birthDateIso) return null;
  const match = birthDateIso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }

  const refYear = referenceDate.getUTCFullYear();
  const refMonth = referenceDate.getUTCMonth() + 1;
  const refDay = referenceDate.getUTCDate();
  if (
    year > refYear ||
    (year === refYear && (month > refMonth || (month === refMonth && day > refDay)))
  ) {
    return null;
  }

  let age = refYear - year;
  if (refMonth < month || (refMonth === month && refDay < day)) {
    age -= 1;
  }
  return age;
}

export function isAdultBirthDate(
  birthDateIso: string | null | undefined,
  referenceDate: Date = new Date()
): boolean {
  const age = calculateAgeFromBirthDate(birthDateIso, referenceDate);
  return age !== null && age >= 18;
}

export function validateStep1(draft: WizardDraft): ValidationResult {
  const errors: Record<string, string> = {};
  if (!draft.category) {
    errors.category = 'Selecciona una categoría para continuar con el diagnóstico.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateStep2(draft: WizardDraft): ValidationResult {
  const errors: Record<string, string> = {};
  if (!draft.operatingSystem) {
    errors.operatingSystem =
      'Selecciona tu sistema operativo (Windows, Mac, Linux o Mobile).';
  }
  const desc = draft.description.trim();
  if (desc.length < 10) {
    errors.description =
      'Describe brevemente el problema (mínimo 10 caracteres para preparar al técnico).';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateStep3(
  draft: WizardDraft,
  lang: 'es' | 'en' = 'es'
): ValidationResult {
  const errors: Record<string, string> = {};
  if (draft.clientName.trim().length < 2) {
    errors.clientName =
      lang === 'en'
        ? 'Enter your full name to create the ticket.'
        : 'Ingresa tu nombre completo para emitir el ticket.';
  }
  if (!isValidEmail(draft.clientEmail)) {
    errors.clientEmail =
      lang === 'en'
        ? 'Enter a valid email address to receive your confirmation.'
        : 'Ingresa un correo electrónico válido para recibir el comprobante.';
  }
  const age = calculateAgeFromBirthDate(draft.birthDate);
  if (age === null) {
    errors.birthDate =
      lang === 'en'
        ? 'Enter a valid date of birth to confirm you are 18 or older.'
        : 'Ingresa tu fecha de nacimiento válida para verificar la mayoría de edad (+18 años).';
  } else if (age < 18) {
    errors.birthDate =
      lang === 'en'
        ? 'Remote Support 365 is only available to adults aged 18 and older.'
        : ADULT_RESTRICTION_ERROR;
  }
  if (!draft.termsAccepted) {
    errors.termsAccepted =
      lang === 'en'
        ? 'You must accept the Terms of Service, Privacy Policy, Confidentiality Agreement (NDA), and Refund Policy.'
        : 'Debes aceptar los Términos y Condiciones, la Política de Privacidad, el Acuerdo de Confidencialidad (NDA) y la Política de Reembolsos.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function deriveInitialDiagnosisSummary(
  category: IssueCategory,
  osType: OperatingSystem,
  problemDescription: string
): string {
  const isMac = osType === 'Mac';
  const isLinux = osType === 'Linux';
  const isMobile = osType === 'Mobile';

  const map: Record<IssueCategory, string> = {
    'Windows lento o bajo rendimiento': isMac
      ? 'Protocolo sugerido (Mac): Auditar Monitor de Actividad, ítems de inicio de sesión, almacenamiento APFS y procesos en segundo plano.'
      : isLinux
      ? 'Protocolo sugerido (Linux): Auditar consumo de CPU/RAM (top/htop), servicios systemd y espacio en particiones.'
      : isMobile
      ? 'Protocolo sugerido (Mobile): Revisar almacenamiento disponible, caché de aplicaciones y procesos activos en segundo plano.'
      : 'Protocolo sugerido (Windows): Auditar Administrador de Tareas, programas de inicio, uso de disco/RAM y servicios en segundo plano.',
    'Aplicaciones que no arrancan': isMac
      ? 'Protocolo sugerido (Mac): Revisar reportes de cierre en Consola, permisos en Privacidad y Seguridad e integridad del paquete .app.'
      : isLinux
      ? 'Protocolo sugerido (Linux): Revisar dependencias en terminal, logs de journalctl y permisos de ejecución.'
      : isMobile
      ? 'Protocolo sugerido (Mobile): Validar permisos de la app, limpiar caché y verificar compatibilidad de versión.'
      : 'Protocolo sugerido (Windows): Verificar librerías Runtime/DLL, registros de fallos de aplicación y permisos de ejecución.',
    'Pantallazos azules (BSOD)': isMac
      ? 'Protocolo sugerido (Mac): Analizar reportes de Kernel Panic, extensiones del sistema y salud de almacenamiento.'
      : isLinux
      ? 'Protocolo sugerido (Linux): Analizar logs de kernel (dmesg/journalctl), módulos y estabilidad de memoria.'
      : isMobile
      ? 'Protocolo sugerido (Mobile): Analizar historial de reinicios, temperatura del equipo y conflictos de software.'
      : 'Protocolo sugerido (Windows): Analizar archivos Minidump/volcados de memoria, controladores críticos y estabilidad del sistema.',
    'Problemas de Wi-Fi o red': `Protocolo sugerido (${osType}): Validar adaptador de red, concesión DHCP, resolución DNS y estabilidad de puerta de enlace.`,
    'Errores de Microsoft 365 y Outlook': `Protocolo sugerido (${osType}): Verificar credenciales Modern Auth, estado de licencia Microsoft 365 y reparación de perfil.`,
    'Configuración de impresoras': isMac
      ? 'Protocolo sugerido (Mac): Inspeccionar cola de impresión CUPS, AirPrint o controlador oficial y conectividad de red.'
      : `Protocolo sugerido (${osType}): Inspeccionar cola de impresión, controlador oficial y puerto TCP/IP o USB.`,
    'Eliminación de malware y virus': `Protocolo sugerido (${osType}): Ejecutar desinfección profunda, depurar extensiones sospechosas del navegador y reforzar protección.`,
    'Recuperación de archivos': `Protocolo sugerido (${osType}): Evaluar volumen afectado en modo seguro de lectura, rescatar documentos y respaldar en ruta segura.`,
    'Actualizaciones de Windows': isMac
      ? 'Protocolo sugerido (Mac): Verificar espacio libre para actualización de macOS, descarga del instalador y estado de reinicio.'
      : isLinux
      ? 'Protocolo sugerido (Linux): Reparar gestor de paquetes, limpiar bloqueos pendientes y validar kernel instalado.'
      : 'Protocolo sugerido (Windows): Limpiar caché de SoftwareDistribution, reparar componentes de Windows Update o revertir parches fallidos.',
    'VPN y acceso remoto': `Protocolo sugerido (${osType}): Configurar túnel VPN corporativo, reglas de acceso remoto seguro y rutas DNS privadas.`,
    Impresoras: isMac
      ? 'Protocolo sugerido (Mac): Inspeccionar cola CUPS / AirPrint, controlador activo y puerto de red.'
      : `Protocolo sugerido (${osType}): Inspeccionar cola de impresión, controlador activo y puerto TCP/IP.`,
    'Correo/Office': `Protocolo sugerido (${osType}): Verificar credenciales OAuth2/IMAP, caché de perfil y estado de licencia Microsoft 365.`,
    'Sistema Operativo/Lentitud': isMac
      ? 'Protocolo sugerido (Mac): Auditar Monitor de Actividad, ítems de inicio, disco APFS y actualizaciones pendientes de macOS.'
      : isLinux
      ? 'Protocolo sugerido (Linux): Auditar consumo de CPU/disco, servicios systemd y cola de paquetes.'
      : isMobile
      ? 'Protocolo sugerido (Mobile): Revisar almacenamiento, caché de aplicaciones y consumo en segundo plano.'
      : `Protocolo sugerido (${osType}): Auditar consumo de CPU/disco, servicios en segundo plano y cola de actualizaciones.`,
    'Redes/Wi-Fi': `Protocolo sugerido (${osType}): Validar adaptador de red, resolución DNS, puerta de enlace y túnel VPN.`,
    Otro: `Protocolo sugerido (${osType}): Diagnóstico guiado de software, periféricos y permisos del sistema.`,
  };
  const snippet = problemDescription.trim().slice(0, 90);
  return `${map[category]} Contexto reportado: "${snippet}${
    problemDescription.trim().length > 90 ? '...' : ''
  }"`;
}

export function generateSessionToken(randomFn?: () => number): string {
  if (!randomFn) {
    if (typeof globalThis.crypto?.getRandomValues !== 'function') {
      throw new Error('No hay un generador criptográfico seguro para crear la sesión.');
    }
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  const random = randomFn;
  const partA = generateUuid(random).replace(/-/g, '');
  const partB = generateUuid(random).replace(/-/g, '');
  return `${partA}${partB}`;
}

export function createTicketFromDraft(
  draft: WizardDraft,
  options?: {
    nowIso?: string;
    randomFn?: () => number;
    organizationId?: string;
    organizationName?: string;
  }
): SupportTicket {
  if (!draft.category || !draft.operatingSystem) {
    throw new Error('Cannot create ticket without category and operatingSystem');
  }
  const explicitRandomFn = options?.randomFn;
  const randomFn = explicitRandomFn ?? Math.random;
  const created_at = options?.nowIso ?? new Date().toISOString();
  const normalizedCategory = getOsCompatibleCategory(
    draft.category,
    draft.operatingSystem
  );
  const aiSummary =
    draft.aiTriage?.preDiagnosis ??
    deriveInitialDiagnosisSummary(
      normalizedCategory,
      draft.operatingSystem,
      draft.description
    );

  const billingMode = draft.billingMode ?? 'one_time';
  const birthDate = draft.birthDate?.trim() || null;
  const adultVerified = birthDate ? isAdultBirthDate(birthDate) : false;

  return {
    id: generateUuid(randomFn),
    ticket_code: generateTicketCode(randomFn),
    organization_id: options?.organizationId ?? '00000000-0000-4000-8000-000000000001',
    organization_name:
      options?.organizationName ?? 'Mi organización',
    category: normalizedCategory,
    os_type: draft.operatingSystem,
    service_tier: draft.serviceTier,
    billing_mode: billingMode,
    priority:
      draft.serviceTier === 'session_60' ||
      draft.serviceTier === 'Avanzado $39' ||
      draft.serviceTier === 'Pyme Corporativo $79/mes'
        ? 'high'
        : draft.serviceTier === 'session_50' ||
          draft.serviceTier === 'Optimización $29' ||
          draft.serviceTier === 'Pyme Esencial $39/mes'
        ? 'medium'
        : 'low',
    problem_description: draft.description.trim(),
    ai_diagnosis_summary: aiSummary,
    ai_diagnosis: draft.aiTriage ?? null,
    human_reviewed_at: null,
    human_reviewed_by: null,
    client_name: draft.clientName.trim(),
    client_email: draft.clientEmail.trim().toLowerCase(),
    client_birth_date: birthDate,
    is_adult_verified: adultVerified,
    terms_accepted_at: draft.termsAccepted ? created_at : null,
    terms_version: draft.termsAccepted ? LEGAL_TERMS_VERSION : null,
    marketing_opt_in: Boolean(draft.marketingOptIn),
    subscription_status: 'none',
    anonymized_at: null,
    rustdesk_id: null,
    agent_type: billingMode === 'pyme_monthly' ? 'installed' : 'temporary',
    agent_downloaded: false,
    consent_accepted: false,
    consent_accepted_at: null,
    payment_status: 'pending',
    status: 'waiting_payment',
    assigned_to: null,
    assigned_technician_id: null,
    assigned_technician_name: null,
    assigned_technician_specialty: null,
    resolution_notes: null,
    client_session_token: generateSessionToken(explicitRandomFn),
    claimed_at: null,
    resolved_at: null,
    created_at,
  };
}

export function computeDashboardMetrics(
  tickets: SupportTicket[],
  nowIso: string = new Date().toISOString()
): DashboardMetrics {
  const todayDatePrefix = nowIso.slice(0, 10);

  let pendingCount = 0;
  let activeSessionsCount = 0;
  let resolvedTodayCount = 0;
  let revenueUsd = 0;

  for (const ticket of tickets) {
    if (ticket.status === 'waiting_payment' || ticket.status === 'ready_to_connect') {
      pendingCount += 1;
    }
    if (ticket.status === 'in_progress') {
      activeSessionsCount += 1;
    }
    if (
      ticket.status === 'resolved' &&
      ticket.created_at.slice(0, 10) === todayDatePrefix
    ) {
      resolvedTodayCount += 1;
    }
    if (ticket.payment_status === 'paid') {
      revenueUsd += getServiceTierPriceUsd(ticket.service_tier);
    }
  }

  return {
    pendingCount,
    activeSessionsCount,
    resolvedTodayCount,
    revenueUsd,
  };
}

export function canClaimTicket(ticket: SupportTicket): boolean {
  return (
    ticket.assigned_to === null &&
    ticket.assigned_technician_id === null &&
    ticket.status !== 'resolved' &&
    ticket.status !== 'refunded' &&
    ticket.status !== 'pending_client_confirmation'
  );
}

export function computeAverageResponseMinutes(
  tickets: SupportTicket[],
  _sessions: RemoteSessionRecord[] = []
): { minutes: number | null; formatted: string; sampleCount: number } {
  const responseSamples: number[] = [];

  for (const ticket of tickets) {
    const startMs = Date.parse(ticket.created_at);
    if (Number.isNaN(startMs)) continue;

    const endIso = ticket.claimed_at ?? ticket.resolved_at ?? null;
    if (!endIso) continue;
    const endMs = Date.parse(endIso);
    if (Number.isNaN(endMs) || endMs < startMs) continue;

    const diffMinutes = Math.max(0.5, (endMs - startMs) / 60000);
    responseSamples.push(diffMinutes);
  }

  if (responseSamples.length === 0) {
    return { minutes: null, formatted: 'Sin datos', sampleCount: 0 };
  }

  const total = responseSamples.reduce((acc, val) => acc + val, 0);
  const avg = Math.round((total / responseSamples.length) * 10) / 10;
  return {
    minutes: avg,
    formatted: `${avg.toFixed(1)} min`,
    sampleCount: responseSamples.length,
  };
}

export function buildTechnicalResolutionSummary(
  ticket: SupportTicket,
  rawNotes: string,
  includePreventive: boolean = true
): string {
  const cleanNotes = rawNotes.trim();
  const baseFinding =
    cleanNotes || 'Se ejecutó diagnóstico remoto y validación funcional completa.';
  const lines = [
    `INFORME TÉCNICO DE CIERRE · ${ticket.ticket_code} (${ticket.os_type} · ${ticket.service_tier})`,
    `Incidencia atendida: ${ticket.problem_description}`,
    `Intervención aplicada: ${baseFinding}`,
    `Verificación final: Equipo operativo y sesión remota finalizada de forma segura.`,
  ];
  if (includePreventive) {
    lines.push(
      `Recomendación preventiva: Mantener copias de seguridad periódicas y actualizaciones críticas del sistema.`
    );
  }
  return lines.join('\n');
}

export function getTicketStatusLabel(status: TicketStatus): string {
  switch (status) {
    case 'waiting_payment':
      return 'Pendiente';
    case 'ready_to_connect':
      return 'Listo para conectar';
    case 'in_progress':
      return 'En curso';
    case 'reconnecting_standby':
      return 'Espera activa (5 min)';
    case 'paused_disconnected':
      return 'En pausa · Correo enviado';
    case 'paused_connection_lost':
      return 'Pausado (Red/Energía)';
    case 'pending_client_confirmation':
      return 'Esperando confirmación';
    case 'resolved':
      return 'Resuelto';
    case 'closed_hardware_fault':
      return 'Fallo de Hardware ($0)';
    case 'closed_partial':
      return 'Cierre parcial ($0)';
    case 'refunded':
      return 'Anulado / Reembolsado';
  }
}

export function getPaymentStatusLabel(status: PaymentStatus): string {
  switch (status) {
    case 'pending':
      return 'Pendiente';
    case 'authorized':
      return 'Pre-autorizado';
    case 'paid':
      return 'Pagado';
    case 'voided':
      return 'Anulado ($0)';
    case 'refunded':
      return 'Reembolsado';
  }
}

export function getAvailabilityLabel(status: TechnicianAvailability): string {
  switch (status) {
    case 'available':
      return 'Disponible';
    case 'busy':
      return 'Ocupado';
    case 'paused':
      return 'Pausado';
    case 'offline':
      return 'Desconectado';
  }
}

export function getMemberTypeLabel(type: MemberTierType): string {
  switch (type) {
    case 'internal':
      return 'Técnico Interno';
    case 'freelancer':
      return 'Freelancer Invitado';
    case 'network':
      return 'Red Global Desborde';
  }
}

export function getDispatchModeLabel(mode: DispatchMode): string {
  switch (mode) {
    case 'smart':
      return 'Asignación Inteligente';
    case 'manual':
      return 'Manual';
    case 'round_robin':
      return 'Por Turnos';
  }
}

export function getAgentDownloadMeta(
  os: OperatingSystem,
  agentType: AgentInstallType = 'temporary'
): {
  fileName: string;
  sizeLabel: string;
  shaHint: string;
} {
  if (agentType === 'installed') {
    if (os === 'Mac') {
      return {
        fileName: 'RemoteSupport365-Host.pkg',
        sizeLabel: '18.6 MB · macOS Servicio Desatendido',
        shaHint: 'Agente instalado con acceso recurrente para planes Pyme',
      };
    }
    if (os === 'Linux') {
      return {
        fileName: 'RemoteSupport365-Host.deb',
        sizeLabel: '14.9 MB · Linux Debian / Ubuntu (x86_64)',
        shaHint: 'Agente instalado systemd con acceso recurrente para planes Pyme',
      };
    }
    if (os === 'Mobile') {
      return {
        fileName: 'RemoteSupport365-Mobile.apk',
        sizeLabel: '12.4 MB · Android / Soporte iOS Guiado',
        shaHint: 'Cliente móvil oficial para asistencia remota asistida',
      };
    }
    return {
      fileName: 'RemoteSupport365-Host.msi',
      sizeLabel: '16.4 MB · Windows Servicio Windows (x64)',
      shaHint: 'Agente instalado para soporte continuo desatendido',
    };
  }

  if (os === 'Mac') {
    return {
      fileName: 'RemoteSupport365-Quick.dmg',
      sizeLabel: '14.2 MB · macOS Universal (Apple Silicon & Intel)',
      shaHint: 'Agente temporal sin instalación · Se cierra al terminar',
    };
  }
  if (os === 'Linux') {
    return {
      fileName: 'RemoteSupport365-Quick.AppImage',
      sizeLabel: '13.5 MB · Linux AppImage / .deb (x86_64)',
      shaHint: 'Agente portable sin instalación · Se cierra al terminar',
    };
  }
  if (os === 'Mobile') {
    return {
      fileName: 'RemoteSupport365-Mobile.apk',
      sizeLabel: '12.4 MB · Android APK / Guía iOS',
      shaHint: 'Asistencia móvil segura sin acceso permanente',
    };
  }
  return {
    fileName: 'RemoteSupport365-Quick.exe',
    sizeLabel: '11.8 MB · Windows 10 / 11 (x64)',
    shaHint: 'Agente temporal sin instalación · Ejecución portable',
  };
}

export const OFFICIAL_RUSTDESK_RELEASES_URL =
  'https://github.com/rustdesk/rustdesk/releases/latest';

export function getOfficialRustDeskDownloadEndpoint(os: OperatingSystem): string {
  return `/api/rustdesk/official-download?os=${encodeURIComponent(os)}`;
}

export function getRustDeskInstallerUrl(
  os: OperatingSystem,
  _agentType: AgentInstallType = 'temporary',
  env?: { windowsUrl?: string; macUrl?: string }
): string {
  const customUrl =
    os === 'Mac'
      ? env?.macUrl?.trim()
      : os === 'Windows'
      ? env?.windowsUrl?.trim()
      : undefined;
  if (
    customUrl &&
    customUrl !== OFFICIAL_RUSTDESK_RELEASES_URL &&
    /^https?:\/\//i.test(customUrl)
  ) {
    return customUrl;
  }
  return getOfficialRustDeskDownloadEndpoint(os);
}

export const TECHNICIAN_COMMISSION_TIERS: TechnicianCommissionTier[] =
  getActiveBusinessConfig().commissionTiers;

export function getTechnicianCommissionTier(
  monthlyResolvedCountOrPerf:
    | number
    | {
        ratingStars?: number;
        avgResponseMinutes?: number;
        highDemandEligible?: boolean;
      } = 0
): TechnicianCommissionTier {
  return getConfiguredCommissionTier(monthlyResolvedCountOrPerf, getActiveBusinessConfig());
}

function roundUsdCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Estima la comisión de pasarela por transacción capturada:
 * - Stripe / Google Pay: 2.9% + $0.30
 * - PayPal: 5.4% + $0.30
 * - Fallback conservador: 4.5% + $0.30
 */
export function estimateGatewayFeeUsd(
  grossUsd: number,
  gateway: PaymentGateway | string = 'stripe'
): number {
  if (!Number.isFinite(grossUsd) || grossUsd <= 0) return 0;
  const normalized = String(gateway || 'stripe').toLowerCase();
  if (normalized === 'stripe' || normalized === 'google_pay') {
    return roundUsdCents(grossUsd * 0.029 + 0.3);
  }
  if (normalized === 'paypal') {
    return roundUsdCents(grossUsd * 0.054 + 0.3);
  }
  return roundUsdCents(grossUsd * 0.045 + 0.3);
}

/**
 * Calcula la liquidación del especialista estrictamente sobre el ingreso neto
 * tras comisiones de pasarela (55% base, hasta 58%–60% por incentivo), garantizando
 * suma exacta al centavo: technicianNetUsd + platformNetUsd === netAmountUsd.
 */
export function calculateNetTechnicianPayout(
  grossUsd: number,
  monthlyResolvedCountOrPerf:
    | number
    | {
        ratingStars?: number;
        avgResponseMinutes?: number;
        highDemandEligible?: boolean;
      } = 0,
  gateway: PaymentGateway = 'stripe'
): NetTechnicianPayoutBreakdown {
  const safeGross = Number.isFinite(grossUsd) && grossUsd > 0 ? roundUsdCents(grossUsd) : 0;
  const gatewayFeeUsd = estimateGatewayFeeUsd(safeGross, gateway);
  const netAmountUsd = Math.max(0, roundUsdCents(safeGross - gatewayFeeUsd));
  const tier = getTechnicianCommissionTier(monthlyResolvedCountOrPerf);
  const pct = tier.commissionPercent;
  const commissionPercent: NetTechnicianPayoutBreakdown['commissionPercent'] =
    pct === 60
      ? 60
      : pct === 58
        ? 58
        : pct === 85
          ? 85
          : pct === 80
            ? 80
            : pct === 75
              ? 75
              : pct === 65
                ? 65
                : 55;
  const technicianNetUsd = roundUsdCents((netAmountUsd * commissionPercent) / 100);
  const platformNetUsd = roundUsdCents(netAmountUsd - technicianNetUsd);

  return {
    grossUsd: safeGross,
    gateway,
    gatewayFeeUsd,
    netAmountUsd,
    commissionPercent,
    technicianNetUsd,
    platformNetUsd,
  };
}

export function computeUpdatedTechnicianRating(
  currentRating: number,
  previousRatedCount: number,
  newRating: number
): number {
  const clampedNew = Math.min(5, Math.max(1, Math.round(newRating)));
  const safePrevCount = Math.max(0, Math.floor(previousRatedCount));
  if (safePrevCount === 0 || !Number.isFinite(currentRating) || currentRating <= 0) {
    return clampedNew;
  }
  const next = (currentRating * safePrevCount + clampedNew) / (safePrevCount + 1);
  return Math.round((next + Number.EPSILON) * 100) / 100;
}

export function formatPublicTechnicianShortName(
  fullName: string | null | undefined
): string {
  const cleaned = (fullName ?? '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'Especialista verificado';
  const parts = cleaned.split(' ');
  if (parts.length === 1) return parts[0];
  const initial = parts[1].charAt(0).toUpperCase();
  return `${parts[0]} ${initial}.`;
}

export function getClientRatingLabel(rating: number): string {
  switch (Math.round(rating)) {
    case 1:
      return 'Deficiente';
    case 2:
      return 'Regular';
    case 3:
      return 'Aceptable';
    case 4:
      return 'Muy bueno';
    case 5:
      return 'Excelente';
    default:
      return 'Selecciona una calificación';
  }
}

export function shouldRedirectLegacySpecialistsPath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const lower = clean.toLowerCase();
  return lower === '/postular' || lower === '/trabaja-con-nosotros';
}

export function parseAppRoute(pathname: string): {
  view: AppView;
  ticketCode: string | null;
} {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const lower = clean.toLowerCase();
  if (lower === '/' || lower === '/portal') {
    return { view: 'landing', ticketCode: null };
  }
  if (lower === '/dashboard') {
    return { view: 'tech_portal', ticketCode: null };
  }
  if (lower === '/admin' || lower.startsWith('/admin/')) {
    return { view: 'admin_panel', ticketCode: null };
  }
  if (
    lower === '/red-especialistas' ||
    lower === '/postular' ||
    lower === '/trabaja-con-nosotros'
  ) {
    return { view: 'technician_apply', ticketCode: null };
  }
  if (lower === '/registro-tecnico') {
    return { view: 'technician_register', ticketCode: null };
  }
  const sessionMatch = clean.match(/^\/sesion\/([^/]+)$/i);
  if (sessionMatch) {
    return {
      view: 'connection_room',
      ticketCode: decodeURIComponent(sessionMatch[1]).toUpperCase(),
    };
  }
  return { view: 'landing', ticketCode: null };
}

export function validateRegistrationPassword(
  password: string,
  confirmPassword: string
): { valid: boolean; error?: string } {
  if (password.length < 8) {
    return {
      valid: false,
      error: 'La contraseña debe tener al menos 8 caracteres.',
    };
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return {
      valid: false,
      error: 'Incluye al menos una letra y un número en tu contraseña.',
    };
  }
  if (password !== confirmPassword) {
    return {
      valid: false,
      error: 'Las contraseñas no coinciden.',
    };
  }
  return { valid: true };
}

export interface NormalizedCsatSubmission {
  resolved: boolean;
  client_rating: number | null;
  client_feedback: string | null;
  dispute_reason: string | null;
}

export type CsatNormalizationResult =
  | { ok: true; value: NormalizedCsatSubmission }
  | { ok: false; error: string };

/**
 * Normaliza payloads CSAT/disputa (aceptando alias heredados como csat_rating/csat_comment)
 * hacia la fuente única de verdad en `public.tickets`:
 * `client_rating`, `client_feedback`, `dispute_reason` y `disputed_at`.
 */
export function normalizeCsatSubmission(
  rawBody: Record<string, unknown> | null | undefined
): CsatNormalizationResult {
  const body = rawBody ?? {};

  const rawDispute =
    typeof body.disputeReason === 'string'
      ? body.disputeReason
      : typeof body.dispute_reason === 'string'
        ? body.dispute_reason
        : '';
  const trimmedDispute = rawDispute.trim().slice(0, 500);
  const validDisputeReason = trimmedDispute.length >= 10 ? trimmedDispute : null;

  const isResolved =
    typeof body.resolved === 'boolean' ? body.resolved : !validDisputeReason;

  if (!isResolved) {
    if (!validDisputeReason) {
      return {
        ok: false,
        error:
          'Cuéntanos qué quedó pendiente (mínimo 10 caracteres) para activar la garantía.',
      };
    }
    return {
      ok: true,
      value: {
        resolved: false,
        client_rating: null,
        client_feedback: null,
        dispute_reason: validDisputeReason,
      },
    };
  }

  const rawRating =
    body.rating !== undefined && body.rating !== null
      ? body.rating
      : body.client_rating !== undefined && body.client_rating !== null
        ? body.client_rating
        : body.csat_rating;
  const parsedRating = Number(rawRating);
  if (!Number.isInteger(parsedRating) || parsedRating < 1 || parsedRating > 5) {
    return {
      ok: false,
      error: 'Selecciona una calificación entre 1 y 5 estrellas.',
    };
  }

  const rawFeedback =
    typeof body.comment === 'string'
      ? body.comment
      : typeof body.client_feedback === 'string'
        ? body.client_feedback
        : typeof body.csat_comment === 'string'
          ? body.csat_comment
          : '';
  const cleanFeedback = rawFeedback.trim().slice(0, 500) || null;

  return {
    ok: true,
    value: {
      resolved: true,
      client_rating: parsedRating,
      client_feedback: cleanFeedback,
      dispute_reason: null,
    },
  };
}

export const HANDOVER_NOTES_MIN_LENGTH = 15;
export const HANDOVER_NOTES_MAX_LENGTH = 1000;

export function validateHandoverNotes(
  rawNotes: unknown
): { ok: true; value: string } | { ok: false; error: string } {
  const clean = typeof rawNotes === 'string' ? rawNotes.trim() : '';
  if (clean.length < HANDOVER_NOTES_MIN_LENGTH) {
    return {
      ok: false,
      error: `Escribe notas de traspaso obligatorias (mínimo ${HANDOVER_NOTES_MIN_LENGTH} caracteres: qué se diagnosticó, qué se probó y motivo del escalamiento).`,
    };
  }
  return {
    ok: true,
    value: clean.slice(0, HANDOVER_NOTES_MAX_LENGTH),
  };
}

export function canReassignOrEscalateTicket(
  ticket: {
    status: string;
    assigned_technician_id?: string | null;
    assigned_to?: string | null;
  } | null | undefined,
  actorRole: 'owner' | 'admin' | 'supervisor' | 'technician' | string | null | undefined,
  actorUserId?: string | null
): boolean {
  if (!ticket) return false;
  const activeStatuses = new Set([
    'ready_to_connect',
    'in_progress',
    'reconnecting_standby',
    'paused_disconnected',
    'paused_connection_lost',
    'assigned',
  ]);
  if (!activeStatuses.has(ticket.status)) {
    return false;
  }
  if (actorRole === 'owner' || actorRole === 'admin' || actorRole === 'supervisor') {
    return true;
  }
  if (actorRole === 'technician' && actorUserId) {
    return (
      ticket.assigned_technician_id === actorUserId ||
      ticket.assigned_to === actorUserId
    );
  }
  return false;
}

// ============================================================================
// BLOQUE A · CONTINGENCIAS OPERATIVAS (Escenarios 1, 5, 6, 7, 8 y 9)
// ============================================================================

export const PRICE_ADJUSTMENT_JUSTIFICATION_MIN_LENGTH = 15;
export const ALLOWED_ADJUSTMENT_TIERS: readonly ServiceTier[] = [
  'session_50',
  'session_60',
];

export function createPriceAdjustmentProposal(input: {
  currentTier: ServiceTier;
  proposedTier: ServiceTier;
  justification: string;
  proposedBy: string;
  nowIso?: string;
}):
  | { ok: true; proposal: PriceAdjustmentProposal }
  | { ok: false; error: string } {
  const cleanJustification = String(input.justification ?? '').trim();
  if (cleanJustification.length < PRICE_ADJUSTMENT_JUSTIFICATION_MIN_LENGTH) {
    return {
      ok: false,
      error: `Debes detallar la justificación técnica del ajuste (mínimo ${PRICE_ADJUSTMENT_JUSTIFICATION_MIN_LENGTH} caracteres).`,
    };
  }
  if (!ALLOWED_ADJUSTMENT_TIERS.includes(input.proposedTier)) {
    return {
      ok: false,
      error: `Solo se puede proponer ajuste hacia ${PRICING_CONFIG.plans.session_50.label.es} o ${PRICING_CONFIG.plans.session_60.label.es}.`,
    };
  }
  const currentPrice = getServiceTierPriceUsd(input.currentTier);
  const proposedPrice = getServiceTierPriceUsd(input.proposedTier);
  if (proposedPrice <= currentPrice) {
    return {
      ok: false,
      error: 'La tarifa propuesta debe ser superior a la tarifa actualmente contratada.',
    };
  }
  const nowIso = input.nowIso ?? new Date().toISOString();
  return {
    ok: true,
    proposal: {
      current_tier: input.currentTier,
      proposed_tier: input.proposedTier,
      current_price_usd: currentPrice,
      proposed_price_usd: proposedPrice,
      difference_usd: Math.max(0, roundUsdCents(proposedPrice - currentPrice)),
      justification: cleanJustification.slice(0, 600),
      proposed_by: String(input.proposedBy || 'Especialista asignado').trim().slice(0, 120),
      proposed_at: nowIso,
      status: 'pending',
      responded_at: null,
    },
  };
}

export function applyClientPriceAdjustmentDecision(
  ticket: {
    service_tier: ServiceTier;
    price_adjustment_proposal?: PriceAdjustmentProposal | null;
  },
  decision: 'approve' | 'reject',
  clientAuthorized: boolean,
  nowIso?: string
):
  | {
      ok: true;
      service_tier: ServiceTier;
      price_adjustment_proposal: PriceAdjustmentProposal;
    }
  | { ok: false; error: string } {
  if (!clientAuthorized) {
    return {
      ok: false,
      error:
        'Un técnico no puede modificar la tarifa unilateralmente. Se requiere autorización explícita del cliente.',
    };
  }
  const proposal = ticket.price_adjustment_proposal;
  if (!proposal || proposal.status !== 'pending') {
    return {
      ok: false,
      error: 'No existe una propuesta de ajuste de tarifa pendiente para este ticket.',
    };
  }
  const respondedAt = nowIso ?? new Date().toISOString();
  if (decision === 'approve') {
    return {
      ok: true,
      service_tier: proposal.proposed_tier,
      price_adjustment_proposal: {
        ...proposal,
        status: 'approved',
        responded_at: respondedAt,
      },
    };
  }
  return {
    ok: true,
    service_tier: ticket.service_tier,
    price_adjustment_proposal: {
      ...proposal,
      status: 'rejected',
      responded_at: respondedAt,
    },
  };
}

export const HARDWARE_DIAGNOSIS_MIN_LENGTH = 15;

export function buildHardwareFaultClosure(
  ticket: {
    ticket_code: string;
    client_name: string;
    os_type: OperatingSystem;
    service_tier: ServiceTier;
  },
  input: {
    component: string;
    diagnosis: string;
    workshopRecommendation?: string;
    technicianName: string;
    nowIso?: string;
  }
):
  | {
      ok: true;
      status: 'closed_hardware_fault';
      payment_status: 'voided';
      resolution_outcome: 'hardware_fault';
      payoutAmountUsd: 0;
      auto_capture_at: null;
      resolved_at: string;
      report: HardwareDiagnosisReport;
    }
  | { ok: false; error: string } {
  const cleanComponent = String(input.component ?? '').trim();
  const cleanDiagnosis = String(input.diagnosis ?? '').trim();
  if (cleanComponent.length < 3) {
    return {
      ok: false,
      error: 'Especifica el componente físico dañado (mínimo 3 caracteres).',
    };
  }
  if (cleanDiagnosis.length < HARDWARE_DIAGNOSIS_MIN_LENGTH) {
    return {
      ok: false,
      error: `Describe el diagnóstico técnico del fallo de hardware (mínimo ${HARDWARE_DIAGNOSIS_MIN_LENGTH} caracteres).`,
    };
  }
  const issuedAt = input.nowIso ?? new Date().toISOString();
  const cleanTech = String(input.technicianName || 'Especialista Remote Support 365').trim();
  const cleanWorkshop =
    String(input.workshopRecommendation ?? '').trim() ||
    `Llevar el equipo a un centro de servicio técnico físico local para reemplazo o reparación en banco del componente: ${cleanComponent}.`;

  const reportText = [
    `INFORME OFICIAL DE DIAGNÓSTICO DE HARDWARE · ${ticket.ticket_code}`,
    `==============================================================`,
    `Fecha de emisión: ${issuedAt}`,
    `Cliente: ${ticket.client_name}`,
    `Sistema Operativo: ${ticket.os_type}`,
    `Plan original solicitado: ${ticket.service_tier}`,
    `Especialista evaluador: ${cleanTech}`,
    ``,
    `COMPONENTE CON FALLO FÍSICO DETECTADO:`,
    cleanComponent,
    ``,
    `DIAGNÓSTICO TÉCNICO VERIFICADO:`,
    cleanDiagnosis,
    ``,
    `RECOMENDACIÓN PARA TALLER LOCAL:`,
    cleanWorkshop,
    ``,
    `GARANTÍA FINANCIERA REMOTE SUPPORT 365:`,
    `Importe cobrado: $0.00 USD — La pre-autorización de pago ha sido anulada automáticamente al confirmarse un daño físico no reparable por software remoto.`,
  ].join('\n');

  return {
    ok: true,
    status: 'closed_hardware_fault',
    payment_status: 'voided',
    resolution_outcome: 'hardware_fault',
    payoutAmountUsd: 0,
    auto_capture_at: null,
    resolved_at: issuedAt,
    report: {
      ticket_code: ticket.ticket_code,
      client_name: ticket.client_name,
      os_type: ticket.os_type,
      component: cleanComponent.slice(0, 160),
      diagnosis: cleanDiagnosis.slice(0, 1000),
      workshop_recommendation: cleanWorkshop.slice(0, 600),
      technician_name: cleanTech.slice(0, 120),
      issued_at: issuedAt,
      charge_usd: 0,
      report_text: reportText,
    },
  };
}

export const MANDATORY_CLOSURE_CHECKLIST_ITEMS: ReadonlyArray<{
  key: ClosureChecklistKey;
  label: string;
  hint: string;
}> = [
  {
    key: 'backup_precaution',
    label: '1. Confirmación de respaldo / precaución previa',
    hint: 'Se verificó que archivos críticos del cliente estén resguardados antes de cambios profundos.',
  },
  {
    key: 'root_cause_identified',
    label: '2. Causa raíz identificada y documentada',
    hint: 'Se determinó el origen real del incidente más allá del síntoma superficial.',
  },
  {
    key: 'actions_executed',
    label: '3. Acciones ejecutadas registradas',
    hint: 'Todos los cambios, comandos o ajustes aplicados constan en el informe técnico.',
  },
  {
    key: 'client_functional_validation',
    label: '4. Validación funcional junto al cliente',
    hint: 'El cliente probó en vivo que el sistema/aplicación opera correctamente antes de desconectar.',
  },
];

export function createInitialClosureChecklist(): ClosureChecklistState {
  return {
    backup_precaution: false,
    root_cause_identified: false,
    actions_executed: false,
    client_functional_validation: false,
  };
}

export function isClosureChecklistComplete(
  state: Partial<ClosureChecklistState> | null | undefined
): boolean {
  if (!state) return false;
  return MANDATORY_CLOSURE_CHECKLIST_ITEMS.every((item) => state[item.key] === true);
}

export function buildStandardizedTechnicalReport(input: {
  ticket: {
    ticket_code: string;
    os_type: OperatingSystem;
    service_tier: ServiceTier;
    problem_description: string;
    created_at?: string | null;
    claimed_at?: string | null;
    resolved_at?: string | null;
  };
  rootCause?: string;
  actionsTaken?: string;
  preventiveRecommendations?: string;
  nowIso?: string;
}): string {
  const { ticket } = input;
  const endMs = Date.parse(input.nowIso ?? ticket.resolved_at ?? new Date().toISOString());
  const createdMs = ticket.created_at ? Date.parse(ticket.created_at) : NaN;
  const claimedMs = ticket.claimed_at ? Date.parse(ticket.claimed_at) : NaN;

  const slaMinutes =
    Number.isFinite(createdMs) && Number.isFinite(claimedMs) && claimedMs >= createdMs
      ? Math.max(1, Math.round((claimedMs - createdMs) / 60_000))
      : 3;

  const sessionStartMs = Number.isFinite(claimedMs) ? claimedMs : createdMs;
  const durationMinutes =
    Number.isFinite(sessionStartMs) && Number.isFinite(endMs) && endMs >= sessionStartMs
      ? Math.max(1, Math.round((endMs - sessionStartMs) / 60_000))
      : 15;

  const rootCause =
    String(input.rootCause ?? '').trim() ||
    `Incidente reportado en ${ticket.os_type}: ${ticket.problem_description}`;
  const actionsTaken =
    String(input.actionsTaken ?? '').trim() ||
    `Diagnóstico remoto supervisado, corrección del componente afectado y validación funcional con el cliente.`;
  const preventive =
    String(input.preventiveRecommendations ?? '').trim() ||
    `Mantener copias de seguridad periódicas, actualizaciones críticas del sistema operativo y evitar software de origen no verificado.`;

  return [
    `INFORME TÉCNICO DE CIERRE · ${ticket.ticket_code}`,
    `Equipo / Sistema: ${ticket.os_type} · Plan: ${ticket.service_tier}`,
    `Tiempo de respuesta SLA: ${slaMinutes} min`,
    `Duración de sesión: ${durationMinutes} min`,
    ``,
    `Causa raíz: ${rootCause}`,
    `Acciones realizadas: ${actionsTaken}`,
    `Validación funcional: Confirmada en vivo con el cliente antes del cierre seguro de la sesión remota.`,
    `Recomendaciones preventivas: ${preventive}`,
  ].join('\n');
}

export const RECONNECT_WINDOW_HOURS = 24;

export function buildConnectionPausePatch(input?: {
  reason?: string;
  nowIso?: string;
}): {
  status: 'paused_connection_lost';
  paused_at: string;
  reconnect_expires_at: string;
  auto_capture_at: null;
  pause_reason: string;
} {
  const nowIso = input?.nowIso ?? new Date().toISOString();
  const baseMs = Date.parse(nowIso);
  const expiresIso = new Date(
    (Number.isFinite(baseMs) ? baseMs : Date.now()) + RECONNECT_WINDOW_HOURS * 60 * 60 * 1000
  ).toISOString();
  const pauseReason =
    String(input?.reason ?? '').trim().slice(0, 400) ||
    'Sesión pausada por interrupción de red o suministro eléctrico. Reloj SLA y pre-autorización congelados por 24 horas sin doble cobro.';

  return {
    status: 'paused_connection_lost',
    paused_at: nowIso,
    reconnect_expires_at: expiresIso,
    auto_capture_at: null,
    pause_reason: pauseReason,
  };
}

export const PREAUTH_WINDOW_HOURS_BY_GATEWAY = {
  paypal: 72,
  stripe: 114,
  google_pay: 114,
  sandbox: 72,
} as const;

export const AUTO_CAPTURE_WINDOW_HOURS = 48;

export interface CaptureEligibilityTicketInput {
  status: string;
  payment_status: string;
  payment_gateway?: string | null;
  authorized_at?: string | null;
  payment_authorization_expires_at?: string | null;
  auto_capture_at?: string | null;
  client_confirmed_at?: string | null;
  disputed_at?: string | null;
  resolution_outcome?: string | null;
  created_at?: string | null;
}

export type CaptureEligibilityResult =
  | { eligible: true; alreadyCaptured: boolean; amountUsd: number; windowExpiresAtIso: string | null }
  | { eligible: false; statusCode: 400 | 409; error: string };

export function evaluateCaptureEligibility(input: {
  ticket: CaptureEligibilityTicketInput;
  actor: 'client' | 'admin';
  parsedRating: number | null;
  authoritativeAmountUsd: number | null;
  nowMs?: number;
}): CaptureEligibilityResult {
  const { ticket, actor, parsedRating, authoritativeAmountUsd } = input;
  const nowMs = input.nowMs ?? Date.now();

  if (
    authoritativeAmountUsd === null ||
    !Number.isFinite(authoritativeAmountUsd) ||
    authoritativeAmountUsd <= 0
  ) {
    return {
      eligible: false,
      statusCode: 400,
      error: 'El plan del ticket no tiene un importe válido configurado en el servidor.',
    };
  }

  if (ticket.payment_status === 'paid') {
    return {
      eligible: true,
      alreadyCaptured: true,
      amountUsd: authoritativeAmountUsd,
      windowExpiresAtIso: null,
    };
  }

  if (ticket.payment_status === 'voided' || ticket.payment_status === 'refunded') {
    return {
      eligible: false,
      statusCode: 409,
      error: 'No es posible capturar un ticket cuya autorización ya fue anulada o reembolsada.',
    };
  }

  if (ticket.payment_status !== 'authorized') {
    return {
      eligible: false,
      statusCode: 409,
      error: 'El ticket requiere una pre-autorización de pago vigente antes de capturar.',
    };
  }

  const rawGateway = String(ticket.payment_gateway ?? 'stripe').toLowerCase();
  const maxHours =
    rawGateway === 'paypal'
      ? PREAUTH_WINDOW_HOURS_BY_GATEWAY.paypal
      : rawGateway === 'sandbox'
      ? PREAUTH_WINDOW_HOURS_BY_GATEWAY.sandbox
      : PREAUTH_WINDOW_HOURS_BY_GATEWAY.stripe;

  let windowExpiresAtMs = Number.NaN;
  if (ticket.payment_authorization_expires_at) {
    windowExpiresAtMs = Date.parse(ticket.payment_authorization_expires_at);
  }
  if (!Number.isFinite(windowExpiresAtMs)) {
    let authStartMs = ticket.authorized_at ? Date.parse(ticket.authorized_at) : Number.NaN;
    if (!Number.isFinite(authStartMs) && ticket.auto_capture_at) {
      const autoMs = Date.parse(ticket.auto_capture_at);
      if (Number.isFinite(autoMs)) {
        authStartMs = autoMs - AUTO_CAPTURE_WINDOW_HOURS * 3600 * 1000;
      }
    }
    if (!Number.isFinite(authStartMs) && ticket.created_at) {
      authStartMs = Date.parse(ticket.created_at);
    }
    if (Number.isFinite(authStartMs)) {
      windowExpiresAtMs = authStartMs + maxHours * 3600 * 1000;
    }
  }

  if (Number.isFinite(windowExpiresAtMs) && nowMs > windowExpiresAtMs) {
    return {
      eligible: false,
      statusCode: 409,
      error: 'La ventana vigente de pre-autorización expiró; requiere nueva autorización del cliente.',
    };
  }

  if (
    ticket.disputed_at ||
    (ticket.resolution_outcome && ticket.resolution_outcome !== 'resolved')
  ) {
    return {
      eligible: false,
      statusCode: 409,
      error: 'La captura está bloqueada mientras exista una disputa o garantía de revisión activa.',
    };
  }

  const blockedStatuses = new Set([
    'waiting_payment',
    'ready_to_connect',
    'in_progress',
    'paused_disconnected',
    'paused_connection_lost',
    'reconnecting_standby',
    'closed_hardware_fault',
    'closed_partial',
    'refunded',
  ]);
  const hasResolutionConfirmation =
    ticket.status === 'pending_client_confirmation' || Boolean(ticket.client_confirmed_at);

  if (blockedStatuses.has(ticket.status) || !hasResolutionConfirmation) {
    return {
      eligible: false,
      statusCode: 409,
      error: 'El cobro solo puede capturarse después de emitir el cierre y confirmar la resolución del incidente.',
    };
  }

  if (actor === 'client') {
    if (!ticket.client_confirmed_at && (parsedRating === null || parsedRating < 1 || parsedRating > 5)) {
      return {
        eligible: false,
        statusCode: 400,
        error: 'Debes confirmar la resolución con una calificación de 1 a 5 estrellas antes de capturar el pago.',
      };
    }
  } else {
    const autoCaptureMs = ticket.auto_capture_at ? Date.parse(ticket.auto_capture_at) : Number.NaN;
    const autoCaptureDue = Number.isFinite(autoCaptureMs) && nowMs >= autoCaptureMs;
    if (!ticket.client_confirmed_at && !autoCaptureDue) {
      return {
        eligible: false,
        statusCode: 409,
        error: 'Aún está vigente la ventana de 48 h para que el cliente confirme o rechace la resolución.',
      };
    }
  }

  return {
    eligible: true,
    alreadyCaptured: false,
    amountUsd: authoritativeAmountUsd,
    windowExpiresAtIso: Number.isFinite(windowExpiresAtMs)
      ? new Date(windowExpiresAtMs).toISOString()
      : null,
  };
}

export function resolveExplicitTicketSelection(
  tickets: ReadonlyArray<Pick<SupportTicket, 'id' | 'ticket_code' | 'organization_id'>>,
  requestedRef: string | null | undefined,
  activeOrgId?: string | null
): string | null {
  const cleanRef = String(requestedRef ?? '').trim();
  if (!cleanRef) return null;
  const normalizedRef = cleanRef.toUpperCase();
  const orgScoped = tickets.filter(
    (t) => !activeOrgId || !t.organization_id || t.organization_id === activeOrgId
  );
  const match = orgScoped.find(
    (t) =>
      t.id === cleanRef ||
      String(t.ticket_code ?? '').trim().toUpperCase() === normalizedRef
  );
  return match?.id ?? null;
}

export function getClosureActionButtonClasses(variant: 'confirm' | 'persist'): string {
  const shared =
    'w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold shadow-sm transition-colors cursor-pointer disabled:cursor-not-allowed';
  if (variant === 'confirm') {
    return `${shared} bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white`;
  }
  return `${shared} bg-[#0B192C] hover:bg-[#1E293B] disabled:bg-slate-400 text-white`;
}

/**
 * Fase 1 — Aislamiento RLS del Marketplace:
 * Determina si un operador autenticado puede leer la PII completa de un ticket
 * (client_name, client_email, rustdesk_id, ticket_messages).
 * - owner / admin / supervisor activos: acceso total en su organización.
 * - technician: EXCLUSIVAMENTE tickets asignados a su propio userId.
 */
export function canOperatorReadTicketPii(
  operator: { userId: string; role: string } | null | undefined,
  ticket:
    | Pick<SupportTicket, 'assigned_to' | 'assigned_technician_id'>
    | null
    | undefined
): boolean {
  if (!operator || !ticket) return false;
  const role = String(operator.role || '').toLowerCase();
  if (role === 'owner' || role === 'admin' || role === 'supervisor') {
    return true;
  }
  if (role === 'technician') {
    const uid = String(operator.userId || '').trim();
    if (!uid) return false;
    return (
      ticket.assigned_to === uid ||
      ticket.assigned_technician_id === uid
    );
  }
  return false;
}

/**
 * Fase 1 — Proyección segura para la bolsa de tickets disponibles:
 * Solo incluye tickets sin asignar con `payment_status = 'authorized'` y
 * `status = 'ready_to_connect'`, devolviendo ÚNICAMENTE metadatos no-PII
 * (categoría, SO, tier/precio USD, prioridad).
 */
export function projectUnassignedPoolTicket(
  ticket: Pick<
    SupportTicket,
    | 'id'
    | 'organization_id'
    | 'organization_name'
    | 'ticket_code'
    | 'category'
    | 'os_type'
    | 'service_tier'
    | 'priority'
    | 'status'
    | 'payment_status'
    | 'assigned_to'
    | 'assigned_technician_id'
    | 'anonymized_at'
    | 'created_at'
    | 'client_no_show_count'
    | 'is_repeat_no_show'
  >
): UnassignedPoolTicket | null {
  if (
    ticket.assigned_to !== null ||
    ticket.assigned_technician_id !== null ||
    ticket.anonymized_at !== null && ticket.anonymized_at !== undefined ||
    ticket.status !== 'ready_to_connect' ||
    ticket.payment_status !== 'authorized'
  ) {
    return null;
  }

  return {
    id: ticket.id,
    organization_id: ticket.organization_id,
    organization_name: ticket.organization_name || 'Remote Support 365 HQ',
    ticket_code: ticket.ticket_code,
    category: ticket.category,
    os_type: ticket.os_type,
    service_tier: ticket.service_tier,
    price_usd: getServiceTierPriceUsd(ticket.service_tier),
    priority: ticket.priority || 'medium',
    status: ticket.status,
    payment_status: ticket.payment_status,
    created_at: ticket.created_at,
    client_no_show_count: ticket.client_no_show_count ?? 0,
    is_repeat_no_show: Boolean(ticket.is_repeat_no_show),
  };
}

/**
 * Hidrata una fila no-PII de `get_unassigned_ticket_pool()` en un objeto `SupportTicket`
 * enmascarado para la bandeja del técnico antes de la aceptación atómica.
 */
export function hydrateRedactedPoolTicket(
  poolRow: UnassignedPoolTicket
): SupportTicket {
  return {
    id: poolRow.id,
    ticket_code: poolRow.ticket_code,
    organization_id: poolRow.organization_id,
    organization_name: poolRow.organization_name || 'Remote Support 365 HQ',
    category: poolRow.category,
    os_type: poolRow.os_type,
    service_tier: poolRow.service_tier,
    billing_mode: 'one_time',
    priority: poolRow.priority || 'medium',
    problem_description:
      'Detalle completo y datos de conexión protegidos hasta aceptar el ticket.',
    ai_diagnosis_summary: 'Disponible automáticamente al aceptar el ticket.',
    ai_diagnosis: null,
    human_reviewed_at: null,
    human_reviewed_by: null,
    is_pool_redacted: true,
    client_name: 'Cliente protegido (visible al aceptar)',
    client_email: '',
    client_birth_date: null,
    is_adult_verified: true,
    terms_accepted_at: null,
    terms_version: null,
    marketing_opt_in: false,
    subscription_status: 'none',
    anonymized_at: null,
    rustdesk_id: null,
    agent_type: 'temporary',
    agent_downloaded: false,
    consent_accepted: false,
    consent_accepted_at: null,
    payment_status: poolRow.payment_status,
    status: poolRow.status,
    assigned_to: null,
    assigned_technician_id: null,
    assigned_technician_name: null,
    assigned_technician_specialty: null,
    resolution_notes: null,
    client_session_token: '',
    claimed_at: null,
    resolved_at: null,
    created_at: poolRow.created_at,
    client_no_show_count: poolRow.client_no_show_count ?? 0,
    is_repeat_no_show: Boolean(poolRow.is_repeat_no_show),
  };
}

export type ClosureMissingReason =
  | 'client_authorization_missing'
  | 'technician_start_missing'
  | 'mutual_heartbeat_missing'
  | 'insufficient_presence_duration';

export interface ClosureEvidenceInput {
  consent_accepted?: boolean | null;
  payment_status?: PaymentStatus | string | null;
  assigned_to?: string | null;
  assigned_technician_id?: string | null;
  claimed_at?: string | null;
  client_first_heartbeat_at?: string | null;
  client_last_heartbeat_at?: string | null;
  technician_first_heartbeat_at?: string | null;
  technician_last_heartbeat_at?: string | null;
}

export type ClosureEvidenceResult =
  | {
      ok: true;
      presenceMinutes: number;
      requiredMinutes: number;
    }
  | {
      ok: false;
      missing: ClosureMissingReason[];
      presenceMinutes: number;
      requiredMinutes: number;
      error: string;
    };

/**
 * Fase 5: Evalúa la evidencia doble obligatoria antes de cerrar un ticket como resuelto:
 * 1) Autorización del cliente (consent_accepted + pre-autorización/pago vigente)
 * 2) Inicio efectivo por el especialista (asignado + claimed_at)
 * 3) Presencia mutua (heartbeat de cliente y técnico con solapamiento >= minPresenceMinutes)
 */
export function evaluateClosureEvidence(
  ticket: ClosureEvidenceInput,
  options: { minPresenceMinutes: number }
): ClosureEvidenceResult {
  const requiredMinutes = Math.max(0, Number(options.minPresenceMinutes) || 0);
  const missing: ClosureMissingReason[] = [];

  const hasClientAuthorization =
    ticket.consent_accepted === true &&
    (ticket.payment_status === 'authorized' || ticket.payment_status === 'paid');
  if (!hasClientAuthorization) {
    missing.push('client_authorization_missing');
  }

  const hasTechnicianStart =
    Boolean(ticket.assigned_to || ticket.assigned_technician_id) &&
    Boolean(ticket.claimed_at);
  if (!hasTechnicianStart) {
    missing.push('technician_start_missing');
  }

  const clientFirstMs = ticket.client_first_heartbeat_at
    ? Date.parse(ticket.client_first_heartbeat_at)
    : Number.NaN;
  const clientLastMs = ticket.client_last_heartbeat_at
    ? Date.parse(ticket.client_last_heartbeat_at)
    : Number.NaN;
  const techFirstMs = ticket.technician_first_heartbeat_at
    ? Date.parse(ticket.technician_first_heartbeat_at)
    : Number.NaN;
  const techLastMs = ticket.technician_last_heartbeat_at
    ? Date.parse(ticket.technician_last_heartbeat_at)
    : Number.NaN;

  let presenceMinutes = 0;
  if (
    !Number.isFinite(clientFirstMs) ||
    !Number.isFinite(clientLastMs) ||
    !Number.isFinite(techFirstMs) ||
    !Number.isFinite(techLastMs)
  ) {
    missing.push('mutual_heartbeat_missing');
  } else {
    const overlapStartMs = Math.max(clientFirstMs, techFirstMs);
    const overlapEndMs = Math.min(clientLastMs, techLastMs);
    presenceMinutes = Math.max(0, (overlapEndMs - overlapStartMs) / 60_000);
    if (presenceMinutes + 1e-6 < requiredMinutes) {
      missing.push('insufficient_presence_duration');
    }
  }

  if (missing.length > 0) {
    const reasons: string[] = [];
    if (missing.includes('client_authorization_missing')) {
      reasons.push('autorización explícita del cliente (consentimiento y pre-autorización)');
    }
    if (missing.includes('technician_start_missing')) {
      reasons.push('inicio efectivo del especialista');
    }
    if (missing.includes('mutual_heartbeat_missing')) {
      reasons.push('presencia registrada (heartbeat) de cliente y especialista');
    }
    if (missing.includes('insufficient_presence_duration')) {
      reasons.push(
        `presencia mutua mínima de ${requiredMinutes} min (actual: ${presenceMinutes.toFixed(1)} min)`
      );
    }
    return {
      ok: false,
      missing,
      presenceMinutes,
      requiredMinutes,
      error: `Evidencia doble incompleta para cerrar el ticket: falta ${reasons.join(', ')}.`,
    };
  }

  return {
    ok: true,
    presenceMinutes,
    requiredMinutes,
  };
}

export type AutoCaptureBlockReason =
  | 'not_pending_confirmation'
  | 'not_authorized'
  | 'not_due'
  | 'disputed'
  | 'incomplete_evidence'
  | 'gateway_window_expired';

export interface AutoCaptureCandidateInput extends ClosureEvidenceInput {
  status: TicketStatus | string;
  payment_status: PaymentStatus | string;
  payment_gateway?: string | null;
  authorized_at?: string | null;
  payment_authorization_expires_at?: string | null;
  auto_capture_at?: string | null;
  client_confirmed_at?: string | null;
  disputed_at?: string | null;
  dispute_reason?: string | null;
  resolution_outcome?: ResolutionOutcome | string | null;
  closure_evidence_verified_at?: string | null;
  created_at?: string | null;
}

export type AutoCaptureCandidateResult =
  | {
      eligible: true;
      amountUsd: number;
    }
  | {
      eligible: false;
      reason: AutoCaptureBlockReason;
      error: string;
    };

/**
 * Fase 7: Evalúa si un ticket en pending_client_confirmation es elegible para
 * autocaptura automática tras 48h, bloqueando estrictamente cualquier caso con
 * disputa activa o evidencia doble incompleta.
 */
export function evaluateAutoCaptureCandidate(
  ticket: AutoCaptureCandidateInput,
  options: {
    authoritativeAmountUsd: number | null;
    minPresenceMinutes: number;
    nowMs?: number;
  }
): AutoCaptureCandidateResult {
  const nowMs = options.nowMs ?? Date.now();

  if (ticket.status !== 'pending_client_confirmation') {
    return {
      eligible: false,
      reason: 'not_pending_confirmation',
      error: 'El ticket no está en espera de confirmación del cliente.',
    };
  }
  if (ticket.payment_status !== 'authorized') {
    return {
      eligible: false,
      reason: 'not_authorized',
      error: 'El ticket no tiene una pre-autorización vigente.',
    };
  }
  if (
    ticket.disputed_at ||
    (typeof ticket.dispute_reason === 'string' && ticket.dispute_reason.trim().length > 0) ||
    (ticket.resolution_outcome && ticket.resolution_outcome !== 'resolved')
  ) {
    return {
      eligible: false,
      reason: 'disputed',
      error: 'Autocaptura bloqueada por disputa o garantía activa.',
    };
  }

  if (!ticket.closure_evidence_verified_at) {
    const evidence = evaluateClosureEvidence(ticket, {
      minPresenceMinutes: options.minPresenceMinutes,
    });
    if (!evidence.ok) {
      return {
        eligible: false,
        reason: 'incomplete_evidence',
        error: evidence.error,
      };
    }
  }

  const autoCaptureMs = ticket.auto_capture_at
    ? Date.parse(ticket.auto_capture_at)
    : Number.NaN;
  if (!Number.isFinite(autoCaptureMs) || nowMs < autoCaptureMs) {
    return {
      eligible: false,
      reason: 'not_due',
      error: 'La ventana de 48h para autocaptura aún no vence.',
    };
  }

  const gatewayCheck = evaluateCaptureEligibility({
    ticket: {
      status: ticket.status,
      payment_status: ticket.payment_status,
      payment_gateway: ticket.payment_gateway,
      authorized_at: ticket.authorized_at,
      payment_authorization_expires_at: ticket.payment_authorization_expires_at,
      auto_capture_at: ticket.auto_capture_at,
      client_confirmed_at: ticket.client_confirmed_at,
      disputed_at: ticket.disputed_at,
      resolution_outcome: ticket.resolution_outcome,
      created_at: ticket.created_at,
    },
    actor: 'admin',
    parsedRating: null,
    authoritativeAmountUsd: options.authoritativeAmountUsd,
    nowMs,
  });

  if (!gatewayCheck.eligible) {
    return {
      eligible: false,
      reason: 'gateway_window_expired',
      error: gatewayCheck.error,
    };
  }

  return {
    eligible: true,
    amountUsd: gatewayCheck.amountUsd,
  };
}



