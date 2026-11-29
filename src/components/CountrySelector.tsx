import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown, MapPin, RotateCcw, Search } from 'lucide-react';
import { useCurrency } from '../context/CurrencyContext';
import { filterCountries, type CountryOption } from '../utils/currency';

/**
 * Crisp inline vector flags (20×14) so country flags render consistently across
 * Windows, macOS, Linux, iOS, and Android without broken regional-indicator letters.
 */
export function CountryFlag({
  countryCode,
  className = 'w-5 h-3.5',
}: {
  countryCode: string;
  className?: string;
}) {
  const code = countryCode.toUpperCase();

  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center rounded-[3px] overflow-hidden ring-1 ring-slate-900/15 shadow-[0_1px_2px_rgba(11,21,40,0.08)] shrink-0 ${className}`}
    >
      <svg viewBox="0 0 20 14" className="w-full h-full block" fill="none">
        {code === 'EC' && (
          <>
            <rect width="20" height="7" fill="#FCD116" />
            <rect y="7" width="20" height="3.5" fill="#003893" />
            <rect y="10.5" width="20" height="3.5" fill="#CE1126" />
            <circle cx="10" cy="7" r="1.5" fill="#92400E" />
          </>
        )}
        {code === 'CO' && (
          <>
            <rect width="20" height="7" fill="#FCD116" />
            <rect y="7" width="20" height="3.5" fill="#003893" />
            <rect y="10.5" width="20" height="3.5" fill="#CE1126" />
          </>
        )}
        {code === 'US' && (
          <>
            <rect width="20" height="14" fill="#FFFFFF" />
            <rect y="0" width="20" height="2" fill="#B22234" />
            <rect y="4" width="20" height="2" fill="#B22234" />
            <rect y="8" width="20" height="2" fill="#B22234" />
            <rect y="12" width="20" height="2" fill="#B22234" />
            <rect width="9" height="8" fill="#3C3B6E" />
            <circle cx="2.5" cy="2.3" r="0.65" fill="#FFFFFF" />
            <circle cx="5.2" cy="2.3" r="0.65" fill="#FFFFFF" />
            <circle cx="7.4" cy="2.3" r="0.65" fill="#FFFFFF" />
            <circle cx="3.8" cy="4.4" r="0.65" fill="#FFFFFF" />
            <circle cx="6.4" cy="4.4" r="0.65" fill="#FFFFFF" />
            <circle cx="2.5" cy="6.3" r="0.65" fill="#FFFFFF" />
            <circle cx="5.2" cy="6.3" r="0.65" fill="#FFFFFF" />
            <circle cx="7.4" cy="6.3" r="0.65" fill="#FFFFFF" />
          </>
        )}
        {code === 'MX' && (
          <>
            <rect width="6.7" height="14" fill="#006847" />
            <rect x="6.7" width="6.6" height="14" fill="#FFFFFF" />
            <rect x="13.3" width="6.7" height="14" fill="#CE1126" />
            <circle cx="10" cy="7" r="1.4" fill="#8B5A2B" />
          </>
        )}
        {code === 'ES' && (
          <>
            <rect width="20" height="3.5" fill="#AA151B" />
            <rect y="3.5" width="20" height="7" fill="#F1BF00" />
            <rect y="10.5" width="20" height="3.5" fill="#AA151B" />
            <rect x="4.5" y="5.5" width="2.2" height="3" rx="0.4" fill="#AA151B" />
          </>
        )}
        {code === 'PE' && (
          <>
            <rect width="6.7" height="14" fill="#D91023" />
            <rect x="6.7" width="6.6" height="14" fill="#FFFFFF" />
            <rect x="13.3" width="6.7" height="14" fill="#D91023" />
          </>
        )}
        {code === 'CL' && (
          <>
            <rect width="20" height="7" fill="#FFFFFF" />
            <rect y="7" width="20" height="7" fill="#D52B1E" />
            <rect width="7" height="7" fill="#0039A6" />
            <circle cx="3.5" cy="3.5" r="1.3" fill="#FFFFFF" />
          </>
        )}
        {code === 'AR' && (
          <>
            <rect width="20" height="4.7" fill="#74ACDF" />
            <rect y="4.7" width="20" height="4.6" fill="#FFFFFF" />
            <rect y="9.3" width="20" height="4.7" fill="#74ACDF" />
            <circle cx="10" cy="7" r="1.4" fill="#F6B40E" />
          </>
        )}
        {code === 'BR' && (
          <>
            <rect width="20" height="14" fill="#009C3B" />
            <polygon points="10,2 18,7 10,12 2,7" fill="#FFDF00" />
            <circle cx="10" cy="7" r="2.6" fill="#002776" />
            <path d="M7.6 6.6 Q10 5.8 12.4 7.3" stroke="#FFFFFF" strokeWidth="0.7" />
          </>
        )}
        {code === 'CR' && (
          <>
            <rect width="20" height="2.4" fill="#002B7F" />
            <rect y="2.4" width="20" height="2.2" fill="#FFFFFF" />
            <rect y="4.6" width="20" height="4.8" fill="#CE1126" />
            <rect y="9.4" width="20" height="2.2" fill="#FFFFFF" />
            <rect y="11.6" width="20" height="2.4" fill="#002B7F" />
          </>
        )}
        {code === 'PA' && (
          <>
            <rect width="10" height="7" fill="#FFFFFF" />
            <rect x="10" width="10" height="7" fill="#DA121A" />
            <rect y="7" width="10" height="7" fill="#072357" />
            <rect x="10" y="7" width="10" height="7" fill="#FFFFFF" />
            <circle cx="5" cy="3.5" r="1.2" fill="#072357" />
            <circle cx="15" cy="10.5" r="1.2" fill="#DA121A" />
          </>
        )}
        {code === 'DO' && (
          <>
            <rect width="20" height="14" fill="#FFFFFF" />
            <rect width="8.5" height="5.5" fill="#002D62" />
            <rect x="11.5" width="8.5" height="5.5" fill="#CE1126" />
            <rect y="8.5" width="8.5" height="5.5" fill="#CE1126" />
            <rect x="11.5" y="8.5" width="8.5" height="5.5" fill="#002D62" />
            <circle cx="10" cy="7" r="1.1" fill="#10B981" />
          </>
        )}
        {code === 'GT' && (
          <>
            <rect width="6.7" height="14" fill="#4997D0" />
            <rect x="6.7" width="6.6" height="14" fill="#FFFFFF" />
            <rect x="13.3" width="6.7" height="14" fill="#4997D0" />
            <circle cx="10" cy="7" r="1.2" fill="#15803D" />
          </>
        )}
        {code === 'UY' && (
          <>
            <rect width="20" height="14" fill="#FFFFFF" />
            <rect y="2.5" width="20" height="1.8" fill="#0038A8" />
            <rect y="6" width="20" height="1.8" fill="#0038A8" />
            <rect y="9.5" width="20" height="1.8" fill="#0038A8" />
            <rect y="12.5" width="20" height="1.5" fill="#0038A8" />
            <rect width="8" height="7.5" fill="#FFFFFF" />
            <circle cx="4" cy="3.75" r="1.7" fill="#FCD116" />
          </>
        )}
        {code === 'BO' && (
          <>
            <rect width="20" height="4.7" fill="#D52B1E" />
            <rect y="4.7" width="20" height="4.6" fill="#F9E300" />
            <rect y="9.3" width="20" height="4.7" fill="#007934" />
          </>
        )}
        {code === 'PY' && (
          <>
            <rect width="20" height="4.7" fill="#D52B1E" />
            <rect y="4.7" width="20" height="4.6" fill="#FFFFFF" />
            <rect y="9.3" width="20" height="4.7" fill="#0038A8" />
            <circle cx="10" cy="7" r="1.2" fill="#F59E0B" />
          </>
        )}
        {code === 'SV' && (
          <>
            <rect width="20" height="4.7" fill="#0F47AF" />
            <rect y="4.7" width="20" height="4.6" fill="#FFFFFF" />
            <rect y="9.3" width="20" height="4.7" fill="#0F47AF" />
            <circle cx="10" cy="7" r="1.1" fill="#CA8A04" />
          </>
        )}
        {code === 'PR' && (
          <>
            <rect width="20" height="14" fill="#FFFFFF" />
            <rect y="0" width="20" height="2.8" fill="#ED0000" />
            <rect y="5.6" width="20" height="2.8" fill="#ED0000" />
            <rect y="11.2" width="20" height="2.8" fill="#ED0000" />
            <polygon points="0,0 9.5,7 0,14" fill="#0050F0" />
            <circle cx="3.3" cy="7" r="1.2" fill="#FFFFFF" />
          </>
        )}
        {code === 'CA' && (
          <>
            <rect width="5.2" height="14" fill="#FF0000" />
            <rect x="5.2" width="9.6" height="14" fill="#FFFFFF" />
            <rect x="14.8" width="5.2" height="14" fill="#FF0000" />
            <polygon points="10,4 11.4,6.7 13,6.4 11.6,8.2 12.2,9.8 10,8.9 7.8,9.8 8.4,8.2 7,6.4 8.6,6.7" fill="#FF0000" />
          </>
        )}
        {code === 'GB' && (
          <>
            <rect width="20" height="14" fill="#012169" />
            <path d="M0 0 L20 14 M20 0 L0 14" stroke="#FFFFFF" strokeWidth="2.6" />
            <path d="M0 0 L20 14 M20 0 L0 14" stroke="#C8102E" strokeWidth="1.2" />
            <path d="M10 0 V14 M0 7 H20" stroke="#FFFFFF" strokeWidth="4" />
            <path d="M10 0 V14 M0 7 H20" stroke="#C8102E" strokeWidth="2.2" />
          </>
        )}
        {code === 'DE' && (
          <>
            <rect width="20" height="4.7" fill="#111827" />
            <rect y="4.7" width="20" height="4.6" fill="#DD0000" />
            <rect y="9.3" width="20" height="4.7" fill="#FFCE00" />
          </>
        )}
        {code === 'FR' && (
          <>
            <rect width="6.7" height="14" fill="#002395" />
            <rect x="6.7" width="6.6" height="14" fill="#FFFFFF" />
            <rect x="13.3" width="6.7" height="14" fill="#ED2939" />
          </>
        )}
        {code === 'IT' && (
          <>
            <rect width="6.7" height="14" fill="#009246" />
            <rect x="6.7" width="6.6" height="14" fill="#FFFFFF" />
            <rect x="13.3" width="6.7" height="14" fill="#CE2B37" />
          </>
        )}
        {code === 'PT' && (
          <>
            <rect width="8" height="14" fill="#006600" />
            <rect x="8" width="12" height="14" fill="#FF0000" />
            <circle cx="8" cy="7" r="2.2" fill="#FFCC00" />
          </>
        )}
        {![
          'EC', 'CO', 'US', 'MX', 'ES', 'PE', 'CL', 'AR', 'BR', 'CR', 'PA', 'DO',
          'GT', 'UY', 'BO', 'PY', 'SV', 'PR', 'CA', 'GB', 'DE', 'FR', 'IT', 'PT',
        ].includes(code) && (
          <>
            <rect width="20" height="14" fill="#0B1528" />
            <circle cx="10" cy="7" r="4" stroke="#60A5FA" strokeWidth="1.2" />
          </>
        )}
      </svg>
    </span>
  );
}

interface CountrySelectorProps {
  variant?: 'header' | 'pricing' | 'mobile';
  align?: 'left' | 'right';
  testId?: string;
}

export function CountrySelector({
  variant = 'header',
  align = 'right',
  testId,
}: CountrySelectorProps) {
  const {
    countryCode,
    countryName,
    countryOption,
    currencyCode,
    detectedCountryCode,
    detectedCountryName,
    detectionSource,
    isManualSelection,
    ratesSource,
    setManualCountry,
    resetToAutoCountry,
  } = useCurrency();

  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();

  const filteredCountries = useMemo(
    () => filterCountries(searchQuery),
    [searchQuery]
  );

  // Close on click outside & Escape
  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setSearchQuery('');
      }
    };

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        setSearchQuery('');
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  // Focus search input when popover opens
  useEffect(() => {
    if (open) {
      const idx = filteredCountries.findIndex((c) => c.code === countryCode);
      setHighlightedIndex(idx >= 0 ? idx : 0);
      const timer = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 30);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [open, countryCode]);

  const handleSelectCountry = (country: CountryOption) => {
    setManualCountry(country.code);
    setOpen(false);
    setSearchQuery('');
    triggerRef.current?.focus();
  };

  const handleResetAuto = () => {
    resetToAutoCountry();
    setOpen(false);
    setSearchQuery('');
    triggerRef.current?.focus();
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlightedIndex((prev) =>
        filteredCountries.length > 0 ? (prev + 1) % filteredCountries.length : 0
      );
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlightedIndex((prev) =>
        filteredCountries.length > 0
          ? (prev - 1 + filteredCountries.length) % filteredCountries.length
          : 0
      );
    } else if (event.key === 'Enter' && filteredCountries[highlightedIndex]) {
      event.preventDefault();
      handleSelectCountry(filteredCountries[highlightedIndex]);
    }
  };

  const detectionBadgeText =
    detectionSource === 'ip' || detectionSource === 'header'
      ? 'Automático por IP'
      : 'Automático por región';

  const resolvedTestId =
    testId ??
    (variant === 'header'
      ? 'header-country-selector'
      : variant === 'pricing'
      ? 'pricing-country-selector'
      : 'mobile-country-selector');

  const popoverPanel = (
    <div
      role="dialog"
      aria-label="Seleccionar país y moneda local"
      data-testid={`${resolvedTestId}-panel`}
      className={
        variant === 'mobile'
          ? 'mt-2 w-full rounded-xl bg-white border border-slate-200/90 shadow-md overflow-hidden animate-fade-up'
          : `absolute top-full mt-2 z-50 w-[310px] sm:w-[328px] max-w-[calc(100vw-2rem)] rounded-2xl bg-white border border-slate-200/90 shadow-[0_18px_42px_rgba(11,21,40,0.16)] overflow-hidden animate-fade-up ${
              variant === 'pricing'
                ? 'left-0 md:left-auto md:right-0'
                : align === 'right'
                ? 'right-0'
                : 'left-0'
            }`
      }
    >
      {/* Top Header Strip */}
      <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-slate-200/80 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <MapPin className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
          <span className="text-xs font-bold tracking-tight text-[#0B1528] truncate">
            País y moneda local
          </span>
        </div>
        {isManualSelection ? (
          <button
            type="button"
            onClick={handleResetAuto}
            data-testid={`${resolvedTestId}-reset-auto`}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] hover:text-[#1D4ED8] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:underline"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Usar {detectedCountryCode}</span>
          </button>
        ) : (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" aria-hidden="true" />
            {detectionBadgeText}
          </span>
        )}
      </div>

      {/* Search Input */}
      <div className="p-2.5 border-b border-slate-100">
        <div className="relative">
          <Search
            className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setHighlightedIndex(0);
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder="Buscar país o divisa (ej. Colombia, MXN)..."
            aria-label="Buscar país o divisa"
            data-testid={`${resolvedTestId}-search`}
            className="w-full pl-8 pr-3 py-2 text-xs text-[#0B1528] placeholder:text-slate-400 bg-slate-50 border border-slate-200/90 rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition-all"
          />
        </div>
      </div>

      {/* Scrollable Country Listbox */}
      <ul
        id={listboxId}
        role="listbox"
        aria-label="Países disponibles"
        className={`${
          variant === 'mobile' ? 'max-h-48' : 'max-h-64'
        } overflow-y-auto py-1.5 px-1.5 space-y-0.5`}
      >
        {filteredCountries.length === 0 ? (
          <li className="px-3 py-5 text-center text-xs text-slate-500">
            No encontramos «{searchQuery}». Prueba con otro país o código de moneda.
          </li>
        ) : (
          filteredCountries.map((country, idx) => {
            const isSelected = country.code === countryCode;
            const isDetected = country.code === detectedCountryCode;
            const isHighlighted = idx === highlightedIndex;

            return (
              <li key={country.code} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-testid={`country-option-${country.code}`}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onClick={() => handleSelectCountry(country)}
                  className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors ${
                    isSelected
                      ? 'bg-blue-50/90 text-[#0B1528] ring-1 ring-blue-200/90'
                      : isHighlighted
                      ? 'bg-slate-100/80 text-[#0B1528]'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <CountryFlag countryCode={country.code} className="w-5 h-3.5" />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-[#0B1528] truncate">
                          {country.name}
                        </span>
                        {isDetected && (
                          <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-1.5 py-0.2 rounded-md shrink-0">
                            Tu zona
                          </span>
                        )}
                      </span>
                    </span>
                  </span>

                  <span className="flex items-center gap-2 shrink-0">
                    <span className="tabular-nums text-[11px] font-semibold text-slate-500 bg-slate-100/90 px-1.5 py-0.5 rounded-md">
                      {country.currencyCode}
                    </span>
                    <span className="w-4 flex items-center justify-center">
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-[#2563EB]" strokeWidth={2.5} aria-hidden="true" />
                      )}
                    </span>
                  </span>
                </button>
              </li>
            );
          })
        )}
      </ul>

      {/* Footer Transparency Strip */}
      <div className="px-3.5 py-2 bg-[#F8FAFC] border-t border-slate-200/80 flex items-center justify-between gap-2 text-[10px] text-slate-500">
        <span>
          {ratesSource === 'live' ? 'Conversión en tiempo real' : 'Conversión referencial'} · Base $15 USD
        </span>
        <span className="font-semibold text-slate-600 whitespace-nowrap">
          Cobro oficial USD
        </span>
      </div>
    </div>
  );

  if (variant === 'mobile') {
    return (
      <div ref={containerRef} className="w-full">
        <button
          ref={triggerRef}
          type="button"
          data-testid={resolvedTestId}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          onClick={() => setOpen((prev) => !prev)}
          className="w-full min-h-[44px] flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#F8FAFC] hover:bg-slate-100/90 border border-slate-200/90 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <CountryFlag countryCode={countryCode} className="w-5 h-3.5" />
            <span className="min-w-0">
              <span className="block text-xs font-semibold text-[#0B1528] truncate">
                {countryName}
              </span>
              <span className="block text-[11px] text-slate-500">
                Precios en {currencyCode} {!isManualSelection ? '· Detectado' : ''}
              </span>
            </span>
          </span>
          <ChevronDown
            className={`w-4 h-4 text-slate-500 shrink-0 transition-transform duration-200 ${
              open ? 'rotate-180 text-[#2563EB]' : ''
            }`}
            aria-hidden="true"
          />
        </button>
        {open && popoverPanel}
      </div>
    );
  }

  if (variant === 'pricing') {
    return (
      <div
        ref={containerRef}
        data-testid="pricing-currency-bar"
        className="relative inline-flex items-center self-start md:self-auto"
      >
        <button
          ref={triggerRef}
          type="button"
          data-testid={resolvedTestId}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          aria-label={`País seleccionado: ${countryName} (${currencyCode}). Cambiar país`}
          onClick={() => setOpen((prev) => !prev)}
          className={`inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl border bg-white text-xs font-semibold text-[#0B1528] shadow-2xs transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
            open
              ? 'border-[#2563EB] ring-2 ring-[#2563EB]/15'
              : 'border-slate-200/90 hover:border-slate-300 hover:bg-slate-50/70'
          }`}
        >
          <CountryFlag countryCode={countryOption.code} className="w-5 h-3.5" />
          <span className="flex items-center gap-1.5">
            <span className="text-slate-500 font-medium hidden sm:inline">País:</span>
            <span className="text-[#0B1528] font-semibold">{countryName}</span>
            <span className="tabular-nums text-[11px] font-bold text-[#2563EB] bg-blue-50 border border-blue-200/70 px-1.5 py-0.5 rounded-md">
              {currencyCode}
            </span>
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-500 shrink-0 transition-transform duration-200 ${
              open ? 'rotate-180 text-[#2563EB]' : ''
            }`}
            aria-hidden="true"
          />
        </button>
        {open && popoverPanel}
      </div>
    );
  }

  // Default: Header compact desktop trigger
  return (
    <div ref={containerRef} className="relative hidden sm:inline-flex shrink-0">
      <button
        ref={triggerRef}
        type="button"
        data-testid={resolvedTestId}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={`País: ${countryName} (${currencyCode}). Cambiar país y moneda`}
        title={`País: ${countryName} (${currencyCode})${
          !isManualSelection ? ` · Detectado: ${detectedCountryName}` : ''
        }`}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-semibold transition-all duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
          open
            ? 'bg-blue-50/70 border-[#2563EB] text-[#0B1528] ring-2 ring-[#2563EB]/15'
            : 'bg-slate-50/90 hover:bg-white border-slate-200/90 hover:border-slate-300 text-[#0B1528]'
        }`}
      >
        <CountryFlag countryCode={countryOption.code} className="w-4 h-3" />
        <span className="tracking-tight">{countryOption.code}</span>
        <span className="hidden xl:inline text-slate-400 font-normal">·</span>
        <span className="hidden xl:inline tabular-nums text-[11px] font-semibold text-slate-600">
          {currencyCode}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-200 ${
            open ? 'rotate-180 text-[#2563EB]' : ''
          }`}
          aria-hidden="true"
        />
      </button>
      {open && popoverPanel}
    </div>
  );
}
