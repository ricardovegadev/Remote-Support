import type express from 'express';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { buildServerBusinessConfig } from '../../config/businessConfig.ts';
import type { SafeTroubleshootingGuide } from '../../data/safeTroubleshootingGuides.ts';
import type { AiFreeLimitsConfig, AiUsageCheckResult } from '../../utils/aiAssistantGuard.ts';
import type { SupportedLanguage } from '../../types/support.ts';

export function parseCliArg(flag: string): string | null {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === flag && args[i + 1]) return args[i + 1];
    if (arg.startsWith(`${flag}=`)) return arg.slice(flag.length + 1);
  }
  return null;
}

export const isProduction = process.env.NODE_ENV === 'production';
const cliPortRaw = parseCliArg('--port');
const cliPort = cliPortRaw ? Number(cliPortRaw) : NaN;
const envPort = process.env.PORT ? Number(process.env.PORT) : NaN;
export const PORT =
  Number.isFinite(cliPort) && cliPort > 0
    ? cliPort
    : isProduction && Number.isFinite(envPort) && envPort > 0
      ? envPort
      : 3000;
export const HOST = parseCliArg('--host') || '0.0.0.0';

export function getPaymentMode(): string {
  return process.env.PAYMENTS_MODE?.trim().toLowerCase() ?? 'live';
}

export function isSandboxPaymentsEnabled(): boolean {
  return !isProduction && getPaymentMode() === 'sandbox';
}

let adminSupabase: SupabaseClient | null | undefined;
export function getSupabaseAdmin(): SupabaseClient | null {
  if (adminSupabase !== undefined) return adminSupabase;
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (
    !url ||
    !serviceKey ||
    url.includes('YOUR_PROJECT_ID') ||
    serviceKey.includes('YOUR_')
  ) {
    adminSupabase = null;
    return null;
  }
  adminSupabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return adminSupabase;
}

export function hasConfiguredSupabaseServer(): boolean {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return Boolean(
    url && !url.includes('YOUR_PROJECT_ID') && serviceKey && !serviceKey.includes('YOUR_')
  );
}

export function isLocalSandboxOnly(): boolean {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const hasPublicUrl = Boolean(url && !url.includes('YOUR_PROJECT_ID'));
  return isSandboxPaymentsEnabled() && !hasPublicUrl;
}

export function isValidTicketCode(value: unknown): value is string {
  return typeof value === 'string' && /^RS-[A-Z0-9]{4,12}$/i.test(value.trim());
}

export function isValidUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value.trim()
    )
  );
}

export function safeTokenEquals(
  provided: unknown,
  expected: string | null | undefined
): boolean {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(provided.trim(), 'utf8');
  const b = Buffer.from(expected.trim(), 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function extractRoomToken(req: express.Request): string {
  const headerToken = req.headers['x-ticket-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  const bodyToken = req.body?.sessionToken;
  if (typeof bodyToken === 'string' && bodyToken.trim()) {
    return bodyToken.trim();
  }
  return '';
}

export type ServerOperatorRole = 'owner' | 'admin' | 'supervisor' | 'technician';

export type OperatorAuthedRequest = express.Request & {
  operator?: {
    userId: string;
    role: ServerOperatorRole;
  };
};

export interface ServerAppDeps {
  verifyOperatorToken?: (
    token: string,
    orgId?: string
  ) => Promise<{ userId: string; role: ServerOperatorRole } | null>;
  /** Verificador inyectable de tokens OIDC de Google Cloud Scheduler (ADR-12) */
  verifySchedulerOidcToken?: (token: string) => Promise<{
    valid: boolean;
    email?: string;
    audience?: string;
  }>;
  /** Inyección controlada para pruebas de despacho atómico (ADR-08) */
  dispatchTechnicians?: Array<{
    userId: string;
    email: string;
    fullName?: string;
    availabilityStatus: string;
    acceptingRequests: boolean;
    specialties: string[];
  }>;
  onDispatchEmailSent?: (event: {
    kind: 'initial' | 'reminder' | 'expired_client';
    to: string;
    ticketCode: string;
    subject: string;
    text: string;
  }) => void;
  dispatchNowFn?: () => number;
  autoCaptureNowFn?: () => number;
  evaluateTechnicianApplicationWithAi?: (input: {
    fullName: string;
    modality: 'half_time' | 'full_time';
    specialties: string[];
    certifications: string;
    technicalScore: number;
    attitudeScore: number;
    totalScore: number;
    recommendation: 'recommended_approve' | 'manual_review' | 'recommended_reject';
  }) => Promise<{
    summary?: string;
    adjustedRecommendation?: 'recommended_approve' | 'manual_review' | 'recommended_reject';
  } | null>;
  onTechnicianOnboardingEmailSent?: (event: {
    decision: 'approved' | 'rejected';
    to: string;
    fullName: string;
    registerUrl?: string;
  }) => void;
  /** Número explícito de saltos de proxy confiables para pruebas/Cloud Run (nunca booleano) */
  trustProxyHops?: number;
  /** Solo inyección controlada para pruebas automatizadas de Fase 2 */
  aiGuides?: readonly SafeTroubleshootingGuide[];
  aiLimits?: AiFreeLimitsConfig;
  aiNowFn?: () => number;
  /** Inyección controlada para probar consumo atómico de cuota (Supabase RPC) */
  consumeAiQuota?: (params: {
    sessionId: string;
    ip: string;
    ipKey: string;
    limits: AiFreeLimitsConfig;
  }) => Promise<AiUsageCheckResult>;
  generateReceptionistGuidance?: (args: {
    approvedGuides: SafeTroubleshootingGuide[];
    selectedGuide: SafeTroubleshootingGuide;
    stepIndex: number;
    osType: string;
    description: string;
    lang: SupportedLanguage;
  }) => Promise<{
    selectedGuideId: string | null;
    preDiagnosis: string;
    stepExplanation: string;
  } | null>;
}

export const SANDBOX_STRIPE_WEBHOOK_SECRET = `whsec_sandbox_${randomBytes(16).toString('hex')}`;
export const SANDBOX_PAYPAL_WEBHOOK_SECRET = randomBytes(24).toString('hex');

export const PUBLIC_ORGANIZATION_ID = '00000000-0000-4000-8000-000000000001';
export const INITIAL_SERVER_BUSINESS_CONFIG = buildServerBusinessConfig();
export const PUBLIC_SERVICE_TIERS = new Set<string>([
  ...INITIAL_SERVER_BUSINESS_CONFIG.serviceTiers.map((t) => t.id),
  ...INITIAL_SERVER_BUSINESS_CONFIG.pymePlans.map((p) => p.serviceTier),
]);
export const PUBLIC_OPERATING_SYSTEMS = new Set(['Windows', 'Mac', 'Linux', 'Mobile']);
export const PUBLIC_CATEGORIES = new Set([
  'Windows lento o bajo rendimiento',
  'Aplicaciones que no arrancan',
  'Pantallazos azules (BSOD)',
  'Problemas de Wi-Fi o red',
  'Errores de Microsoft 365 y Outlook',
  'Configuración de impresoras',
  'Eliminación de malware y virus',
  'Recuperación de archivos',
  'Actualizaciones de Windows',
  'VPN y acceso remoto',
  'Impresoras',
  'Correo/Office',
  'Sistema Operativo/Lentitud',
  'Redes/Wi-Fi',
  'Otro',
]);

export function isAdultBirthDate(value: string): boolean {
  const birthDate = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(birthDate.valueOf()) || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const today = new Date();
  const threshold = new Date(
    Date.UTC(today.getUTCFullYear() - 18, today.getUTCMonth(), today.getUTCDate())
  );
  return birthDate <= threshold;
}

export function createPublicTicketCode(): string {
  return `RS-${randomBytes(5).toString('hex').toUpperCase()}`;
}

export function getDispatchReminderMinutes(): number {
  const raw = Number(process.env.DISPATCH_REMINDER_MINUTES ?? 5);
  return Number.isFinite(raw) && raw > 0 ? raw : 5;
}

export function getDispatchExpiryMinutes(): number {
  const raw = Number(process.env.DISPATCH_EXPIRY_MINUTES ?? 15);
  return Number.isFinite(raw) && raw > 0 ? raw : 15;
}

export function getClosureMinPresenceMinutes(): number {
  const raw = Number(process.env.CLOSURE_MIN_PRESENCE_MINUTES ?? 3);
  return Number.isFinite(raw) && raw >= 0 ? raw : 3;
}

export function getNoShowRepeatThreshold(): number {
  const raw = Number(process.env.NO_SHOW_REPEAT_THRESHOLD ?? 2);
  return Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 2;
}

export function getPayoutReleaseHoldHours(): number {
  const raw = Number(process.env.PAYOUT_RELEASE_HOLD_HOURS ?? 48);
  return Number.isFinite(raw) && raw >= 0 ? raw : 48;
}
