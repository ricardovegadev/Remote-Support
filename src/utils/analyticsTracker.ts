import type {
  BehavioralDeviceType,
  BehavioralEventRecord,
} from '../types/support';
import { hasAnalyticsConsent } from './cookieConsent';
import { generateUuid } from './ticketLogic';

const BEHAVIORAL_EVENTS_STORAGE_KEY = 'rs365_behavioral_events_v1';
const BEHAVIORAL_SESSION_KEY = 'rs365_analytics_session_v1';
const MAX_LOCAL_EVENTS = 500;
const DEFAULT_ORG_ID = '00000000-0000-4000-8000-000000000001';

export type BehavioralEventType =
  | 'hero_click'
  | 'wizard_step'
  | 'plan_select'
  | 'checkout_start'
  | 'payment_confirmed'
  | 'page_view'
  | 'cta_click';

export interface TrackBehaviorEventInput {
  route: string;
  eventType: BehavioralEventType;
  elementId: string;
  elementLabel: string;
  metadata?: Record<string, string | number | boolean | null>;
  organizationId?: string;
}

export interface TrackBehaviorEventOptions {
  consentOverride?: boolean;
  skipRemote?: boolean;
  deviceTypeOverride?: BehavioralDeviceType;
}

export interface TrackBehaviorEventResult {
  tracked: boolean;
  reason: 'recorded' | 'consent_required';
  event: BehavioralEventRecord | null;
}

type RemoteEventSink = (event: BehavioralEventRecord) => void | Promise<void>;
let registeredRemoteSink: RemoteEventSink | null = null;

export function registerBehavioralEventRemoteSink(sink: RemoteEventSink | null): void {
  registeredRemoteSink = sink;
}

export function detectBehavioralDeviceType(): BehavioralDeviceType {
  if (typeof window === 'undefined') return 'desktop';
  const width = window.innerWidth;
  if (width < 768) return 'mobile';
  if (width <= 1280) return 'tablet';
  return 'desktop';
}

function getOrCreateAnalyticsSessionId(): string {
  if (typeof window === 'undefined') return 'server-session';
  try {
    const existing = window.sessionStorage.getItem(BEHAVIORAL_SESSION_KEY);
    if (existing) return existing;
    const next = `sess_${generateUuid().slice(0, 12)}`;
    window.sessionStorage.setItem(BEHAVIORAL_SESSION_KEY, next);
    return next;
  } catch {
    return `sess_${Date.now()}`;
  }
}

export function loadBehavioralEvents(): BehavioralEventRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(BEHAVIORAL_EVENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as BehavioralEventRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveBehavioralEvents(events: BehavioralEventRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      BEHAVIORAL_EVENTS_STORAGE_KEY,
      JSON.stringify(events.slice(0, MAX_LOCAL_EVENTS))
    );
  } catch {
    // Ignore storage quota issues in restricted browsers
  }
}

/**
 * Registra un evento de interacción respetando estrictamente el consentimiento GDPR
 * de cookies (`rs365_cookie_consent`). Si no hay consentimiento analítico, no guarda nada.
 */
export function trackBehaviorEvent(
  input: TrackBehaviorEventInput,
  options?: TrackBehaviorEventOptions
): TrackBehaviorEventResult {
  const consented =
    typeof options?.consentOverride === 'boolean'
      ? options.consentOverride
      : hasAnalyticsConsent();

  if (!consented) {
    return {
      tracked: false,
      reason: 'consent_required',
      event: null,
    };
  }

  const event: BehavioralEventRecord = {
    id: generateUuid(),
    organization_id: input.organizationId ?? DEFAULT_ORG_ID,
    session_id: getOrCreateAnalyticsSessionId(),
    route: input.route || '/',
    event_type: input.eventType,
    element_id: input.elementId,
    element_label: input.elementLabel,
    device_type: options?.deviceTypeOverride ?? detectBehavioralDeviceType(),
    metadata: input.metadata,
    created_at: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    const existing = loadBehavioralEvents();
    saveBehavioralEvents([event, ...existing]);
  }

  if (!options?.skipRemote && registeredRemoteSink) {
    try {
      void registeredRemoteSink(event);
    } catch {
      // Non-blocking analytics telemetry
    }
  }

  return {
    tracked: true,
    reason: 'recorded',
    event,
  };
}

export interface BehaviorTopElement {
  elementId: string;
  elementLabel: string;
  route: string;
  clicks: number;
  sharePercent: number;
}

export interface BehaviorFunnelStage {
  id: string;
  label: string;
  count: number;
  conversionFromStartPercent: number;
}

export interface BehaviorAnalyticsSummary {
  totalEvents: number;
  uniqueSessions: number;
  byDevice: {
    desktop: number;
    tablet: number;
    mobile: number;
  };
  diagnosticToCheckoutRate: number;
  checkoutCompletionRate: number;
  topElements: BehaviorTopElement[];
  funnel: BehaviorFunnelStage[];
}

export function computeBehaviorAnalyticsSummary(
  events: BehavioralEventRecord[]
): BehaviorAnalyticsSummary {
  const byDevice = { desktop: 0, tablet: 0, mobile: 0 };
  const sessionSet = new Set<string>();
  const elementMap = new Map<
    string,
    { elementId: string; elementLabel: string; route: string; clicks: number }
  >();

  let heroOrPortalCount = 0;
  let diagnosticCount = 0;
  let planSelectCount = 0;
  let checkoutStartCount = 0;
  let paymentConfirmedCount = 0;

  for (const event of events) {
    if (event.session_id) sessionSet.add(event.session_id);
    if (event.device_type === 'mobile') {
      byDevice.mobile += 1;
    } else if (event.device_type === 'tablet') {
      byDevice.tablet += 1;
    } else {
      byDevice.desktop += 1;
    }

    const key = `${event.element_id}::${event.route}`;
    const existing = elementMap.get(key) ?? {
      elementId: event.element_id,
      elementLabel: event.element_label || event.element_id,
      route: event.route || '/',
      clicks: 0,
    };
    existing.clicks += 1;
    elementMap.set(key, existing);

    switch (event.event_type) {
      case 'hero_click':
      case 'page_view':
      case 'cta_click':
        heroOrPortalCount += 1;
        break;
      case 'wizard_step':
        diagnosticCount += 1;
        break;
      case 'plan_select':
        planSelectCount += 1;
        break;
      case 'checkout_start':
        checkoutStartCount += 1;
        break;
      case 'payment_confirmed':
        paymentConfirmedCount += 1;
        break;
      default:
        break;
    }
  }

  const totalEvents = events.length;
  const topElements: BehaviorTopElement[] = Array.from(elementMap.values())
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 8)
    .map((item) => ({
      ...item,
      sharePercent:
        totalEvents > 0 ? Math.round((item.clicks / totalEvents) * 100) : 0,
    }));

  const stage1 = Math.max(heroOrPortalCount, diagnosticCount, planSelectCount, checkoutStartCount, paymentConfirmedCount);
  const pct = (count: number, base: number) =>
    base > 0 ? Math.min(100, Math.round((count / base) * 100)) : 0;

  const funnel: BehaviorFunnelStage[] = [
    {
      id: 'hero',
      label: 'Hero / Portal Cliente',
      count: heroOrPortalCount,
      conversionFromStartPercent: stage1 > 0 ? pct(heroOrPortalCount, stage1) : 0,
    },
    {
      id: 'wizard',
      label: 'Diagnóstico IA',
      count: diagnosticCount,
      conversionFromStartPercent: stage1 > 0 ? pct(diagnosticCount, stage1) : 0,
    },
    {
      id: 'plan',
      label: 'Selección de Plan',
      count: planSelectCount,
      conversionFromStartPercent: stage1 > 0 ? pct(planSelectCount, stage1) : 0,
    },
    {
      id: 'checkout',
      label: 'Inicio de Checkout',
      count: checkoutStartCount,
      conversionFromStartPercent: stage1 > 0 ? pct(checkoutStartCount, stage1) : 0,
    },
    {
      id: 'payment',
      label: 'Pago Autorizado / Confirmado',
      count: paymentConfirmedCount,
      conversionFromStartPercent:
        stage1 > 0 ? pct(paymentConfirmedCount, stage1) : 0,
    },
  ];

  const diagnosticToCheckoutRate = pct(checkoutStartCount, diagnosticCount);
  const checkoutCompletionRate = pct(paymentConfirmedCount, checkoutStartCount);

  return {
    totalEvents,
    uniqueSessions: sessionSet.size,
    byDevice,
    diagnosticToCheckoutRate,
    checkoutCompletionRate,
    topElements,
    funnel,
  };
}
