/**
 * Pure Geo-Based Local Currency Engine for Remote Support 365.
 *
 * Authoritative billing & settlement remain strictly in USD on server.ts (ADR-02 / ADR-06).
 * This module provides deterministic country/currency detection (CDN headers, Accept-Language,
 * browser IANA timezone & locale) and transparent local price formatting for customers.
 */

export type SupportedCurrencyCode =
  | 'USD'
  | 'EUR'
  | 'MXN'
  | 'COP'
  | 'PEN'
  | 'CLP'
  | 'ARS'
  | 'BRL'
  | 'CRC'
  | 'DOP'
  | 'GTQ'
  | 'UYU'
  | 'BOB'
  | 'PYG'
  | 'CAD'
  | 'GBP';

export interface CurrencyMetadata {
  code: SupportedCurrencyCode;
  symbol: string;
  label: string;
  regionHint: string;
  locale: string;
  zeroDecimal: boolean;
}

export const SUPPORTED_CURRENCIES: readonly CurrencyMetadata[] = [
  { code: 'USD', symbol: '$', label: 'USD ($)', regionHint: 'EE. UU. / Ecuador / Panamá', locale: 'en-US', zeroDecimal: false },
  { code: 'EUR', symbol: '€', label: 'EUR (€)', regionHint: 'España / Europa', locale: 'es-ES', zeroDecimal: false },
  { code: 'MXN', symbol: '$', label: 'MXN ($)', regionHint: 'México', locale: 'es-MX', zeroDecimal: true },
  { code: 'COP', symbol: '$', label: 'COP ($)', regionHint: 'Colombia', locale: 'es-CO', zeroDecimal: true },
  { code: 'PEN', symbol: 'S/', label: 'PEN (S/)', regionHint: 'Perú', locale: 'es-PE', zeroDecimal: false },
  { code: 'CLP', symbol: '$', label: 'CLP ($)', regionHint: 'Chile', locale: 'es-CL', zeroDecimal: true },
  { code: 'ARS', symbol: '$', label: 'ARS ($)', regionHint: 'Argentina', locale: 'es-AR', zeroDecimal: true },
  { code: 'BRL', symbol: 'R$', label: 'BRL (R$)', regionHint: 'Brasil', locale: 'pt-BR', zeroDecimal: false },
  { code: 'CRC', symbol: '₡', label: 'CRC (₡)', regionHint: 'Costa Rica', locale: 'es-CR', zeroDecimal: true },
  { code: 'DOP', symbol: 'RD$', label: 'DOP (RD$)', regionHint: 'Rep. Dominicana', locale: 'es-DO', zeroDecimal: true },
  { code: 'GTQ', symbol: 'Q', label: 'GTQ (Q)', regionHint: 'Guatemala', locale: 'es-GT', zeroDecimal: false },
  { code: 'UYU', symbol: '$U', label: 'UYU ($U)', regionHint: 'Uruguay', locale: 'es-UY', zeroDecimal: true },
  { code: 'BOB', symbol: 'Bs', label: 'BOB (Bs)', regionHint: 'Bolivia', locale: 'es-BO', zeroDecimal: false },
  { code: 'PYG', symbol: '₲', label: 'PYG (₲)', regionHint: 'Paraguay', locale: 'es-PY', zeroDecimal: true },
  { code: 'CAD', symbol: '$', label: 'CAD ($)', regionHint: 'Canadá', locale: 'en-CA', zeroDecimal: false },
  { code: 'GBP', symbol: '£', label: 'GBP (£)', regionHint: 'Reino Unido', locale: 'en-GB', zeroDecimal: false },
] as const;

const CURRENCY_META_MAP = new Map<SupportedCurrencyCode, CurrencyMetadata>(
  SUPPORTED_CURRENCIES.map((item) => [item.code, item])
);

/**
 * Fallback reference FX rates relative to 1 USD.
 * Automatically refreshed by GET /api/public/geo-currency when live FX API is reachable.
 */
export const DEFAULT_USD_RATES: Readonly<Record<SupportedCurrencyCode, number>> = {
  USD: 1,
  EUR: 0.92,
  MXN: 20.1,
  COP: 4250,
  PEN: 3.75,
  CLP: 960,
  ARS: 1050,
  BRL: 5.8,
  CRC: 515,
  DOP: 60.5,
  GTQ: 7.75,
  UYU: 42.5,
  BOB: 6.91,
  PYG: 7800,
  CAD: 1.4,
  GBP: 0.79,
};

export const COUNTRY_TO_CURRENCY: Readonly<Record<string, SupportedCurrencyCode>> = {
  // USD countries
  US: 'USD',
  EC: 'USD',
  PA: 'USD',
  SV: 'USD',
  PR: 'USD',
  // LATAM
  MX: 'MXN',
  CO: 'COP',
  PE: 'PEN',
  CL: 'CLP',
  AR: 'ARS',
  BR: 'BRL',
  CR: 'CRC',
  DO: 'DOP',
  GT: 'GTQ',
  UY: 'UYU',
  BO: 'BOB',
  PY: 'PYG',
  // North America & UK
  CA: 'CAD',
  GB: 'GBP',
  UK: 'GBP',
  // Eurozone
  ES: 'EUR',
  DE: 'EUR',
  FR: 'EUR',
  IT: 'EUR',
  PT: 'EUR',
  NL: 'EUR',
  BE: 'EUR',
  IE: 'EUR',
  AT: 'EUR',
  FI: 'EUR',
  GR: 'EUR',
  LU: 'EUR',
};

export const COUNTRY_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  US: 'Estados Unidos',
  EC: 'Ecuador',
  PA: 'Panamá',
  SV: 'El Salvador',
  PR: 'Puerto Rico',
  MX: 'México',
  CO: 'Colombia',
  PE: 'Perú',
  CL: 'Chile',
  AR: 'Argentina',
  BR: 'Brasil',
  CR: 'Costa Rica',
  DO: 'República Dominicana',
  GT: 'Guatemala',
  UY: 'Uruguay',
  BO: 'Bolivia',
  PY: 'Paraguay',
  CA: 'Canadá',
  GB: 'Reino Unido',
  ES: 'España',
  DE: 'Alemania',
  FR: 'Francia',
  IT: 'Italia',
  PT: 'Portugal',
};

export interface CountryOption {
  code: string;
  name: string;
  currencyCode: SupportedCurrencyCode;
  currencySymbol: string;
  region: 'latam' | 'north_america' | 'europe';
}

export const SUPPORTED_COUNTRIES: readonly CountryOption[] = [
  { code: 'EC', name: 'Ecuador', currencyCode: 'USD', currencySymbol: '$', region: 'latam' },
  { code: 'US', name: 'Estados Unidos', currencyCode: 'USD', currencySymbol: '$', region: 'north_america' },
  { code: 'MX', name: 'México', currencyCode: 'MXN', currencySymbol: '$', region: 'latam' },
  { code: 'CO', name: 'Colombia', currencyCode: 'COP', currencySymbol: '$', region: 'latam' },
  { code: 'ES', name: 'España', currencyCode: 'EUR', currencySymbol: '€', region: 'europe' },
  { code: 'PE', name: 'Perú', currencyCode: 'PEN', currencySymbol: 'S/', region: 'latam' },
  { code: 'CL', name: 'Chile', currencyCode: 'CLP', currencySymbol: '$', region: 'latam' },
  { code: 'AR', name: 'Argentina', currencyCode: 'ARS', currencySymbol: '$', region: 'latam' },
  { code: 'BR', name: 'Brasil', currencyCode: 'BRL', currencySymbol: 'R$', region: 'latam' },
  { code: 'CR', name: 'Costa Rica', currencyCode: 'CRC', currencySymbol: '₡', region: 'latam' },
  { code: 'PA', name: 'Panamá', currencyCode: 'USD', currencySymbol: '$', region: 'latam' },
  { code: 'DO', name: 'República Dominicana', currencyCode: 'DOP', currencySymbol: 'RD$', region: 'latam' },
  { code: 'GT', name: 'Guatemala', currencyCode: 'GTQ', currencySymbol: 'Q', region: 'latam' },
  { code: 'UY', name: 'Uruguay', currencyCode: 'UYU', currencySymbol: '$U', region: 'latam' },
  { code: 'BO', name: 'Bolivia', currencyCode: 'BOB', currencySymbol: 'Bs', region: 'latam' },
  { code: 'PY', name: 'Paraguay', currencyCode: 'PYG', currencySymbol: '₲', region: 'latam' },
  { code: 'SV', name: 'El Salvador', currencyCode: 'USD', currencySymbol: '$', region: 'latam' },
  { code: 'PR', name: 'Puerto Rico', currencyCode: 'USD', currencySymbol: '$', region: 'latam' },
  { code: 'CA', name: 'Canadá', currencyCode: 'CAD', currencySymbol: '$', region: 'north_america' },
  { code: 'GB', name: 'Reino Unido', currencyCode: 'GBP', currencySymbol: '£', region: 'europe' },
  { code: 'DE', name: 'Alemania', currencyCode: 'EUR', currencySymbol: '€', region: 'europe' },
  { code: 'FR', name: 'Francia', currencyCode: 'EUR', currencySymbol: '€', region: 'europe' },
  { code: 'IT', name: 'Italia', currencyCode: 'EUR', currencySymbol: '€', region: 'europe' },
  { code: 'PT', name: 'Portugal', currencyCode: 'EUR', currencySymbol: '€', region: 'europe' },
] as const;

const COUNTRY_OPTION_MAP = new Map<string, CountryOption>(
  SUPPORTED_COUNTRIES.map((item) => [item.code, item])
);

const TIMEZONE_TO_COUNTRY: Readonly<Record<string, string>> = {
  // Ecuador / Panama / El Salvador
  'America/Guayaquil': 'EC',
  'Pacific/Galapagos': 'EC',
  'America/Panama': 'PA',
  'America/El_Salvador': 'SV',
  'America/Puerto_Rico': 'PR',
  // Mexico
  'America/Mexico_City': 'MX',
  'America/Monterrey': 'MX',
  'America/Cancun': 'MX',
  'America/Tijuana': 'MX',
  'America/Merida': 'MX',
  'America/Mazatlan': 'MX',
  'America/Chihuahua': 'MX',
  'America/Hermosillo': 'MX',
  // South & Central America
  'America/Bogota': 'CO',
  'America/Lima': 'PE',
  'America/Santiago': 'CL',
  'America/Argentina/Buenos_Aires': 'AR',
  'America/Buenos_Aires': 'AR',
  'America/Argentina/Cordoba': 'AR',
  'America/Argentina/Mendoza': 'AR',
  'America/Sao_Paulo': 'BR',
  'America/Fortaleza': 'BR',
  'America/Manaus': 'BR',
  'America/Recife': 'BR',
  'America/Costa_Rica': 'CR',
  'America/Santo_Domingo': 'DO',
  'America/Guatemala': 'GT',
  'America/Montevideo': 'UY',
  'America/La_Paz': 'BO',
  'America/Asuncion': 'PY',
  // Canada
  'America/Toronto': 'CA',
  'America/Vancouver': 'CA',
  'America/Montreal': 'CA',
  'America/Edmonton': 'CA',
  'America/Halifax': 'CA',
  // Europe
  'Europe/Madrid': 'ES',
  'Atlantic/Canary': 'ES',
  'Europe/London': 'GB',
  'Europe/Paris': 'FR',
  'Europe/Berlin': 'DE',
  'Europe/Rome': 'IT',
  'Europe/Lisbon': 'PT',
  'Europe/Amsterdam': 'NL',
  'Europe/Brussels': 'BE',
  'Europe/Dublin': 'IE',
  'Europe/Vienna': 'AT',
};

export function isSupportedCurrency(value: unknown): value is SupportedCurrencyCode {
  return (
    typeof value === 'string' &&
    CURRENCY_META_MAP.has(value.trim().toUpperCase() as SupportedCurrencyCode)
  );
}

export function isSupportedCountry(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    COUNTRY_OPTION_MAP.has(value.trim().toUpperCase())
  );
}

export function getCountryOption(countryCode: string | null | undefined): CountryOption {
  const normalized = String(countryCode ?? '').trim().toUpperCase();
  const normalizedAlias = normalized === 'UK' ? 'GB' : normalized;
  return (
    COUNTRY_OPTION_MAP.get(normalizedAlias) ??
    COUNTRY_OPTION_MAP.get('US') ??
    SUPPORTED_COUNTRIES[1]
  );
}

export function getDefaultCountryForCurrency(currencyCode: SupportedCurrencyCode): string {
  const match = SUPPORTED_COUNTRIES.find((item) => item.currencyCode === currencyCode);
  return match?.code ?? 'US';
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function filterCountries(query: string): readonly CountryOption[] {
  const needle = normalizeSearchText(query);
  if (!needle) return SUPPORTED_COUNTRIES;
  return SUPPORTED_COUNTRIES.filter((country) => {
    const haystack = normalizeSearchText(
      `${country.name} ${country.code} ${country.currencyCode}`
    );
    return haystack.includes(needle);
  });
}

export function isPrivateIpAddress(rawIp: string | null | undefined): boolean {
  const ip = String(rawIp ?? '')
    .trim()
    .replace(/^::ffff:/i, '');
  if (!ip) return true;
  if (
    ip === '127.0.0.1' ||
    ip === '::1' ||
    ip === 'localhost' ||
    ip === '0.0.0.0' ||
    ip.startsWith('10.') ||
    ip.startsWith('192.168.') ||
    ip.startsWith('169.254.') ||
    ip.startsWith('fc') ||
    ip.startsWith('fd') ||
    ip.startsWith('fe80:')
  ) {
    return true;
  }
  const match172 = /^172\.(\d+)\./.exec(ip);
  if (match172) {
    const secondOctet = Number(match172[1]);
    if (secondOctet >= 16 && secondOctet <= 31) return true;
  }
  return false;
}

export function getCurrencyMetadata(code: SupportedCurrencyCode): CurrencyMetadata {
  return CURRENCY_META_MAP.get(code) ?? SUPPORTED_CURRENCIES[0];
}

export function getCurrencyForCountry(countryCode: string | null | undefined): SupportedCurrencyCode {
  const normalized = String(countryCode ?? '').trim().toUpperCase();
  return COUNTRY_TO_CURRENCY[normalized] ?? 'USD';
}

export function getCountryDisplayName(countryCode: string | null | undefined): string {
  const normalized = String(countryCode ?? '').trim().toUpperCase();
  return COUNTRY_DISPLAY_NAMES[normalized] ?? (normalized || 'Internacional');
}

/**
 * Extracts a 2-letter ISO region code from an Accept-Language header or navigator locale
 * (e.g. "es-MX,es;q=0.9,en;q=0.8" -> "MX").
 */
export function extractCountryFromAcceptLanguage(
  acceptLanguage: string | null | undefined
): string | null {
  const raw = String(acceptLanguage ?? '').trim();
  if (!raw) return null;

  const tags = raw.split(',');
  for (const entry of tags) {
    const langTag = entry.split(';')[0]?.trim();
    if (!langTag) continue;
    const parts = langTag.split(/[-_]/);
    for (let i = 1; i < parts.length; i += 1) {
      const candidate = parts[i]?.toUpperCase() ?? '';
      if (/^[A-Z]{2}$/.test(candidate) && COUNTRY_TO_CURRENCY[candidate]) {
        return candidate;
      }
    }
  }
  return null;
}

/**
 * Resolves the user's country deterministically from browser timezone and locale.
 */
export function detectCountryFromBrowser(options?: {
  timeZone?: string | null;
  locale?: string | null;
}): string {
  const tz =
    options?.timeZone ??
    (typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : null);

  if (tz) {
    const exactMatch = TIMEZONE_TO_COUNTRY[tz];
    if (exactMatch) return exactMatch;
    if (tz.startsWith('America/Argentina/')) return 'AR';
    if (tz.startsWith('America/Indiana/') || tz.startsWith('America/Kentucky/')) return 'US';
    if (
      tz === 'America/New_York' ||
      tz === 'America/Chicago' ||
      tz === 'America/Denver' ||
      tz === 'America/Los_Angeles' ||
      tz === 'America/Phoenix' ||
      tz === 'Pacific/Honolulu' ||
      tz === 'America/Anchorage'
    ) {
      return 'US';
    }
  }

  const locale =
    options?.locale ??
    (typeof navigator !== 'undefined' ? navigator.language : null);
  const fromLocale = extractCountryFromAcceptLanguage(locale);
  if (fromLocale) return fromLocale;

  return 'US';
}

export function sanitizeExchangeRates(
  rawRates: Record<string, unknown> | null | undefined
): Record<SupportedCurrencyCode, number> {
  const merged: Record<SupportedCurrencyCode, number> = { ...DEFAULT_USD_RATES };
  if (!rawRates || typeof rawRates !== 'object') {
    return merged;
  }

  for (const item of SUPPORTED_CURRENCIES) {
    if (item.code === 'USD') {
      merged.USD = 1;
      continue;
    }
    const val = Number(rawRates[item.code]);
    if (Number.isFinite(val) && val > 0 && val < 100_000) {
      merged[item.code] = val;
    }
  }
  return merged;
}

export function convertUsdToLocal(
  usdAmount: number,
  currencyCode: SupportedCurrencyCode,
  rates: Readonly<Record<SupportedCurrencyCode, number>> = DEFAULT_USD_RATES
): number {
  const safeUsd = Number.isFinite(usdAmount) ? Math.max(0, usdAmount) : 0;
  if (currencyCode === 'USD') {
    return Math.round(safeUsd * 100) / 100;
  }
  const rate = Number(rates[currencyCode] ?? DEFAULT_USD_RATES[currencyCode] ?? 1);
  const converted = safeUsd * (Number.isFinite(rate) && rate > 0 ? rate : 1);
  const meta = getCurrencyMetadata(currencyCode);

  if (meta.zeroDecimal) {
    // Round large currencies cleanly (nearest 100 for >= 10,000, nearest 10 for >= 1,000, else integer)
    if (converted >= 10_000) return Math.round(converted / 100) * 100;
    if (converted >= 1_000) return Math.round(converted / 10) * 10;
    return Math.round(converted);
  }
  return Math.round(converted * 100) / 100;
}

export interface FormattedLocalPrice {
  primary: string;
  compact: string;
  usdReference: string | null;
  isConverted: boolean;
  code: SupportedCurrencyCode;
  amountLocal: number;
  amountUsd: number;
}

export function formatLocalPrice(
  usdAmount: number,
  currencyCode: SupportedCurrencyCode,
  rates: Readonly<Record<SupportedCurrencyCode, number>> = DEFAULT_USD_RATES,
  options?: { forceDecimals?: boolean; suffix?: string }
): FormattedLocalPrice {
  const safeUsd = Number.isFinite(usdAmount) ? Math.max(0, usdAmount) : 0;
  const suffix = options?.suffix ?? '';
  const usdIsWhole = Math.abs(safeUsd - Math.round(safeUsd)) < 0.005;
  const usdFormattedNum =
    options?.forceDecimals || !usdIsWhole ? safeUsd.toFixed(2) : String(Math.round(safeUsd));

  if (currencyCode === 'USD') {
    const primary = `$${usdFormattedNum} USD${suffix}`;
    return {
      primary,
      compact: `$${usdFormattedNum} USD${suffix}`,
      usdReference: null,
      isConverted: false,
      code: 'USD',
      amountLocal: Math.round(safeUsd * 100) / 100,
      amountUsd: Math.round(safeUsd * 100) / 100,
    };
  }

  const meta = getCurrencyMetadata(currencyCode);
  const amountLocal = convertUsdToLocal(safeUsd, currencyCode, rates);
  const localIsWhole = Math.abs(amountLocal - Math.round(amountLocal)) < 0.005;
  const fractionDigits = meta.zeroDecimal
    ? 0
    : options?.forceDecimals || !localIsWhole
    ? 2
    : 0;

  let formattedNumber: string;
  try {
    formattedNumber = new Intl.NumberFormat(meta.locale, {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(amountLocal);
  } catch {
    formattedNumber = fractionDigits === 0 ? String(Math.round(amountLocal)) : amountLocal.toFixed(2);
  }

  const primary = `${meta.symbol}${formattedNumber} ${meta.code}${suffix}`;
  const compact =
    meta.symbol === '$'
      ? `${meta.symbol}${formattedNumber} ${meta.code}${suffix}`
      : `${meta.symbol}${formattedNumber}${suffix}`;

  return {
    primary,
    compact,
    usdReference: `≈ $${usdFormattedNum} USD${suffix}`,
    isConverted: true,
    code: meta.code,
    amountLocal,
    amountUsd: Math.round(safeUsd * 100) / 100,
  };
}
