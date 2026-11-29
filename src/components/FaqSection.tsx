import { useState } from 'react';
import { ArrowRight, ChevronDown, HelpCircle, ShieldCheck } from 'lucide-react';
import { useScrollReveal } from '../hooks/useScrollReveal';

interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'preautorizacion-garantia',
    question: '¿Cómo funciona la pre-autorización “si no se resuelve, no pagas”?',
    answer:
      'Antes de iniciar la sesión remota solo realizamos una pre-autorización temporal en tu método de pago (Stripe con VISA/Mastercard/Amex, PayPal o Google Pay). El cobro definitivo únicamente se captura cuando confirmas que la incidencia técnica fue resuelta. Si no logramos solucionarlo, liberamos la pre-autorización al instante con $0 de cargo.',
  },
  {
    id: 'privacidad-sin-contrasenas',
    question: '¿Debo compartir contraseñas o datos bancarios por el chat?',
    answer:
      'Nunca. Por estricta política de privacidad y cumplimiento normativo (GDPR / LOPDP), ningún especialista ni el asistente de triaje te pedirá contraseñas maestras, códigos bancarios ni fotos de tu tarjeta por chat. Tú ves cada acción en pantalla en tiempo real y conservas control absoluto.',
  },
  {
    id: 'conexion-rustdesk-tiempo',
    question: '¿Cuánto tarda la conexión y necesito configurar RustDesk manualmente?',
    answer:
      'La conexión suele quedar lista en menos de 3 minutos y no requiere configuración manual ni cuentas externas. Desde tu Sala de Conexión descargas el cliente oficial portable de RustDesk (Windows, macOS o Linux), compartes el ID temporal de 9 dígitos y apruebas el acceso cifrado TLS 1.3.',
  },
  {
    id: 'cancelacion-un-clic',
    question: '¿Puedo cortar el acceso o cancelar en 1 clic?',
    answer:
      'Sí. Durante cualquier sesión remota puedes revocar el acceso en 1 clic cerrando el cliente temporal o pulsando “Finalizar acceso”, y el especialista pierde la conexión al instante. En los planes mensuales Pyme ($39 / $79 USD/mes) también puedes cancelar sin permanencia ni penalizaciones en 1 clic.',
  },
  {
    id: 'tarifas-transparencia',
    question: '¿Las tarifas son fijas y qué sistemas operativos cubren?',
    answer:
      'Sí, precios cerrados y visibles antes de contratar: Express $15 USD, Optimización $29 USD, Avanzado $39 USD y planes Pyme desde $39 USD/mes, sin cargos ocultos. Cubrimos Windows 10/11, macOS y Linux, incluyendo correo, impresoras, Wi-Fi, Microsoft 365 y rendimiento.',
  },
];

export function FaqSection() {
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
      className="scroll-mt-20 py-16 sm:py-20 bg-white border-b border-slate-200/80"
    >
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <div
          ref={headerReveal.ref}
          className={`reveal-up ${headerReveal.isVisible ? 'is-visible' : ''} text-center max-w-2xl mx-auto mb-11 space-y-2.5`}
        >
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 border border-blue-200/80 text-xs font-semibold text-[#2563EB]">
            <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Preguntas Frecuentes</span>
          </span>
          <h2
            id="faq-heading"
            className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[#0B1528]"
          >
            Todo claro antes de conectar tu equipo
          </h2>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            Pre-autorización sin riesgo, privacidad total, conexión rápida con RustDesk y cancelación en 1 clic.
          </p>
        </div>

        <div ref={listReveal.ref} className="space-y-3">
          {FAQ_ITEMS.map((item, index) => {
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
                    : 'border-slate-200/90 bg-[#F8FAFC]/80 hover:bg-white hover:border-slate-300'
                }`}
              >
                <h3 className="m-0">
                  <button
                    id={buttonId}
                    type="button"
                    onClick={() => toggleAccordion(index)}
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    className="w-full min-h-[54px] px-5 sm:px-6 py-4 flex items-center justify-between gap-4 text-left rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1 cursor-pointer"
                  >
                    <span className="text-sm sm:text-base font-semibold text-[#0B1528] leading-snug">
                      {item.question}
                    </span>
                    <span
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-transform duration-200 ease-out-expo ${
                        isOpen
                          ? 'bg-[#2563EB] text-white rotate-180'
                          : 'bg-slate-200/75 text-slate-700'
                      }`}
                    >
                      <ChevronDown className="w-4 h-4" aria-hidden="true" />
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
                    <div className="px-5 sm:px-6 pb-5 pt-2.5 text-sm text-slate-600 leading-relaxed border-t border-slate-200/70">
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
          className={`reveal-up ${ctaReveal.isVisible ? 'is-visible' : ''} stagger-2 mt-10 rounded-2xl bg-[#F8FAFC] border border-slate-200 p-5 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4`}
        >
          <div className="flex items-center gap-3 text-left">
            <span className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-[#047857] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-bold text-[#0B1528]">¿Tienes una duda específica sobre tu equipo?</p>
              <p className="text-xs text-slate-600">
                Descríbenos el síntoma en el diagnóstico guiado y te indicamos el plan exacto antes de conectar.
              </p>
            </div>
          </div>
          <a
            href="#diagnostico"
            className="cta-arrow-shift inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0B1528] hover:bg-[#132544] text-white text-xs font-semibold shadow-xs transition-colors whitespace-nowrap active:scale-[0.98]"
          >
            <span>Iniciar diagnóstico</span>
            <ArrowRight className="w-3.5 h-3.5 cta-arrow-icon" aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  );
}
