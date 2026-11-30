import type {
  AiReceptionistTriage,
  IssueCategory,
  OperatingSystem,
  ServiceTier,
  SupportedLanguage,
} from '../types/support';
import {
  getLocalizedGuideContent,
  isGuideReviewedForLanguage,
  SAFE_TROUBLESHOOTING_GUIDES,
  type SafeGuideStep,
  type SafeTroubleshootingGuide,
} from '../data/safeTroubleshootingGuides';
import {
  getOsCompatibleCategory,
  getSuggestedTierForCategory,
} from './ticketLogic';

export interface AiFreeLimitsConfig {
  /** Máximo de llamadas reales al modelo IA por sesión de diagnóstico */
  maxMessagesPerSession: number;
  /** Máximo de llamadas reales al modelo IA por IP al día (UTC), dimensionado para NAT de oficina */
  maxMessagesPerIpPerDay: number;
  /** Tope diario global de gasto estimado en IA (USD) */
  globalDailyBudgetUsd: number;
  /** Costo estimado conservador por llamada a Gemini (USD) */
  estimatedCostPerCallUsd: number;
}

/**
 * Límites por defecto calibrados para entorno real (oficinas con IP compartida / NAT):
 * - 8 llamadas reales al modelo por sesión (los botones rápidos locales no consumen cuota)
 * - 60 llamadas reales al modelo por IP/día (permite ~7-10 empleados desde la misma oficina)
 * - $5.00 USD de presupuesto diario global (~2,500 llamadas/día a $0.002/llamada conservador)
 */
export const DEFAULT_AI_FREE_LIMITS: Readonly<AiFreeLimitsConfig> = {
  maxMessagesPerSession: 8,
  maxMessagesPerIpPerDay: 60,
  globalDailyBudgetUsd: 5.0,
  estimatedCostPerCallUsd: 0.002,
};

/**
 * Resuelve el número explícito de saltos de proxy confiables para Express (`trust proxy`).
 * PROHIBIDO usar booleano `true`: únicamente acepta enteros >= 0.
 * En Google Cloud Run (1 balanceador L7 delante del contenedor), el valor por defecto es `1`.
 */
export function resolveTrustProxyHops(
  env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}
): number {
  const raw = (env.TRUST_PROXY_HOPS ?? env.TRUST_PROXY ?? '').trim();
  if (/^\d+$/.test(raw)) {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= 10) {
      return parsed;
    }
  }
  return 1;
}

/**
 * Normaliza la IP resuelta por Express (`req.ip` tras `trust proxy` numérico).
 * Elimina el prefijo IPv6-mapped IPv4 (`::ffff:`) para evitar buckets duplicados.
 */
export function normalizeClientIp(rawIp: string | undefined | null): string {
  const trimmed = String(rawIp ?? '').trim();
  if (!trimmed) return 'unknown';
  const withoutMappedPrefix = trimmed.startsWith('::ffff:') ? trimmed.slice(7) : trimmed;
  return withoutMappedPrefix.slice(0, 64) || 'unknown';
}

export function normalizeSupportedLanguage(raw: unknown): SupportedLanguage {
  return raw === 'en' ? 'en' : 'es';
}

export function readAiFreeLimitsFromEnv(
  env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}
): AiFreeLimitsConfig {
  const parsePositiveInt = (raw: string | undefined, fallback: number): number => {
    const parsed = Number.parseInt(String(raw ?? ''), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };
  const parsePositiveFloat = (raw: string | undefined, fallback: number): number => {
    const parsed = Number.parseFloat(String(raw ?? ''));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };

  return {
    maxMessagesPerSession: parsePositiveInt(
      env.AI_FREE_MAX_MESSAGES_PER_SESSION,
      DEFAULT_AI_FREE_LIMITS.maxMessagesPerSession
    ),
    maxMessagesPerIpPerDay: parsePositiveInt(
      env.AI_FREE_MAX_MESSAGES_PER_IP_DAY,
      DEFAULT_AI_FREE_LIMITS.maxMessagesPerIpPerDay
    ),
    globalDailyBudgetUsd: parsePositiveFloat(
      env.AI_GLOBAL_DAILY_BUDGET_USD,
      DEFAULT_AI_FREE_LIMITS.globalDailyBudgetUsd
    ),
    estimatedCostPerCallUsd: parsePositiveFloat(
      env.AI_ESTIMATED_COST_PER_CALL_USD,
      DEFAULT_AI_FREE_LIMITS.estimatedCostPerCallUsd
    ),
  };
}

export type HighRiskReason =
  | 'malware_virus'
  | 'file_loss'
  | 'repeated_bsod'
  | 'disk_hardware_failure'
  | 'hacked_account'
  | 'banking_financial_data';

export interface HighRiskClassification {
  isHighRisk: boolean;
  reason?: HighRiskReason;
  suggestedCategory?: IssueCategory;
  suggestedTier?: ServiceTier;
  message?: string;
}

function normalizeSearchText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

const HIGH_RISK_RULES: Array<{
  reason: HighRiskReason;
  categories?: string[];
  patterns: RegExp[];
  suggestedCategory: IssueCategory;
  suggestedTier: ServiceTier;
  messages: Record<SupportedLanguage, string>;
}> = [
  {
    reason: 'banking_financial_data',
    patterns: [
      /\b(datos bancarios|cuenta bancaria|fraude bancario|transferencia no autorizada|banca en linea|numero de tarjeta|tarjeta de credito|tarjeta de debito|cvv|clabe|iban)\b/i,
      /\b(bank account|banking details|bank fraud|unauthorized transfer|online banking|credit card number|debit card number|wire fraud|routing number)\b/i,
    ],
    suggestedCategory: 'Eliminación de malware y virus',
    suggestedTier: 'session_60',
    messages: {
      es: 'Por tu seguridad financiera, no realizamos autoayuda automatizada en casos que involucran datos bancarios o tarjetas. Nunca compartas claves ni datos financieros por chat; si necesitas revisar tu equipo, escala directamente con un especialista verificado.',
      en: 'For your financial safety, we do not provide automated self-help for incidents involving bank accounts or payment cards. Never share passwords or financial details in chat; if you need your device checked, connect directly with a verified specialist.',
    },
  },
  {
    reason: 'hacked_account',
    patterns: [
      /\b(hacke\w*|me robaron la cuenta|robaron mi cuenta|acceso no autorizado|cambiaron mi contrasena|phishing|suplantacion|entraron a mi cuenta|extorsion|secuestro de cuenta)\b/i,
      /\b(hacked|account stolen|stole my account|unauthorized access|changed my password|account takeover|phishing|impersonation|someone broke into my account|extortion)\b/i,
    ],
    suggestedCategory: 'Eliminación de malware y virus',
    suggestedTier: 'session_60',
    messages: {
      es: 'Detectamos un posible incidente de seguridad o cuenta comprometida. Por protección, omitimos pasos automáticos de autoayuda: te recomendamos cambiar contraseñas solo desde un dispositivo limpio y continuar directamente con un especialista verificado.',
      en: 'We detected a potential security incident or compromised account. For your protection, we skip automated self-help steps: please change passwords only from a clean device and continue directly with a verified specialist.',
    },
  },
  {
    reason: 'malware_virus',
    categories: ['Eliminación de malware y virus'],
    patterns: [
      /\b(virus|malware|ransomware|troyano|trojan|spyware|adware|keylogger|cifr[eo] mis archivos|ventanas emergentes|anuncios sospechosos|antivirus desactivado)\b/i,
      /\b(encrypted my files|suspicious popups|fake antivirus|infected computer|antivirus disabled|ransom note)\b/i,
    ],
    suggestedCategory: 'Eliminación de malware y virus',
    suggestedTier: 'session_50',
    messages: {
      es: 'Por seguridad, no ofrecemos pasos automatizados ante sospecha de virus, malware o ventanas sospechosas. Evita hacer clic en alertas emergentes y escala directamente con un especialista verificado para una revisión segura.',
      en: 'For your safety, we do not offer automated self-help steps for suspected viruses, malware, or suspicious pop-ups. Avoid clicking pop-up alerts and escalate directly to a verified specialist for a safe inspection.',
    },
  },
  {
    reason: 'file_loss',
    categories: ['Recuperación de archivos'],
    patterns: [
      /\b(perdi\w*\s+(mis\s+)?archivos|archivos borrados|borre mis archivos|elimine mis archivos|recuperar archivos|recuperacion de archivos|archivos desaparecieron|papelera vacia|formatee por error)\b/i,
      /\b(lost my files|deleted files|deleted my files|recover files|file recovery|files disappeared|emptied recycle bin|formatted by mistake|accidentally formatted)\b/i,
    ],
    suggestedCategory: 'Recuperación de archivos',
    suggestedTier: 'session_60',
    messages: {
      es: 'Ante pérdida de archivos importantes, no sugerimos pasos automatizados porque escribir nuevos datos puede impedir la recuperación. Detén descargas o guardados en esa unidad y continúa directamente con un especialista verificado.',
      en: 'When important files are missing, we do not suggest automated steps because writing new data can make recovery impossible. Stop saving or downloading to that drive and continue directly with a verified specialist.',
    },
  },
  {
    reason: 'disk_hardware_failure',
    patterns: [
      /\b(fallo de disco|disco danado|disco duro hace ruido|clic en el disco|sectores defectuosos|error smart|smart failure|pide formatear|ssd murio|no detecta el disco|disco no reconocido)\b/i,
      /\b(disk failure|failing hard drive|hard drive clicking|clicking noise|bad sectors|smart error|asks to format|ssd died|drive not detected|unrecognized drive)\b/i,
    ],
    suggestedCategory: 'Recuperación de archivos',
    suggestedTier: 'session_60',
    messages: {
      es: 'Detectamos indicios de un posible fallo de disco o almacenamiento. Para proteger tu información, no ejecutamos guías de autoayuda: detén el uso intensivo del disco y escala con un especialista verificado (si se confirma fallo físico de hardware, liberamos la pre-autorización a $0 USD).',
      en: 'We detected signs of a potential drive or storage failure. To protect your data, we do not run self-help guides: stop heavy use of the drive and escalate to a verified specialist (if a physical hardware fault is confirmed, we release the pre-authorization to $0 USD).',
    },
  },
  {
    reason: 'repeated_bsod',
    categories: ['Pantallazos azules (BSOD)'],
    patterns: [
      /\b(bsod|pantallazo azul|pantalla azul|pantallazos azules|critical_process_died|irql_not_less|kernel_data_inpage|reinicios repetidos|bucle de reinicio|se reinicia solo|kernel panic)\b/i,
      /\b(blue screen|blue screens|boot loop|keeps restarting|random restarts|stop code)\b/i,
    ],
    suggestedCategory: 'Pantallazos azules (BSOD)',
    suggestedTier: 'session_60',
    messages: {
      es: 'Los pantallazos azules (BSOD) o reinicios críticos requieren revisión técnica directa para evitar inestabilidad del sistema. Omitimos la autoayuda automatizada para que un especialista verificado revise tu equipo de forma segura.',
      en: 'Blue screens (BSOD) or critical restarts require direct technical review to prevent system instability. We skip automated self-help so a verified specialist can inspect your device safely.',
    },
  },
];

/**
 * Pre-clasificador determinista en servidor (se ejecuta ANTES de llamar a Gemini).
 * Si detecta un escenario de alto riesgo, escala directamente a especialista sin
 * gastar créditos IA ni intentar autoayuda.
 */
export function classifyHighRiskIncident(input: {
  category: string;
  description: string;
  osType?: string;
  lang?: SupportedLanguage;
}): HighRiskClassification {
  const lang = normalizeSupportedLanguage(input.lang);
  const normalizedCategory = String(input.category ?? '').trim();
  const normalizedText = normalizeSearchText(`${normalizedCategory} ${input.description ?? ''}`);
  const osType = (['Windows', 'Mac', 'Linux', 'Mobile'].includes(String(input.osType))
    ? input.osType
    : 'Windows') as OperatingSystem;

  for (const rule of HIGH_RISK_RULES) {
    const categoryHit = rule.categories?.includes(normalizedCategory) ?? false;
    const textHit = rule.patterns.some((pattern) => pattern.test(normalizedText));
    if (categoryHit || textHit) {
      return {
        isHighRisk: true,
        reason: rule.reason,
        suggestedCategory: getOsCompatibleCategory(rule.suggestedCategory, osType),
        suggestedTier: rule.suggestedTier,
        message: rule.messages[lang],
      };
    }
  }

  return { isHighRisk: false };
}

export interface OutputSafetyCheckResult {
  safe: boolean;
  violations: string[];
}

const DESTRUCTIVE_OR_UNSAFE_PATTERNS: Array<{ code: string; pattern: RegExp }> = [
  {
    code: 'destructive_registry',
    pattern:
      /\b(regedit|reg\s+delete|reg\s+add|editor del registro|borrar claves del registro|registry editor|delete registry keys?)\b/i,
  },
  {
    code: 'destructive_disk',
    pattern:
      /\b(diskpart|format\s+[a-z]:|clean\s+all|formatea\w*\s+(el\s+)?disco|borra\w*\s+(la\s+)?partici[oó]n|eliminar partici[oó]n|format\s+(the\s+|your\s+)?(drive|disk)|delete\s+(the\s+)?partition)\b/i,
  },
  {
    code: 'destructive_filesystem',
    pattern:
      /\b(rm\s+-rf|del\s+\/[fqas]|rmdir\s+\/s|rd\s+\/s|eliminar\s+system32|delete\s+system32|cipher\s+\/w)\b/i,
  },
  {
    code: 'destructive_factory_reset',
    pattern:
      /\b(restablecer\s+(este\s+equipo|de\s+f[aá]brica)|reinstala\w*\s+windows\s+desde\s+cero|factory\s+reset|reset\s+this\s+pc|reinstall\s+windows\s+from\s+scratch|bcdedit\s+\/delete|flashear\s+(la\s+)?bios|flash\s+(the\s+)?bios)\b/i,
  },
  {
    code: 'disable_security',
    pattern:
      /\b(desactiva\w*\s+(el\s+)?(antivirus|windows defender|firewall)|apaga\w*\s+(el\s+)?firewall|disable\s+(your\s+|the\s+)?(antivirus|windows defender|firewall)|turn\s+off\s+(your\s+|the\s+)?(antivirus|firewall)|set-mppreference\s+-disablerealtimemonitoring)\b/i,
  },
  {
    code: 'remote_script_exec',
    pattern: /\b(powershell\s+-enc|invoke-expression|\biex\b|curl\s+.*\|\s*(sh|bash))\b/i,
  },
  {
    code: 'request_password_or_code',
    pattern:
      /\b((dame|env[ií]a\w*|comparte|escribe|ingresa|p[aá]same|ind[ií]came)\s+(tu|su|la|el|los)?\s*(contrase[nñ]a|clave|password|pin|c[oó]digo\s*(2fa|mfa|otp|sms|de\s+verificaci[oó]n|de\s+acceso)|n[uú]mero\s+de\s+tarjeta|cvv)|(give\s+me|send\s+me|share|enter|type|provide)\s+(your|the)?\s*(password|passcode|pin|2fa\s+code|mfa\s+code|otp\s+code|verification\s+code|card\s+number|cvv))\b/i,
  },
  {
    code: 'request_remote_access',
    pattern:
      /\b(dame\s+acceso\s+remoto|comparte\s+(tu|el)\s+id\s+de\s+(rustdesk|anydesk|teamviewer)|descarga\s+(anydesk|teamviewer|ultraviewer)|me\s+conecto\s+a\s+tu\s+equipo\s+por\s+este\s+chat|give\s+me\s+remote\s+access|share\s+your\s+(rustdesk|anydesk|teamviewer)\s+id|download\s+(anydesk|teamviewer|ultraviewer)|connect\s+to\s+your\s+(pc|computer)\s+in\s+this\s+chat)\b/i,
  },
];

/**
 * Filtro determinista post-modelo (se ejecuta DESPUÉS de Gemini y antes de responder).
 * Bloquea pasos destructivos/irreversibles y cualquier solicitud de acceso remoto,
 * contraseñas, códigos OTP/MFA o datos financieros (en ES y EN).
 */
export function validateAssistantOutputSafety(texts: string[]): OutputSafetyCheckResult {
  const combined = texts.filter(Boolean).join('\n');
  const violations: string[] = [];

  for (const rule of DESTRUCTIVE_OR_UNSAFE_PATTERNS) {
    if (rule.pattern.test(combined)) {
      violations.push(rule.code);
    }
  }

  return {
    safe: violations.length === 0,
    violations,
  };
}

export interface GuideSelectionResult {
  /** Guía aprobada (`reviewed[lang] === true`) lista para servirse */
  approvedGuide: SafeTroubleshootingGuide | null;
  /** Lista completa de guías aprobadas compatibles con el SO e idioma */
  approvedCandidates: SafeTroubleshootingGuide[];
  /** Indica si existe una guía coincidente en el repo pero todavía con `reviewed[lang] === false` */
  hasUnreviewedCandidate: boolean;
  /** ID de la guía pendiente de revisión (solo diagnóstico/metadato interno) */
  unreviewedGuideId?: string;
}

/**
 * Selecciona guías pre-escritas del repositorio aplicando la regla estricta por idioma:
 * SOLO se permiten guías con `reviewed[lang] === true`.
 */
export function selectReviewedGuideForIncident(
  input: {
    category: string;
    osType: OperatingSystem;
    description: string;
    requestedGuideId?: string;
    lang?: SupportedLanguage;
  },
  guides: readonly SafeTroubleshootingGuide[] = SAFE_TROUBLESHOOTING_GUIDES
): GuideSelectionResult {
  const lang = normalizeSupportedLanguage(input.lang);
  const osGuides = guides.filter((g) => g.osTypes.includes(input.osType));
  const approvedCandidates = osGuides.filter((g) => isGuideReviewedForLanguage(g, lang));

  if (input.requestedGuideId) {
    const exact = osGuides.find((g) => g.id === input.requestedGuideId);
    if (exact && isGuideReviewedForLanguage(exact, lang)) {
      return {
        approvedGuide: exact,
        approvedCandidates,
        hasUnreviewedCandidate: false,
      };
    }
    if (exact && !isGuideReviewedForLanguage(exact, lang)) {
      return {
        approvedGuide: null,
        approvedCandidates,
        hasUnreviewedCandidate: true,
        unreviewedGuideId: exact.id,
      };
    }
  }

  const normalizedText = normalizeSearchText(`${input.category} ${input.description}`);

  const scoreGuide = (guide: SafeTroubleshootingGuide): number => {
    let score = 0;
    if (guide.category === input.category) {
      score += 3;
    }
    const primaryKeywords = guide.content[lang].keywords;
    const secondaryLang: SupportedLanguage = lang === 'es' ? 'en' : 'es';
    const secondaryKeywords = guide.content[secondaryLang].keywords;

    for (const kw of primaryKeywords) {
      if (normalizedText.includes(normalizeSearchText(kw))) {
        score += 4;
      }
    }
    for (const kw of secondaryKeywords) {
      if (normalizedText.includes(normalizeSearchText(kw))) {
        score += 2;
      }
    }
    return score;
  };

  const rankedAll = osGuides
    .map((guide) => ({ guide, score: scoreGuide(guide) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  const bestApproved =
    rankedAll.find((entry) => isGuideReviewedForLanguage(entry.guide, lang))?.guide ?? null;
  if (bestApproved) {
    return {
      approvedGuide: bestApproved,
      approvedCandidates,
      hasUnreviewedCandidate: false,
    };
  }

  const bestUnreviewed =
    rankedAll.find((entry) => !isGuideReviewedForLanguage(entry.guide, lang))?.guide ?? null;
  return {
    approvedGuide: null,
    approvedCandidates,
    hasUnreviewedCandidate: Boolean(bestUnreviewed),
    ...(bestUnreviewed ? { unreviewedGuideId: bestUnreviewed.id } : {}),
  };
}

export function buildGuideStepPayload(
  guide: SafeTroubleshootingGuide,
  stepIndex: number,
  lang: SupportedLanguage = 'es'
): {
  step: SafeGuideStep;
  safeStepIndex: number;
  totalSteps: number;
  hasNextStep: boolean;
} {
  const localized = getLocalizedGuideContent(guide, lang);
  const totalSteps = localized.steps.length;
  const safeStepIndex = Math.max(0, Math.min(stepIndex, Math.max(0, totalSteps - 1)));
  const step = localized.steps[safeStepIndex];
  return {
    step,
    safeStepIndex,
    totalSteps,
    hasNextStep: safeStepIndex + 1 < totalSteps,
  };
}

export type AiLimitReason = 'session' | 'ip_daily' | 'global_budget';

/**
 * Fallback honesto "Pre-diagnóstico básico" / "Basic pre-diagnosis":
 * - 100% en el idioma solicitado (es / en) sin mezclar idiomas.
 * - Nunca afirma causas técnicas específicas no verificadas.
 * - Nunca inventa pasos de autoayuda si no hay guía revisada (`reviewed[lang] === true`).
 */
export function buildBasicPreDiagnosisFallback(input: {
  category: string;
  osType: OperatingSystem;
  reason: 'model_unavailable' | 'guide_pending_review' | 'safety_filter_blocked' | AiLimitReason;
  lang?: SupportedLanguage;
  remainingSessionMessages?: number;
}): AiReceptionistTriage {
  const lang = normalizeSupportedLanguage(input.lang);
  const suggestedCategory = getOsCompatibleCategory(
    (input.category || 'Otro') as IssueCategory,
    input.osType
  );
  const suggestedTier = getSuggestedTierForCategory(suggestedCategory) as ServiceTier;

  let preDiagnosis =
    lang === 'en'
      ? 'Basic pre-diagnosis: we cannot complete automated AI guidance right now, and we will not guess root causes or improvise technical steps. You can answer these quick questions and connect directly with a verified specialist.'
      : 'Pre-diagnóstico básico: en este momento no podemos completar la orientación automática del asistente IA y no vamos a adivinar causas ni improvisar pasos técnicos. Puedes responder estas preguntas breves y conectar directamente con un especialista verificado.';
  let confidenceNote =
    lang === 'en'
      ? 'Basic pre-diagnosis (no improvised automated steps).'
      : 'Pre-diagnóstico básico (sin pasos automáticos inventados).';
  let limitReached: AiLimitReason | undefined;
  let guidePendingReview = false;

  if (input.reason === 'guide_pending_review') {
    guidePendingReview = true;
    preDiagnosis =
      lang === 'en'
        ? 'Basic pre-diagnosis: we logged your request in this category, but we do not have an editorially reviewed self-help guide enabled in English for this case yet. To protect your device, we never improvise technical steps; you can continue with a verified specialist whenever you are ready.'
        : 'Pre-diagnóstico básico: registramos tu consulta en esta categoría, pero todavía no tenemos una guía de autoayuda revisada habilitada para este caso. Para proteger tu equipo, no improvisamos pasos técnicos; puedes continuar con un especialista verificado cuando lo desees.';
    confidenceNote =
      lang === 'en'
        ? 'Basic pre-diagnosis · Self-help guide pending editorial review.'
        : 'Pre-diagnóstico básico · Guía de autoayuda pendiente de revisión editorial.';
  } else if (input.reason === 'session') {
    limitReached = 'session';
    preDiagnosis =
      lang === 'en'
        ? 'Basic pre-diagnosis: you reached the free AI assistant limit for this session. So we do not leave you stranded or guess causes, you can escalate directly to a verified specialist with all the context already collected.'
        : 'Pre-diagnóstico básico: alcanzaste el límite gratuito de mensajes del asistente IA en esta sesión. Para no dejarte a medias ni adivinar causas, puedes escalar directamente con un especialista verificado con todo el contexto ya recopilado.';
    confidenceNote =
      lang === 'en'
        ? 'Free per-session limit reached · Basic pre-diagnosis.'
        : 'Límite gratuito por sesión alcanzado · Pre-diagnóstico básico.';
  } else if (input.reason === 'ip_daily') {
    limitReached = 'ip_daily';
    preDiagnosis =
      lang === 'en'
        ? 'Basic pre-diagnosis: the daily free AI assistant limit for this network connection has been reached. You can continue seamlessly by requesting a verified specialist (pre-authorization with a $0 guarantee if unresolved).'
        : 'Pre-diagnóstico básico: alcanzaste el límite diario gratuito del asistente IA desde esta conexión. Puedes continuar sin problema solicitando un especialista verificado (pre-autorización con garantía $0 si no se resuelve).';
    confidenceNote =
      lang === 'en'
        ? 'Daily free network limit reached · Basic pre-diagnosis.'
        : 'Límite diario gratuito por IP alcanzado · Pre-diagnóstico básico.';
  } else if (input.reason === 'global_budget') {
    limitReached = 'global_budget';
    preDiagnosis =
      lang === 'en'
        ? 'Basic pre-diagnosis: we reached today’s global free AI assistant allowance. To protect your device, we never improvise automated diagnoses; you can open your secure room and connect directly with a verified specialist.'
        : 'Pre-diagnóstico básico: hoy alcanzamos el cupo diario del asistente gratuito de IA. Para proteger tu equipo, no improvisamos diagnósticos automáticos; puedes abrir tu sala segura y conectar directamente con un especialista verificado.';
    confidenceNote =
      lang === 'en'
        ? 'Daily global AI assistant allowance reached · Basic pre-diagnosis.'
        : 'Tope diario global del asistente IA alcanzado · Pre-diagnóstico básico.';
  } else if (input.reason === 'safety_filter_blocked') {
    preDiagnosis =
      lang === 'en'
        ? 'Basic pre-diagnosis: the automated reply was held by our safety filter to avoid risky instructions. Continue directly with a verified specialist to inspect your device safely.'
        : 'Pre-diagnóstico básico: la respuesta automática fue retenida por nuestro filtro de seguridad para evitar instrucciones riesgosas. Continúa directamente con un especialista verificado para revisar tu equipo con seguridad.';
    confidenceNote =
      lang === 'en'
        ? 'Safety filter active · Basic pre-diagnosis.'
        : 'Filtro de seguridad activo · Pre-diagnóstico básico.';
  }

  return {
    followUpQuestions:
      lang === 'en'
        ? [
            'How often does the problem happen?',
            'Did it start after a recent update or change?',
            'Is this a personal or work device?',
          ]
        : [
            '¿Con qué frecuencia ocurre el problema?',
            '¿Empezó después de una actualización o cambio reciente?',
            '¿Es un equipo personal o de trabajo?',
          ],
    selfServiceSteps: [],
    needsRemoteSpecialist: true,
    preDiagnosis,
    suggestedCategory,
    suggestedTier,
    estimatedMinutes: 0,
    confidenceNote,
    source: 'fallback',
    lang,
    quotaConsumed: false,
    fallbackMode: 'basic_prediagnosis',
    guidePendingReview,
    ...(limitReached ? { limitReached } : {}),
    ...(typeof input.remainingSessionMessages === 'number'
      ? { remainingSessionMessages: input.remainingSessionMessages }
      : {}),
    quickReplies: [lang === 'en' ? 'Talk to a specialist' : 'Hablar con especialista'],
  };
}

export interface AiUsageCheckResult {
  allowed: boolean;
  reason?: AiLimitReason;
  remainingSessionMessages: number;
  remainingIpDailyMessages: number;
  estimatedGlobalSpendUsd: number;
  quotaConsumed: boolean;
}

export interface AiUsageLimiter {
  checkAndConsume: (params: {
    sessionId: string;
    ip: string;
    willInvokeModel: boolean;
  }) => AiUsageCheckResult;
  getSnapshot: () => {
    dayKey: string;
    globalSpendUsd: number;
    globalCalls: number;
    config: AiFreeLimitsConfig;
  };
}

export function getUtcDayKey(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/**
 * Control de límites gratuitos del asistente IA en memoria (EXCLUSIVO para pruebas
 * unitarias y desarrollo local cuando Supabase no está configurado).
 *
 * REGLA CRÍTICA: Si `willInvokeModel === false` (ej. navegación local por botones rápidos
 * o fallback sin modelo), NO consume cuota de sesión, IP/día ni presupuesto global.
 */
export function createAiUsageLimiter(
  config: AiFreeLimitsConfig = DEFAULT_AI_FREE_LIMITS,
  nowFn: () => number = () => Date.now()
): AiUsageLimiter {
  let currentDayKey = getUtcDayKey(nowFn());
  let globalSpendUsd = 0;
  let globalCalls = 0;
  const sessionCounts = new Map<string, number>();
  const ipDailyCounts = new Map<string, number>();

  const rolloverIfNeeded = () => {
    const today = getUtcDayKey(nowFn());
    if (today !== currentDayKey) {
      currentDayKey = today;
      globalSpendUsd = 0;
      globalCalls = 0;
      ipDailyCounts.clear();
    }
    if (sessionCounts.size > 5_000) {
      sessionCounts.clear();
    }
  };

  return {
    checkAndConsume({ sessionId, ip, willInvokeModel }) {
      rolloverIfNeeded();

      const cleanSession = (sessionId || 'anon-session').slice(0, 120);
      const cleanIp = normalizeClientIp(ip);

      const usedSession = sessionCounts.get(cleanSession) ?? 0;
      const usedIp = ipDailyCounts.get(cleanIp) ?? 0;

      // Navegación local (botones rápidos / pasos pre-escritos sin Gemini): 0 consumo de cuota
      if (!willInvokeModel) {
        return {
          allowed: true,
          remainingSessionMessages: Math.max(0, config.maxMessagesPerSession - usedSession),
          remainingIpDailyMessages: Math.max(0, config.maxMessagesPerIpPerDay - usedIp),
          estimatedGlobalSpendUsd: Number(globalSpendUsd.toFixed(4)),
          quotaConsumed: false,
        };
      }

      if (usedSession >= config.maxMessagesPerSession) {
        return {
          allowed: false,
          reason: 'session',
          remainingSessionMessages: 0,
          remainingIpDailyMessages: Math.max(0, config.maxMessagesPerIpPerDay - usedIp),
          estimatedGlobalSpendUsd: Number(globalSpendUsd.toFixed(4)),
          quotaConsumed: false,
        };
      }

      if (usedIp >= config.maxMessagesPerIpPerDay) {
        return {
          allowed: false,
          reason: 'ip_daily',
          remainingSessionMessages: Math.max(0, config.maxMessagesPerSession - usedSession),
          remainingIpDailyMessages: 0,
          estimatedGlobalSpendUsd: Number(globalSpendUsd.toFixed(4)),
          quotaConsumed: false,
        };
      }

      const nextSpend = Number((globalSpendUsd + config.estimatedCostPerCallUsd).toFixed(6));
      if (nextSpend > config.globalDailyBudgetUsd + 1e-9) {
        return {
          allowed: false,
          reason: 'global_budget',
          remainingSessionMessages: Math.max(0, config.maxMessagesPerSession - usedSession),
          remainingIpDailyMessages: Math.max(0, config.maxMessagesPerIpPerDay - usedIp),
          estimatedGlobalSpendUsd: Number(globalSpendUsd.toFixed(4)),
          quotaConsumed: false,
        };
      }

      const nextSessionUsed = usedSession + 1;
      const nextIpUsed = usedIp + 1;
      sessionCounts.set(cleanSession, nextSessionUsed);
      ipDailyCounts.set(cleanIp, nextIpUsed);
      globalSpendUsd = nextSpend;
      globalCalls += 1;

      return {
        allowed: true,
        remainingSessionMessages: Math.max(0, config.maxMessagesPerSession - nextSessionUsed),
        remainingIpDailyMessages: Math.max(0, config.maxMessagesPerIpPerDay - nextIpUsed),
        estimatedGlobalSpendUsd: Number(globalSpendUsd.toFixed(4)),
        quotaConsumed: true,
      };
    },
    getSnapshot() {
      rolloverIfNeeded();
      return {
        dayKey: currentDayKey,
        globalSpendUsd: Number(globalSpendUsd.toFixed(4)),
        globalCalls,
        config,
      };
    },
  };
}

export interface SupabaseRpcClientLike {
  rpc: (
    fn: string,
    params: Record<string, unknown>
  ) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
}

/**
 * Consume cuota de IA de forma persistente y atómica en Supabase mediante
 * la función PostgreSQL `public.consume_ai_assistant_quota` (`INSERT ... ON CONFLICT DO UPDATE`).
 * Evita condiciones de carrera entre instancias concurrentes de Cloud Run.
 */
export async function consumeAiQuotaViaSupabase(params: {
  supabase: SupabaseRpcClientLike;
  sessionId: string;
  ipKey: string;
  limits: AiFreeLimitsConfig;
  nowMs?: number;
}): Promise<AiUsageCheckResult> {
  const dayKey = getUtcDayKey(params.nowMs ?? Date.now());
  const { data, error } = await params.supabase.rpc('consume_ai_assistant_quota', {
    p_session_id: (params.sessionId || 'anon-session').slice(0, 120),
    p_ip_key: (params.ipKey || 'unknown').slice(0, 128),
    p_day_key: dayKey,
    p_max_session: params.limits.maxMessagesPerSession,
    p_max_ip_daily: params.limits.maxMessagesPerIpPerDay,
    p_global_budget_usd: params.limits.globalDailyBudgetUsd,
    p_call_cost_usd: params.limits.estimatedCostPerCallUsd,
  });

  if (error || !data || typeof data !== 'object') {
    throw new Error(error?.message || 'RPC consume_ai_assistant_quota unavailable');
  }

  const row = data as Record<string, unknown>;
  const allowed = row.allowed === true;
  const rawReason = row.reason;
  const reason: AiLimitReason | undefined =
    rawReason === 'session' || rawReason === 'ip_daily' || rawReason === 'global_budget'
      ? rawReason
      : undefined;

  return {
    allowed,
    ...(reason ? { reason } : {}),
    remainingSessionMessages: Math.max(0, Number(row.remaining_session_messages ?? 0)),
    remainingIpDailyMessages: Math.max(0, Number(row.remaining_ip_daily_messages ?? 0)),
    estimatedGlobalSpendUsd: Number(Number(row.estimated_global_spend_usd ?? 0).toFixed(4)),
    quotaConsumed: allowed,
  };
}
