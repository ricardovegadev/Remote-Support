import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_USD_RATES,
  detectCountryFromBrowser,
  formatLocalPrice,
  getCountryDisplayName,
  getCountryOption,
  getCurrencyForCountry,
  getDefaultCountryForCurrency,
  isSupportedCountry,
  isSupportedCurrency,
  sanitizeExchangeRates,
  type CountryOption,
  type FormattedLocalPrice,
  type SupportedCurrencyCode,
} from '../utils/currency';

const COUNTRY_PREF_STORAGE_KEY = 'rs365_country_pref_v1';
const LEGACY_CURRENCY_PREF_STORAGE_KEY = 'rs365_currency_pref_v1';

export type GeoDetectionSource = 'header' | 'ip' | 'accept-language' | 'browser' | 'default';

interface CurrencyContextValue {
  countryCode: string;
  countryName: string;
  countryOption: CountryOption;
  currencyCode: SupportedCurrencyCode;
  detectedCountryCode: string;
  detectedCountryName: string;
  detectionSource: GeoDetectionSource;
  isManualSelection: boolean;
  rates: Readonly<Record<SupportedCurrencyCode, number>>;
  ratesSource: 'live' | 'reference';
  setManualCountry: (countryCode: string) => void;
  resetToAutoCountry: () => void;
  setManualCurrency: (code: SupportedCurrencyCode) => void;
  resetToAutoCurrency: () => void;
  formatPrice: (
    usdAmount: number,
    options?: { forceDecimals?: boolean; suffix?: string }
  ) => FormattedLocalPrice;
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

function readSavedManualCountry(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const rawCountry = window.localStorage.getItem(COUNTRY_PREF_STORAGE_KEY);
    if (rawCountry && isSupportedCountry(rawCountry)) {
      return rawCountry.trim().toUpperCase();
    }
    // Migrate legacy manual currency preference if present
    const rawLegacyCurrency = window.localStorage.getItem(LEGACY_CURRENCY_PREF_STORAGE_KEY);
    if (rawLegacyCurrency && isSupportedCurrency(rawLegacyCurrency)) {
      return getDefaultCountryForCurrency(
        rawLegacyCurrency.trim().toUpperCase() as SupportedCurrencyCode
      );
    }
  } catch {
    // Ignore storage access restrictions
  }
  return null;
}

function saveManualCountry(countryCode: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (countryCode) {
      window.localStorage.setItem(COUNTRY_PREF_STORAGE_KEY, countryCode);
      window.localStorage.removeItem(LEGACY_CURRENCY_PREF_STORAGE_KEY);
    } else {
      window.localStorage.removeItem(COUNTRY_PREF_STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_CURRENCY_PREF_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access restrictions
  }
}

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const initialBrowserCountry = useMemo(() => detectCountryFromBrowser(), []);
  const [detectedCountryCode, setDetectedCountryCode] = useState<string>(initialBrowserCountry);
  const [detectionSource, setDetectionSource] = useState<GeoDetectionSource>(
    initialBrowserCountry !== 'US' ? 'browser' : 'default'
  );
  const [manualCountryCode, setManualCountryCodeState] = useState<string | null>(() =>
    readSavedManualCountry()
  );
  const [rates, setRates] = useState<Record<SupportedCurrencyCode, number>>(() => ({
    ...DEFAULT_USD_RATES,
  }));
  const [ratesSource, setRatesSource] = useState<'live' | 'reference'>('reference');

  useEffect(() => {
    let active = true;

    async function hydrateGeoCurrency() {
      try {
        const res = await fetch('/api/public/geo-currency', {
          headers: { Accept: 'application/json' },
        });
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          success?: boolean;
          countryCode?: string;
          source?: 'header' | 'ip' | 'accept-language' | 'default';
          rates?: Record<string, unknown>;
          ratesSource?: 'live' | 'reference';
        };
        if (!active || !data.success) return;

        if (data.rates) {
          setRates(sanitizeExchangeRates(data.rates));
        }
        if (data.ratesSource === 'live' || data.ratesSource === 'reference') {
          setRatesSource(data.ratesSource);
        }

        // Prefer authoritative IP/CDN geo detection when available; otherwise keep browser
        // IANA timezone detection unless browser fell back to US and Accept-Language gave a region.
        if (data.countryCode && /^[A-Z]{2}$/.test(data.countryCode)) {
          const normalizedCode = data.countryCode === 'UK' ? 'GB' : data.countryCode;
          if (data.source === 'header' || data.source === 'ip') {
            setDetectedCountryCode(normalizedCode);
            setDetectionSource(data.source);
          } else if (data.source === 'accept-language' && initialBrowserCountry === 'US') {
            setDetectedCountryCode(normalizedCode);
            setDetectionSource('accept-language');
          }
        }
      } catch {
        // Silent fallback: browser timezone + built-in reference rates already active
      }
    }

    void hydrateGeoCurrency();
    return () => {
      active = false;
    };
  }, [initialBrowserCountry]);

  const setManualCountry = useCallback((code: string) => {
    const normalized = code.trim().toUpperCase();
    const resolved = isSupportedCountry(normalized) ? normalized : getCountryOption(normalized).code;
    setManualCountryCodeState(resolved);
    saveManualCountry(resolved);
  }, []);

  const resetToAutoCountry = useCallback(() => {
    setManualCountryCodeState(null);
    saveManualCountry(null);
  }, []);

  const setManualCurrency = useCallback((code: SupportedCurrencyCode) => {
    const mappedCountry = getDefaultCountryForCurrency(code);
    setManualCountryCodeState(mappedCountry);
    saveManualCountry(mappedCountry);
  }, []);

  const activeCountryCode = manualCountryCode ?? detectedCountryCode;
  const countryOption = useMemo(
    () => getCountryOption(activeCountryCode),
    [activeCountryCode]
  );
  const currencyCode: SupportedCurrencyCode = getCurrencyForCountry(activeCountryCode);

  const formatPrice = useCallback(
    (usdAmount: number, options?: { forceDecimals?: boolean; suffix?: string }) =>
      formatLocalPrice(usdAmount, currencyCode, rates, options),
    [currencyCode, rates]
  );

  const value = useMemo<CurrencyContextValue>(
    () => ({
      countryCode: countryOption.code,
      countryName: getCountryDisplayName(activeCountryCode),
      countryOption,
      currencyCode,
      detectedCountryCode: getCountryOption(detectedCountryCode).code,
      detectedCountryName: getCountryDisplayName(detectedCountryCode),
      detectionSource,
      isManualSelection: manualCountryCode !== null,
      rates,
      ratesSource,
      setManualCountry,
      resetToAutoCountry,
      setManualCurrency,
      resetToAutoCurrency: resetToAutoCountry,
      formatPrice,
    }),
    [
      activeCountryCode,
      countryOption,
      currencyCode,
      detectedCountryCode,
      detectionSource,
      manualCountryCode,
      rates,
      ratesSource,
      setManualCountry,
      resetToAutoCountry,
      setManualCurrency,
      formatPrice,
    ]
  );

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

const FALLBACK_COUNTRY_OPTION = getCountryOption('US');

const FALLBACK_CONTEXT_VALUE: CurrencyContextValue = {
  countryCode: FALLBACK_COUNTRY_OPTION.code,
  countryName: FALLBACK_COUNTRY_OPTION.name,
  countryOption: FALLBACK_COUNTRY_OPTION,
  currencyCode: 'USD',
  detectedCountryCode: 'US',
  detectedCountryName: 'Estados Unidos',
  detectionSource: 'default',
  isManualSelection: false,
  rates: DEFAULT_USD_RATES,
  ratesSource: 'reference',
  setManualCountry: () => undefined,
  resetToAutoCountry: () => undefined,
  setManualCurrency: () => undefined,
  resetToAutoCurrency: () => undefined,
  formatPrice: (usdAmount, options) => formatLocalPrice(usdAmount, 'USD', DEFAULT_USD_RATES, options),
};

export function useCurrency(): CurrencyContextValue {
  return useContext(CurrencyContext) ?? FALLBACK_CONTEXT_VALUE;
}
