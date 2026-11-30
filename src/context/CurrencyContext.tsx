import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  type ReactNode,
} from 'react';
import {
  DEFAULT_USD_RATES,
  formatLocalPrice,
  getCountryOption,
  type CountryOption,
  type FormattedLocalPrice,
  type SupportedCurrencyCode,
} from '../utils/currency';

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
const USD_COUNTRY_OPTION = getCountryOption('US');

/**
 * Fase 1 — Moneda única USD:
 * Todas las tarifas y resúmenes públicos se muestran estrictamente en USD
 * sin estimaciones en monedas locales.
 */
export function CurrencyProvider({ children }: { children: ReactNode }) {
  const noop = useCallback(() => undefined, []);

  const formatPrice = useCallback(
    (usdAmount: number, options?: { forceDecimals?: boolean; suffix?: string }) =>
      formatLocalPrice(usdAmount, 'USD', DEFAULT_USD_RATES, options),
    []
  );

  const value = useMemo<CurrencyContextValue>(
    () => ({
      countryCode: USD_COUNTRY_OPTION.code,
      countryName: 'USD',
      countryOption: USD_COUNTRY_OPTION,
      currencyCode: 'USD',
      detectedCountryCode: 'US',
      detectedCountryName: 'USD',
      detectionSource: 'default',
      isManualSelection: false,
      rates: DEFAULT_USD_RATES,
      ratesSource: 'reference',
      setManualCountry: noop,
      resetToAutoCountry: noop,
      setManualCurrency: noop,
      resetToAutoCurrency: noop,
      formatPrice,
    }),
    [noop, formatPrice]
  );

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

const FALLBACK_CONTEXT_VALUE: CurrencyContextValue = {
  countryCode: USD_COUNTRY_OPTION.code,
  countryName: 'USD',
  countryOption: USD_COUNTRY_OPTION,
  currencyCode: 'USD',
  detectedCountryCode: 'US',
  detectedCountryName: 'USD',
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

