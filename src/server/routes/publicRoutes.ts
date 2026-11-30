import express from 'express';
import { buildServerBusinessConfig } from '../../config/businessConfig.ts';
import {
  DEFAULT_USD_RATES,
  extractCountryFromAcceptLanguage,
  getCurrencyForCountry,
  isPrivateIpAddress,
  sanitizeExchangeRates,
  type SupportedCurrencyCode,
} from '../../utils/currency.ts';
import { getSupabaseAdmin } from '../core/config.ts';
import { resolveTrustedClientIp } from '../core/rateLimit.ts';

export function createPublicRouter(): express.Router {
  const router = express.Router();

  let cachedHumanReviewColumns: boolean | null = null;
  async function checkHumanReviewColumns(): Promise<boolean> {
    if (cachedHumanReviewColumns !== null) return cachedHumanReviewColumns;
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      cachedHumanReviewColumns = true;
      return true;
    }
    const { error } = await supabase.from('tickets').select('human_reviewed_at').limit(1);
    cachedHumanReviewColumns = !error;
    return cachedHumanReviewColumns;
  }

  router.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  router.get('/api/schema-status', async (_req, res) => {
    const humanReviewColumns = await checkHumanReviewColumns();
    res.json({ ok: true, humanReviewColumns });
  });

  router.get('/api/config/business', (_req, res) => {
    res.json({
      success: true,
      config: buildServerBusinessConfig(),
    });
  });

  router.get('/api/public/availability', async (_req, res) => {
    try {
      const supabase = getSupabaseAdmin();
      if (!supabase) {
        res.json({
          success: true,
          isRealData: false,
          onlineTechnicians: null,
          estimatedWaitMinutes: null,
        });
        return;
      }

      const { count, error: membersError } = await supabase
        .from('organization_members')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'active')
        .eq('availability_status', 'available')
        .eq('accepting_requests', true);

      if (membersError || typeof count !== 'number' || count <= 0) {
        res.json({
          success: true,
          isRealData: false,
          onlineTechnicians: null,
          estimatedWaitMinutes: null,
        });
        return;
      }

      let estimatedWaitMinutes: number | null = null;
      const { data: recentClaimed } = await supabase
        .from('tickets')
        .select('created_at, claimed_at')
        .not('claimed_at', 'is', null)
        .order('created_at', { ascending: false })
        .limit(20);

      if (Array.isArray(recentClaimed) && recentClaimed.length > 0) {
        const diffs: number[] = [];
        for (const row of recentClaimed) {
          const start = Date.parse(String(row.created_at ?? ''));
          const end = Date.parse(String(row.claimed_at ?? ''));
          if (!Number.isNaN(start) && !Number.isNaN(end) && end >= start) {
            const mins = Math.max(1, (end - start) / 60000);
            if (mins <= 180) {
              diffs.push(mins);
            }
          }
        }
        if (diffs.length > 0) {
          const avg = diffs.reduce((acc, v) => acc + v, 0) / diffs.length;
          estimatedWaitMinutes = Math.max(1, Math.round(avg));
        }
      }

      res.json({
        success: true,
        isRealData: true,
        onlineTechnicians: count,
        estimatedWaitMinutes,
      });
    } catch {
      res.json({
        success: true,
        isRealData: false,
        onlineTechnicians: null,
        estimatedWaitMinutes: null,
      });
    }
  });

  // Geo-Currency detection (zero-PII CDN headers / Accept-Language + 12h cached FX rates)
  let fxRatesCache: {
    rates: Record<SupportedCurrencyCode, number>;
    source: 'live' | 'reference';
    updatedAt: string;
    expiresAt: number;
  } | null = null;

  async function resolveExchangeRates(): Promise<{
    rates: Record<SupportedCurrencyCode, number>;
    source: 'live' | 'reference';
    updatedAt: string;
  }> {
    const now = Date.now();
    if (fxRatesCache && fxRatesCache.expiresAt > now) {
      return {
        rates: fxRatesCache.rates,
        source: fxRatesCache.source,
        updatedAt: fxRatesCache.updatedAt,
      };
    }

    const fallbackResult = {
      rates: { ...DEFAULT_USD_RATES },
      source: 'reference' as const,
      updatedAt: new Date(now).toISOString(),
    };

    if (process.env.DISABLE_LIVE_FX === 'true' || process.env.NODE_ENV === 'test') {
      fxRatesCache = { ...fallbackResult, expiresAt: now + 12 * 60 * 60 * 1000 };
      return fallbackResult;
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 1800);
      const fxRes = await fetch('https://open.er-api.com/v6/latest/USD', {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(timeoutId);

      if (fxRes.ok) {
        const fxJson = (await fxRes.json()) as {
          result?: string;
          rates?: Record<string, unknown>;
        };
        if (fxJson.result === 'success' && fxJson.rates) {
          const sanitized = sanitizeExchangeRates(fxJson.rates);
          const liveResult = {
            rates: sanitized,
            source: 'live' as const,
            updatedAt: new Date(now).toISOString(),
          };
          fxRatesCache = { ...liveResult, expiresAt: now + 12 * 60 * 60 * 1000 };
          return liveResult;
        }
      }
    } catch {
      // Fall back to curated reference FX rates silently without blocking UX
    }

    fxRatesCache = { ...fallbackResult, expiresAt: now + 30 * 60 * 1000 };
    return fallbackResult;
  }

  const ipCountryCache = new Map<string, { countryCode: string; expiresAt: number }>();

  async function resolveCountryFromPublicIp(rawIp: string | null | undefined): Promise<string | null> {
    if (process.env.DISABLE_LIVE_GEO_IP === 'true' || process.env.NODE_ENV === 'test') {
      return null;
    }
    const cleanIp = String(rawIp ?? '')
      .split(',')[0]
      ?.trim()
      .replace(/^::ffff:/i, '');
    if (!cleanIp || isPrivateIpAddress(cleanIp)) {
      return null;
    }
    // Validate strict IPv4 or IPv6 syntax before embedding in URL path
    if (!/^[0-9a-fA-F:.]{3,45}$/.test(cleanIp)) {
      return null;
    }

    const now = Date.now();
    const cached = ipCountryCache.get(cleanIp);
    if (cached && cached.expiresAt > now) {
      return cached.countryCode;
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 1200);
      const geoRes = await fetch(`https://api.country.is/${encodeURIComponent(cleanIp)}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(timeoutId);

      if (geoRes.ok) {
        const geoJson = (await geoRes.json()) as { country?: unknown };
        const code = String(geoJson.country ?? '').trim().toUpperCase();
        if (/^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'T1' && code !== 'ZZ') {
          if (ipCountryCache.size >= 1000) {
            const oldestKey = ipCountryCache.keys().next().value;
            if (oldestKey) ipCountryCache.delete(oldestKey);
          }
          ipCountryCache.set(cleanIp, { countryCode: code, expiresAt: now + 12 * 60 * 60 * 1000 });
          return code;
        }
      }
    } catch {
      // Non-blocking fallback to Accept-Language / browser timezone
    }
    return null;
  }

  router.get('/api/public/geo-currency', async (req, res) => {
    const geoHeaders = [
      'cf-ipcountry',
      'x-vercel-ip-country',
      'x-appengine-country',
      'x-country-code',
      'x-geo-country',
    ] as const;

    let countryCode: string | null = null;
    let source: 'header' | 'ip' | 'accept-language' | 'default' = 'default';

    for (const headerName of geoHeaders) {
      const rawVal = req.headers[headerName];
      const normalized = (Array.isArray(rawVal) ? rawVal[0] : rawVal ?? '')
        .trim()
        .toUpperCase();
      if (/^[A-Z]{2}$/.test(normalized) && normalized !== 'XX' && normalized !== 'T1' && normalized !== 'ZZ') {
        countryCode = normalized;
        source = 'header';
        break;
      }
    }

    if (!countryCode) {
      const clientIp = resolveTrustedClientIp(req);
      const ipCountry = await resolveCountryFromPublicIp(clientIp === 'unknown' ? null : clientIp);
      if (ipCountry) {
        countryCode = ipCountry;
        source = 'ip';
      }
    }

    if (!countryCode) {
      const acceptLang = req.headers['accept-language'];
      const langCountry = extractCountryFromAcceptLanguage(
        Array.isArray(acceptLang) ? acceptLang[0] : acceptLang
      );
      if (langCountry) {
        countryCode = langCountry;
        source = 'accept-language';
      }
    }

    const resolvedCountry = countryCode ?? 'US';
    const currencyCode = getCurrencyForCountry(resolvedCountry);
    const fx = await resolveExchangeRates();

    res.setHeader('Cache-Control', 'private, max-age=300');
    res.json({
      success: true,
      countryCode: resolvedCountry,
      currencyCode,
      source,
      rates: fx.rates,
      ratesSource: fx.source,
      updatedAt: fx.updatedAt,
    });
  });

  return router;
}
