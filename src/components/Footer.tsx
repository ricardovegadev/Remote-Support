import { ShieldCheck } from 'lucide-react';
import { FEATURE_FLAGS } from '../config/features';
import { useLanguage } from '../context/LanguageContext';
import { PUBLIC_COPY } from '../i18n/publicPortalTranslations';
import type { LegalDocTab } from './LegalDocsModal';
import { ScrollReveal } from './ScrollReveal';

interface FooterProps {
  onNavigateSection: (sectionId: string) => void;
  onOpenLegalDoc: (tab: LegalDocTab) => void;
  onOpenCookieSettings: () => void;
  onOpenTechnicianApply?: () => void;
}

export function Footer({
  onNavigateSection,
  onOpenLegalDoc,
  onOpenCookieSettings,
  onOpenTechnicianApply,
}: FooterProps) {
  const { language } = useLanguage();
  const t = PUBLIC_COPY[language].footer;

  return (
    <footer className="bg-[#0B1528] text-slate-300 border-t border-slate-800/90">
      <ScrollReveal className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 md:py-12 space-y-3 md:space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 md:gap-6">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-sm font-bold text-white">
              <ShieldCheck className="w-4 h-4 text-[#10B981]" aria-hidden="true" />
              <span>Remote Support 365</span>
            </div>
            <p className="text-xs text-slate-300">{t.tagline}</p>
          </div>

          <nav
            aria-label={t.navAria}
            className="flex flex-wrap items-center gap-x-4 gap-y-1 md:gap-5 text-xs"
          >
            <a
              href="#como-funciona"
              onClick={(e) => {
                e.preventDefault();
                onNavigateSection('como-funciona');
              }}
              className="hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded px-1 py-0.5"
            >
              {t.howItWorks}
            </a>
            <a
              href="#servicios"
              onClick={(e) => {
                e.preventDefault();
                onNavigateSection('servicios');
              }}
              className="hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded px-1 py-0.5"
            >
              {t.services}
            </a>
            <a
              href="#planes-empresas"
              onClick={(e) => {
                e.preventDefault();
                onNavigateSection('planes-empresas');
              }}
              className="hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded px-1 py-0.5"
            >
              {FEATURE_FLAGS.ENABLE_SAAS_MULTITENANT
                ? t.enterprisePlans
                : t.plansRates}
            </a>
            {FEATURE_FLAGS.ENABLE_TECHNICIAN_RECRUITMENT && onOpenTechnicianApply && (
              <a
                href="/red-especialistas"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenTechnicianApply();
                }}
                data-testid="footer-tech-apply-link"
                className="inline-flex items-center min-h-[44px] text-emerald-300 hover:text-emerald-200 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded px-1"
              >
                {t.specialistNetwork}
              </a>
            )}
          </nav>
        </div>

        {/* Legal & Compliance Strip */}
        <div className="pt-4 md:pt-5 border-t border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3 md:gap-4 text-xs">
          <div
            aria-label={t.legalAria}
            className="flex flex-wrap items-center gap-x-5 gap-y-1"
          >
            <button
              type="button"
              onClick={() => onOpenLegalDoc('privacy')}
              className="min-h-[44px] inline-flex items-center text-slate-300 hover:text-white underline-offset-4 hover:underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded"
            >
              {t.privacy}
            </button>
            <button
              type="button"
              onClick={() => onOpenLegalDoc('terms')}
              className="min-h-[44px] inline-flex items-center text-slate-300 hover:text-white underline-offset-4 hover:underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded"
            >
              {t.terms}
            </button>
            <button
              type="button"
              onClick={() => onOpenLegalDoc('nda')}
              data-testid="footer-legal-nda-button"
              className="min-h-[44px] inline-flex items-center text-slate-300 hover:text-white underline-offset-4 hover:underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded"
            >
              {t.nda}
            </button>
            <button
              type="button"
              onClick={() => onOpenLegalDoc('refunds')}
              className="min-h-[44px] inline-flex items-center text-slate-300 hover:text-white underline-offset-4 hover:underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded"
            >
              {t.refunds}
            </button>
            <button
              type="button"
              onClick={() => onOpenLegalDoc('contact')}
              className="min-h-[44px] inline-flex items-center text-slate-300 hover:text-white underline-offset-4 hover:underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded"
            >
              {t.contact}
            </button>
            <button
              type="button"
              onClick={onOpenCookieSettings}
              className="min-h-[44px] inline-flex items-center text-emerald-300 hover:text-emerald-200 font-medium underline-offset-4 hover:underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded"
            >
              {t.cookiePrefs}
            </button>
          </div>

          <p className="text-slate-300 shrink-0">
            © 2026 Remote Support 365 · v1.0-2026
          </p>
        </div>
      </ScrollReveal>
    </footer>
  );
}
