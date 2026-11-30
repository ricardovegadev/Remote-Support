import { useState } from 'react';
import { ArrowRight, ChevronDown, HelpCircle, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { PUBLIC_COPY } from '../i18n/publicPortalTranslations';
import { useScrollReveal } from '../hooks/useScrollReveal';

export function FaqSection() {
  const { language } = useLanguage();
  const t = PUBLIC_COPY[language].faq;
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const headerReveal = useScrollReveal<HTMLDivElement>();
  const listReveal = useScrollReveal<HTMLDivElement>();
  const ctaReveal = useScrollReveal<HTMLDivElement>();

  const toggleAccordion = (index: number) => {
    setOpenIndex((prev) => (prev === index ? null : index));
  };

  return (
    <section
      id="faq"
      aria-labelledby="faq-heading"
      className="scroll-mt-20 py-5 sm:py-16 md:py-20 bg-white border-b border-slate-200/80"
    >
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <div
          ref={headerReveal.ref}
          className={`reveal-up ${headerReveal.isVisible ? 'is-visible' : ''} text-center max-w-2xl mx-auto mb-3.5 md:mb-11 space-y-1.5 md:space-y-2.5`}
        >
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 border border-blue-200/80 text-xs font-semibold text-[#2563EB]">
            <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t.badge}</span>
          </span>
          <h2
            id="faq-heading"
            className="text-xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[#0B1528]"
          >
            {t.title}
          </h2>
          <p className="text-xs sm:text-base text-slate-600 leading-snug md:leading-relaxed text-justify sm:text-left hyphens-auto break-words">
            {t.subtitle}
          </p>
        </div>

        <div ref={listReveal.ref} className="space-y-2 md:space-y-3">
          {t.items.map((item, index) => {
            const isOpen = openIndex === index;
            const buttonId = `faq-trigger-${item.id}`;
            const panelId = `faq-panel-${item.id}`;
            const staggerClass = `stagger-${Math.min(index + 1, 4)}`;

            return (
              <div
                key={item.id}
                className={`reveal-up ${listReveal.isVisible ? 'is-visible' : ''} ${staggerClass} rounded-2xl border transition-colors duration-200 ${
                  isOpen
                    ? 'border-[#2563EB] bg-blue-50/25 shadow-sm shadow-blue-900/5'
                    : 'border-slate-300/85 md:border-slate-200/90 bg-[#F8FAFC]/80 hover:bg-white hover:border-slate-300'
                }`}
              >
                <h3 className="m-0">
                  <button
                    id={buttonId}
                    type="button"
                    onClick={() => toggleAccordion(index)}
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    className="w-full min-h-[44px] md:min-h-[54px] px-3.5 sm:px-6 py-2.5 md:py-4 flex items-center justify-between gap-2.5 md:gap-4 text-left rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1 cursor-pointer"
                  >
                    <span className="text-[13px] sm:text-base font-semibold text-[#0B1528] leading-snug">
                      {item.question}
                    </span>
                    <span
                      className={`w-7 h-7 md:w-8 md:h-8 rounded-full md:rounded-xl flex items-center justify-center shrink-0 transition-transform duration-200 ease-out-expo ${
                        isOpen
                          ? 'bg-[#2563EB] text-white rotate-180'
                          : 'bg-slate-200/75 text-slate-700'
                      }`}
                    >
                      <ChevronDown className="w-3.5 h-3.5 md:w-4 md:h-4" aria-hidden="true" />
                    </span>
                  </button>
                </h3>

                <div
                  id={panelId}
                  role="region"
                  aria-labelledby={buttonId}
                  data-open={isOpen ? 'true' : 'false'}
                  className="accordion-panel"
                >
                  <div className="accordion-panel-inner">
                    <div className="px-3.5 sm:px-6 pb-3 md:pb-5 pt-2 md:pt-2.5 text-xs md:text-sm text-slate-600 leading-snug md:leading-relaxed border-t border-slate-200/70 text-justify sm:text-left hyphens-auto break-words">
                      {item.answer}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div
          ref={ctaReveal.ref}
          className={`reveal-up ${ctaReveal.isVisible ? 'is-visible' : ''} stagger-2 mt-4 md:mt-10 rounded-2xl bg-[#F8FAFC] border border-slate-300/85 md:border-slate-200 p-3.5 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 md:gap-4`}
        >
          <div className="flex items-center gap-2.5 md:gap-3 text-left">
            <span className="w-9 h-9 md:w-10 md:h-10 rounded-full md:rounded-xl bg-emerald-50 border border-emerald-200 text-[#047857] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 md:w-5 md:h-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-bold text-[#0B1528]">{t.ctaTitle}</p>
              <p className="text-xs text-slate-600 text-justify sm:text-left hyphens-auto break-words">{t.ctaDesc}</p>
            </div>
          </div>
          <a
            href="#diagnostico"
            className="cta-arrow-shift w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0B1528] hover:bg-[#132544] text-white text-xs font-semibold shadow-xs transition-colors whitespace-nowrap active:scale-[0.98]"
          >
            <span>{t.ctaButton}</span>
            <ArrowRight className="w-3.5 h-3.5 cta-arrow-icon" aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  );
}
