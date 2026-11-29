import type { PolicyInfractionType } from '../types/support';

export interface ChatGuardViolation {
  type: PolicyInfractionType;
  label: string;
  guidance: string;
}

export interface ChatGuardResult {
  allowed: boolean;
  violations: ChatGuardViolation[];
  primaryType: PolicyInfractionType | null;
  redactedExcerpt: string;
  userWarning: string | null;
}

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi;

const EXTERNAL_PAYMENT_OR_MESSAGING_REGEX =
  /(?:https?:\/\/)?(?:www\.)?(?:paypal\.me|wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|t\.me|telegram\.me|venmo\.com|cash\.app|mercadopago\.com|wise\.com|binance\.com)\/[^\s]*|\b(?:whatsapp|telegram|signal|zelle|venmo|bizum|nequi|yape|cashapp|paypal\.me|binance\s*pay|pago\s+por\s+fuera|pagar(?:me|te)?\s+por\s+fuera|transferencia\s+directa|dep[oó]sito\s+directo|cuenta\s+bancaria\s+personal)\b/gi;

const PASSWORD_REQUEST_REGEX =
  /\b(?:contrase[ñn]a|password|clave\s+(?:de\s+acceso|bancaria|personal|de\s+correo|de\s+windows|de\s+outlook|de\s+gmail|de\s+icloud|de\s+tu\s+cuenta)|pin\s+(?:bancario|de\s+tarjeta|personal)|c[oó]digo\s*(?:2fa|otp|de\s+verificaci[oó]n|sms)|token\s+(?:bancario|2fa|de\s+seguridad)|cvv|cvc|n[uú]mero\s+de\s+tarjeta)\b/gi;

// Matches international prefixed numbers (+593 99 812 3456), parenthesized area codes,
// or phone contexts ("tel", "cel", "llámame al", "escríbeme al") with >= 7 digits,
// OR raw 10-15 digit numbers (excluding 9-digit RustDesk IDs like "482 910 345").
const INTERNATIONAL_OR_LABELED_PHONE_REGEX =
  /(?:\+\d{1,3}[\s.-]?(?:\(?\d{1,4}\)?[\s.-]?){2,5}\d{2,4})|(?:\(\d{2,4}\)[\s.-]?\d{3,4}[\s.-]?\d{3,4})|(?:\b(?:tel[eé]fono|cel(?:ular)?|m[oó]vil|ll[aá]mame|escr[ií]beme|contacta(?:me)?|n[uú]mero)\b[\s:al]{0,12}(?:\+?\d[\s.-]?){7,15})/gi;

const LONG_PHONE_DIGIT_RUN_REGEX = /(?<!\d)(?:\d[\s.-]?){10,15}(?!\d)/g;

const RUSTDESK_CONTEXT_REGEX = /\brustdesk\b|\bid\s+(?:de\s+)?(?:conexi[oó]n|remoto|rustdesk)\b/i;

export function getInfractionTypeLabel(type: PolicyInfractionType): string {
  switch (type) {
    case 'phone_number':
      return 'Número telefónico personal';
    case 'personal_email':
      return 'Correo electrónico personal';
    case 'external_payment_link':
      return 'Enlace de pago o mensajería externa';
    case 'password_request':
      return 'Solicitud de contraseña o código 2FA';
    default:
      return 'Política de seguridad del chat';
  }
}

function getViolationGuidance(type: PolicyInfractionType): string {
  switch (type) {
    case 'phone_number':
      return 'No compartas números telefónicos personales. Mantén toda la comunicación dentro de esta sala cifrada para conservar tu garantía de 48 horas.';
    case 'personal_email':
      return 'No compartas correos electrónicos personales en el chat. Los recibos e informes oficiales se envían automáticamente desde Remote Support 365.';
    case 'external_payment_link':
      return 'Están prohibidos los enlaces externos de pago o mensajería (WhatsApp, Telegram, PayPal directo, transferencias por fuera). Todos los pagos se procesan de forma protegida en la plataforma.';
    case 'password_request':
      return 'Por seguridad, nunca solicites ni compartas contraseñas, códigos 2FA, PINs o datos de tarjetas por chat. El cliente debe escribir sus credenciales directamente en su pantalla.';
  }
}

function hasDisallowedPhone(text: string): boolean {
  if (INTERNATIONAL_OR_LABELED_PHONE_REGEX.test(text)) {
    INTERNATIONAL_OR_LABELED_PHONE_REGEX.lastIndex = 0;
    return true;
  }
  INTERNATIONAL_OR_LABELED_PHONE_REGEX.lastIndex = 0;

  const matches = text.match(LONG_PHONE_DIGIT_RUN_REGEX) ?? [];
  for (const candidate of matches) {
    const digitsOnly = candidate.replace(/\D/g, '');
    // Allow 9-digit RustDesk IDs; block 10+ digit sequences (unless explicitly a RustDesk 10-digit ID without phone cue)
    if (digitsOnly.length >= 10) {
      if (digitsOnly.length === 10 && RUSTDESK_CONTEXT_REGEX.test(text)) {
        continue;
      }
      return true;
    }
  }
  return false;
}

function redactSensitiveContent(text: string): string {
  let sanitized = text.trim();
  sanitized = sanitized.replace(EMAIL_REGEX, '[CORREO BLOQUEADO]');
  sanitized = sanitized.replace(
    EXTERNAL_PAYMENT_OR_MESSAGING_REGEX,
    '[ENLACE EXTERNO BLOQUEADO]'
  );
  sanitized = sanitized.replace(
    INTERNATIONAL_OR_LABELED_PHONE_REGEX,
    '[TELÉFONO BLOQUEADO]'
  );
  sanitized = sanitized.replace(LONG_PHONE_DIGIT_RUN_REGEX, (match) => {
    const digits = match.replace(/\D/g, '');
    if (digits.length >= 10 && !(digits.length === 10 && RUSTDESK_CONTEXT_REGEX.test(text))) {
      return '[TELÉFONO BLOQUEADO]';
    }
    return match;
  });
  sanitized = sanitized.replace(PASSWORD_REQUEST_REGEX, '[CREDENCIAL BLOQUEADA]');

  return sanitized.length > 180 ? `${sanitized.slice(0, 177)}...` : sanitized;
}

/**
 * Inspecciona un mensaje antes de enviarlo en el chat técnico de sala remota.
 * Bloquea desintermediación (teléfonos, correos personales, enlaces externos de pago/mensajería)
 * y solicitud de contraseñas/2FA, permitiendo IDs legítimos de RustDesk (9 dígitos).
 */
export function inspectChatMessage(rawText: string): ChatGuardResult {
  const text = rawText.trim();
  if (!text) {
    return {
      allowed: true,
      violations: [],
      primaryType: null,
      redactedExcerpt: '',
      userWarning: null,
    };
  }

  const foundTypes = new Set<PolicyInfractionType>();

  if (EMAIL_REGEX.test(text)) {
    foundTypes.add('personal_email');
  }
  EMAIL_REGEX.lastIndex = 0;

  if (EXTERNAL_PAYMENT_OR_MESSAGING_REGEX.test(text)) {
    foundTypes.add('external_payment_link');
  }
  EXTERNAL_PAYMENT_OR_MESSAGING_REGEX.lastIndex = 0;

  if (hasDisallowedPhone(text)) {
    foundTypes.add('phone_number');
  }

  if (PASSWORD_REQUEST_REGEX.test(text)) {
    foundTypes.add('password_request');
  }
  PASSWORD_REQUEST_REGEX.lastIndex = 0;

  if (foundTypes.size === 0) {
    return {
      allowed: true,
      violations: [],
      primaryType: null,
      redactedExcerpt: text.slice(0, 180),
      userWarning: null,
    };
  }

  // Priority order for primary infraction classification
  const priorityOrder: PolicyInfractionType[] = [
    'external_payment_link',
    'password_request',
    'phone_number',
    'personal_email',
  ];

  const orderedTypes = priorityOrder.filter((type) => foundTypes.has(type));
  const violations: ChatGuardViolation[] = orderedTypes.map((type) => ({
    type,
    label: getInfractionTypeLabel(type),
    guidance: getViolationGuidance(type),
  }));

  const primaryType = violations[0]?.type ?? null;
  const userWarning =
    violations.length === 1
      ? violations[0].guidance
      : `Mensaje bloqueado por seguridad (${violations.map((v) => v.label).join(', ')}). Mantén toda comunicación, credenciales y pagos exclusivamente dentro de Remote Support 365.`;

  return {
    allowed: false,
    violations,
    primaryType,
    redactedExcerpt: redactSensitiveContent(text),
    userWarning,
  };
}
