export interface FrontendErrorPayload {
  message: string;
  source?: string;
  lineno?: number;
  colno?: number;
  error?: string;
  stack?: string;
  url: string;
  timestamp: string;
  portal: 'client_portal' | 'operations_center';
}

export interface FrontendPerformancePayload {
  metricName: string;
  value: number;
  rating?: 'good' | 'needs-improvement' | 'poor';
  navigationType?: string;
  url: string;
  timestamp: string;
  portal: 'client_portal' | 'operations_center';
}

let isMonitoringInitialized = false;
let sentryModulePromise: Promise<typeof import('@sentry/react')> | null = null;

function loadSentryIfConfigured(activeDsn?: string): Promise<typeof import('@sentry/react')> | null {
  if (!activeDsn) return null;
  if (!sentryModulePromise) {
    sentryModulePromise = import('@sentry/react');
  }
  return sentryModulePromise;
}

export function initFrontendMonitoring(dsn?: string) {
  if (isMonitoringInitialized) return;
  isMonitoringInitialized = true;

  const activeDsn = dsn || import.meta.env.VITE_SENTRY_DSN;

  const sentryPromise = loadSentryIfConfigured(activeDsn);
  if (sentryPromise && activeDsn) {
    void sentryPromise
      .then((Sentry) => {
        Sentry.init({
          dsn: activeDsn,
          integrations: [
            Sentry.browserTracingIntegration(),
            Sentry.replayIntegration({
              maskAllText: false,
              blockAllMedia: false,
            }),
          ],
          tracesSampleRate: 1.0,
          replaysSessionSampleRate: 0.1,
          replaysOnErrorSampleRate: 1.0,
          environment: import.meta.env.MODE || 'production',
        });
      })
      .catch((err) => {
        console.warn('[Monitoring] Sentry initialization fallback:', err);
      });
  }

  // Determine current portal context based on pathname
  const getPortalContext = (): 'client_portal' | 'operations_center' => {
    return window.location.pathname.startsWith('/dashboard') ||
      window.location.pathname.startsWith('/portal') ||
      window.location.pathname.includes('tech')
      ? 'operations_center'
      : 'client_portal';
  };

  // Global Error Listener
  window.addEventListener('error', (event) => {
    try {
      const payload: FrontendErrorPayload = {
        message: event.message || 'Uncaught Frontend Error',
        source: event.filename,
        lineno: event.lineno,
        colno: event.colno,
        error: event.error?.toString(),
        stack: event.error?.stack,
        url: window.location.href,
        timestamp: new Date().toISOString(),
        portal: getPortalContext(),
      };

      const pendingSentry = loadSentryIfConfigured(activeDsn);
      if (pendingSentry) {
        void pendingSentry.then((Sentry) => {
          Sentry.captureException(event.error || new Error(event.message));
        });
      }

      void sendErrorToBehaviorEndpoint(payload);
    } catch {
      // Prevent recursive error loops
    }
  });

  // Global Unhandled Promise Rejection Listener
  window.addEventListener('unhandledrejection', (event) => {
    try {
      const reason = event.reason;
      const message =
        reason instanceof Error ? reason.message : String(reason || 'Unhandled Promise Rejection');
      const stack = reason instanceof Error ? reason.stack : undefined;

      const payload: FrontendErrorPayload = {
        message,
        error: String(reason),
        stack,
        url: window.location.href,
        timestamp: new Date().toISOString(),
        portal: getPortalContext(),
      };

      const pendingSentry = loadSentryIfConfigured(activeDsn);
      if (pendingSentry) {
        void pendingSentry.then((Sentry) => {
          Sentry.captureException(reason instanceof Error ? reason : new Error(message));
        });
      }

      void sendErrorToBehaviorEndpoint(payload);
    } catch {
      // Prevent recursive loops
    }
  });

  // Observe Core Web Vitals & Load Metrics silently in the background and flush as a single batched request
  if (typeof PerformanceObserver !== 'undefined') {
    const pendingMetrics = new Map<string, FrontendPerformancePayload>();
    const observers: PerformanceObserver[] = [];
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let hasFlushed = false;

    const flushPerformanceBatch = () => {
      if (hasFlushed || pendingMetrics.size === 0) return;
      hasFlushed = true;
      if (flushTimer !== null) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      for (const observer of observers) {
        try {
          observer.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      }
      observers.length = 0;

      const metrics = Array.from(pendingMetrics.values());
      pendingMetrics.clear();
      const primary =
        metrics.find((m) => m.metricName === 'LCP') ??
        metrics.find((m) => m.metricName === 'PageLoad') ??
        metrics[0];

      sendPerformanceBatch({
        metricName: 'WebVitalsBatch',
        value: primary?.value ?? 0,
        rating: primary?.rating ?? 'good',
        navigationType: metrics.find((m) => m.navigationType)?.navigationType,
        url: window.location.href,
        timestamp: new Date().toISOString(),
        portal: getPortalContext(),
        metrics,
      });
    };

    const scheduleDeferredFlush = (delayMs = 4000) => {
      if (hasFlushed || flushTimer !== null) return;
      flushTimer = setTimeout(flushPerformanceBatch, delayMs);
    };

    const recordMetric = (payload: FrontendPerformancePayload) => {
      if (hasFlushed) return;
      pendingMetrics.set(payload.metricName, payload);
      scheduleDeferredFlush();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPerformanceBatch();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange, { once: true });
    window.addEventListener('pagehide', flushPerformanceBatch, { once: true });

    try {
      // Paint Timing / LCP
      const lcpObserver = new PerformanceObserver((entryList) => {
        const entries = entryList.getEntries();
        const lastEntry = entries[entries.length - 1] as PerformanceEntry & { startTime?: number };
        if (lastEntry?.startTime) {
          recordMetric({
            metricName: 'LCP',
            value: Math.round(lastEntry.startTime),
            rating: lastEntry.startTime < 2500 ? 'good' : lastEntry.startTime < 4000 ? 'needs-improvement' : 'poor',
            url: window.location.href,
            timestamp: new Date().toISOString(),
            portal: getPortalContext(),
          });
        }
      });
      lcpObserver.observe({ type: 'largest-contentful-paint', buffered: true });
      observers.push(lcpObserver);
    } catch {
      // Observer not supported or buffered error
    }

    try {
      // Cumulative Layout Shift (CLS)
      let clsScore = 0;
      const clsObserver = new PerformanceObserver((entryList) => {
        for (const entry of entryList.getEntries() as Array<PerformanceEntry & { value?: number; hadRecentInput?: boolean }>) {
          if (!entry.hadRecentInput && typeof entry.value === 'number') {
            clsScore += entry.value;
          }
        }
        recordMetric({
          metricName: 'CLS',
          value: Number(clsScore.toFixed(4)),
          rating: clsScore < 0.1 ? 'good' : clsScore < 0.25 ? 'needs-improvement' : 'poor',
          url: window.location.href,
          timestamp: new Date().toISOString(),
          portal: getPortalContext(),
        });
      });
      clsObserver.observe({ type: 'layout-shift', buffered: true });
      observers.push(clsObserver);
    } catch {
      // CLS observer not supported
    }

    try {
      // Navigation Timing
      const collectNavTiming = () => {
        setTimeout(() => {
          const navEntry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
          if (navEntry) {
            const loadTime = Math.round(navEntry.loadEventEnd - navEntry.startTime);
            const ttfb = Math.round(navEntry.responseStart - navEntry.requestStart);
            if (loadTime > 0) {
              recordMetric({
                metricName: 'PageLoad',
                value: loadTime,
                rating: loadTime < 3000 ? 'good' : loadTime < 6000 ? 'needs-improvement' : 'poor',
                navigationType: navEntry.type,
                url: window.location.href,
                timestamp: new Date().toISOString(),
                portal: getPortalContext(),
              });
            }
            if (ttfb > 0) {
              recordMetric({
                metricName: 'TTFB',
                value: ttfb,
                rating: ttfb < 800 ? 'good' : ttfb < 1800 ? 'needs-improvement' : 'poor',
                url: window.location.href,
                timestamp: new Date().toISOString(),
                portal: getPortalContext(),
              });
            }
          }
        }, 500);
      };

      if (document.readyState === 'complete') {
        collectNavTiming();
      } else {
        window.addEventListener('load', collectNavTiming, { once: true });
      }
    } catch {
      // Navigation timing error
    }
  }
}

export function captureFrontendError(error: Error | string, context?: Record<string, unknown>) {
  try {
    const errorObj = typeof error === 'string' ? new Error(error) : error;
    const portal = window.location.pathname.startsWith('/dashboard') ? 'operations_center' : 'client_portal';

    const pendingSentry = loadSentryIfConfigured(import.meta.env.VITE_SENTRY_DSN);
    if (pendingSentry) {
      void pendingSentry
        .then((Sentry) => {
          Sentry.withScope((scope) => {
            if (context) scope.setContext('details', context);
            Sentry.captureException(errorObj);
          });
        })
        .catch(() => {
          // Silent fail if monitoring SDK fails to load
        });
    }

    const payload: FrontendErrorPayload = {
      message: errorObj.message,
      error: errorObj.toString(),
      stack: errorObj.stack,
      url: window.location.href,
      timestamp: new Date().toISOString(),
      portal,
    };

    void sendErrorToBehaviorEndpoint(payload);
  } catch {
    // Fail safe
  }
}

async function sendErrorToBehaviorEndpoint(payload: FrontendErrorPayload) {
  try {
    await fetch('/api/monitoring/errors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    // Silent fail in offline or network drop
  }
}

interface FrontendPerformanceBatchPayload extends FrontendPerformancePayload {
  metrics: FrontendPerformancePayload[];
}

function sendPerformanceBatch(payload: FrontendPerformanceBatchPayload) {
  try {
    const body = JSON.stringify(payload);
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'application/json' });
      if (navigator.sendBeacon('/api/monitoring/performance', blob)) {
        return;
      }
    }
    void fetch('/api/monitoring/performance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {
      // Silent fail in offline or network drop
    });
  } catch {
    // Silent fail in offline or network drop
  }
}
