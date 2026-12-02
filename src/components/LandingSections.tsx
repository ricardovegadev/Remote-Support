import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  AppWindow,
  ArrowRight,
  Bot,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  HardDriveDownload,
  KeyRound,
  Layers,
  Lock,
  Mail,
  Monitor,
  MonitorCheck,
  Printer,
  RefreshCw,
  Share2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Ticket,
  Users,
  Wifi,
  Wrench,
  Zap,
} from 'lucide-react';
import { getConfiguredTierPriceUsd } from '../config/businessConfig';
import { FEATURE_FLAGS } from '../config/features';
import { PRICING_CONFIG } from '../config/pricing';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { useBusinessConfig } from '../hooks/useBusinessConfig';
import {
  getLocalizedCategoryOption,
  getLocalizedCommissionTier,
  getLocalizedPymePlan,
  getLocalizedSaasPlan,
  getLocalizedServiceTier,
  PUBLIC_COPY,
} from '../i18n/publicPortalTranslations';
import { useScrollReveal } from '../hooks/useScrollReveal';
import type { IssueCategory, ServiceTier } from '../types/support';
import {
  CATEGORY_OPTIONS,
  isValidEmail,
} from '../utils/ticketLogic';
import {
  CardNetworkBadges,
  GooglePayLogo,
  PayPalLogo,
  StripeLogo,
} from './PaymentBrandLogos';
import { ScrollReveal } from './ScrollReveal';

interface LandingSectionsProps {
  onSelectCategoryForWizard: (
    category: IssueCategory,
    serviceTier?: ServiceTier,
    billingMode?: 'one_time' | 'pyme_monthly'
  ) => void;
  onSubmitEnterpriseLead: (lead: {
    companyName: string;
    contactEmail: string;
    teamSize: string;
    planInterest?: string;
  }) => void;
  onStartDiagnostic?: () => void;
  onOpenTechnicianApply?: () => void;
}

const SERVICE_ICON_MAP: Record<IssueCategory, typeof Cpu> = {
  'Windows lento o bajo rendimiento': Cpu,
  'Aplicaciones que no arrancan': AppWindow,
  'Pantallazos azules (BSOD)': AlertTriangle,
  'Problemas de Wi-Fi o red': Wifi,
  'Errores de Microsoft 365 y Outlook': Mail,
  'Configuración de impresoras': Printer,
  'Eliminación de malware y virus': ShieldAlert,
  'Recuperación de archivos': HardDriveDownload,
  'Actualizaciones de Windows': RefreshCw,
  'VPN y acceso remoto': KeyRound,
  Impresoras: Printer,
  'Correo/Office': Mail,
  'Sistema Operativo/Lentitud': Cpu,
  'Redes/Wi-Fi': Wifi,
  Otro: Wrench,
};

interface ServiceCardTheme {
  desktopIconTone: string;
  topBar: string;
  mobileSurface: string;
  mobileDivider: string;
  mobileCircleIcon: string;
  mobileCtaText: string;
}

const SERVICE_CARD_THEME_MAP: Record<IssueCategory, ServiceCardTheme> = {
  'Windows lento o bajo rendimiento': {
    desktopIconTone: 'bg-blue-50 text-[#2563EB] border border-blue-200/80',
    topBar: 'bg-blue-600',
    mobileSurface: 'bg-gradient-to-br from-blue-50/85 via-white to-white border-blue-200/90',
    mobileDivider: 'border-blue-100',
    mobileCircleIcon: 'bg-blue-600 text-white ring-4 ring-blue-100',
    mobileCtaText: 'text-blue-700',
  },
  'Aplicaciones que no arrancan': {
    desktopIconTone: 'bg-indigo-50 text-indigo-700 border border-indigo-200/80',
    topBar: 'bg-indigo-600',
    mobileSurface: 'bg-gradient-to-br from-indigo-50/85 via-white to-white border-indigo-200/90',
    mobileDivider: 'border-indigo-100',
    mobileCircleIcon: 'bg-indigo-600 text-white ring-4 ring-indigo-100',
    mobileCtaText: 'text-indigo-700',
  },
  'Pantallazos azules (BSOD)': {
    desktopIconTone: 'bg-rose-50 text-rose-700 border border-rose-200/80',
    topBar: 'bg-rose-600',
    mobileSurface: 'bg-gradient-to-br from-rose-50/85 via-white to-white border-rose-200/90',
    mobileDivider: 'border-rose-100',
    mobileCircleIcon: 'bg-rose-600 text-white ring-4 ring-rose-100',
    mobileCtaText: 'text-rose-700',
  },
  'Problemas de Wi-Fi o red': {
    desktopIconTone: 'bg-cyan-50 text-cyan-700 border border-cyan-200/80',
    topBar: 'bg-cyan-600',
    mobileSurface: 'bg-gradient-to-br from-cyan-50/85 via-white to-white border-cyan-200/90',
    mobileDivider: 'border-cyan-100',
    mobileCircleIcon: 'bg-cyan-700 text-white ring-4 ring-cyan-100',
    mobileCtaText: 'text-cyan-800',
  },
  'Errores de Microsoft 365 y Outlook': {
    desktopIconTone: 'bg-violet-50 text-violet-700 border border-violet-200/80',
    topBar: 'bg-violet-600',
    mobileSurface: 'bg-gradient-to-br from-violet-50/85 via-white to-white border-violet-200/90',
    mobileDivider: 'border-violet-100',
    mobileCircleIcon: 'bg-violet-600 text-white ring-4 ring-violet-100',
    mobileCtaText: 'text-violet-700',
  },
  'Configuración de impresoras': {
    desktopIconTone: 'bg-teal-50 text-teal-700 border border-teal-200/80',
    topBar: 'bg-teal-600',
    mobileSurface: 'bg-gradient-to-br from-teal-50/85 via-white to-white border-teal-200/90',
    mobileDivider: 'border-teal-100',
    mobileCircleIcon: 'bg-teal-700 text-white ring-4 ring-teal-100',
    mobileCtaText: 'text-teal-800',
  },
  'Eliminación de malware y virus': {
    desktopIconTone: 'bg-amber-50 text-amber-700 border border-amber-200/80',
    topBar: 'bg-amber-500',
    mobileSurface: 'bg-gradient-to-br from-amber-50/90 via-white to-white border-amber-200/90',
    mobileDivider: 'border-amber-100',
    mobileCircleIcon: 'bg-amber-700 text-white ring-4 ring-amber-100',
    mobileCtaText: 'text-amber-800',
  },
  'Recuperación de archivos': {
    desktopIconTone: 'bg-emerald-50 text-emerald-700 border border-emerald-200/80',
    topBar: 'bg-emerald-600',
    mobileSurface: 'bg-gradient-to-br from-emerald-50/85 via-white to-white border-emerald-200/90',
    mobileDivider: 'border-emerald-100',
    mobileCircleIcon: 'bg-emerald-600 text-white ring-4 ring-emerald-100',
    mobileCtaText: 'text-emerald-700',
  },
  'Actualizaciones de Windows': {
    desktopIconTone: 'bg-sky-50 text-sky-700 border border-sky-200/80',
    topBar: 'bg-sky-600',
    mobileSurface: 'bg-gradient-to-br from-sky-50/85 via-white to-white border-sky-200/90',
    mobileDivider: 'border-sky-100',
    mobileCircleIcon: 'bg-sky-700 text-white ring-4 ring-sky-100',
    mobileCtaText: 'text-sky-800',
  },
  'VPN y acceso remoto': {
    desktopIconTone: 'bg-fuchsia-50 text-fuchsia-700 border border-fuchsia-200/80',
    topBar: 'bg-fuchsia-600',
    mobileSurface: 'bg-gradient-to-br from-fuchsia-50/85 via-white to-white border-fuchsia-200/90',
    mobileDivider: 'border-fuchsia-100',
    mobileCircleIcon: 'bg-fuchsia-700 text-white ring-4 ring-fuchsia-100',
    mobileCtaText: 'text-fuchsia-700',
  },
  Impresoras: {
    desktopIconTone: 'bg-teal-50 text-teal-700 border border-teal-200/80',
    topBar: 'bg-teal-600',
    mobileSurface: 'bg-gradient-to-br from-teal-50/85 via-white to-white border-teal-200/90',
    mobileDivider: 'border-teal-100',
    mobileCircleIcon: 'bg-teal-700 text-white ring-4 ring-teal-100',
    mobileCtaText: 'text-teal-800',
  },
  'Correo/Office': {
    desktopIconTone: 'bg-violet-50 text-violet-700 border border-violet-200/80',
    topBar: 'bg-violet-600',
    mobileSurface: 'bg-gradient-to-br from-violet-50/85 via-white to-white border-violet-200/90',
    mobileDivider: 'border-violet-100',
    mobileCircleIcon: 'bg-violet-600 text-white ring-4 ring-violet-100',
    mobileCtaText: 'text-violet-700',
  },
  'Sistema Operativo/Lentitud': {
    desktopIconTone: 'bg-blue-50 text-[#2563EB] border border-blue-200/80',
    topBar: 'bg-blue-600',
    mobileSurface: 'bg-gradient-to-br from-blue-50/85 via-white to-white border-blue-200/90',
    mobileDivider: 'border-blue-100',
    mobileCircleIcon: 'bg-blue-600 text-white ring-4 ring-blue-100',
    mobileCtaText: 'text-blue-700',
  },
  'Redes/Wi-Fi': {
    desktopIconTone: 'bg-cyan-50 text-cyan-700 border border-cyan-200/80',
    topBar: 'bg-cyan-600',
    mobileSurface: 'bg-gradient-to-br from-cyan-50/85 via-white to-white border-cyan-200/90',
    mobileDivider: 'border-cyan-100',
    mobileCircleIcon: 'bg-cyan-700 text-white ring-4 ring-cyan-100',
    mobileCtaText: 'text-cyan-800',
  },
  Otro: {
    desktopIconTone: 'bg-slate-100 text-[#0B1528] border border-slate-200',
    topBar: 'bg-slate-700',
    mobileSurface: 'bg-gradient-to-br from-slate-50 via-white to-white border-slate-200/90',
    mobileDivider: 'border-slate-100',
    mobileCircleIcon: 'bg-slate-800 text-white ring-4 ring-slate-100',
    mobileCtaText: 'text-slate-800',
  },
};

const PROCESS_STEP_ICONS = [Bot, MonitorCheck, ShieldCheck] as const;

const PILLAR_STYLES = [
  { icon: Ticket, iconBg: 'bg-blue-50 text-[#2563EB] border-blue-200/70' },
  { icon: ShieldCheck, iconBg: 'bg-emerald-50 text-emerald-700 border-emerald-200/70' },
  { icon: Monitor, iconBg: 'bg-indigo-50 text-indigo-700 border-indigo-200/70' },
  { icon: Clock, iconBg: 'bg-amber-50 text-amber-700 border-amber-200/70' },
  { icon: Activity, iconBg: 'bg-cyan-50 text-cyan-700 border-cyan-200/70' },
] as const;

export function LandingSections({
  onSelectCategoryForWizard,
  onSubmitEnterpriseLead,
  onStartDiagnostic,
  onOpenTechnicianApply,
}: LandingSectionsProps) {
  const businessConfig = useBusinessConfig();
  const { formatPrice } = useCurrency();
  const { language } = useLanguage();
  const t = PUBLIC_COPY[language].landing;

  const [pricingAudience, setPricingAudience] = useState<'clients' | 'saas'>('clients');
  const [serviceFilter, setServiceFilter] = useState<
    'all' | 'office' | 'performance' | 'network'
  >('all');
  const [referralCopied, setReferralCopied] = useState(false);
  const [pymeWaitlistEmail, setPymeWaitlistEmail] = useState('');
  const [pymeWaitlistCompany, setPymeWaitlistCompany] = useState('');
  const [pymeWaitlistError, setPymeWaitlistError] = useState<string | null>(null);
  const [pymeWaitlistSubmitted, setPymeWaitlistSubmitted] = useState(false);
  const [companyName, setCompanyName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [teamSizeIndex, setTeamSizeIndex] = useState(1);
  const [selectedSaasPlan, setSelectedSaasPlan] = useState('Growth Helpdesk ($49)');
  const [leadError, setLeadError] = useState<string | null>(null);
  const [leadSubmitted, setLeadSubmitted] = useState(false);

  const trustReveal = useScrollReveal<HTMLDivElement>();
  const pricingTiersReveal = useScrollReveal<HTMLDivElement>();
  const pymePlansReveal = useScrollReveal<HTMLDivElement>();

  const expressPriceUsd =
    businessConfig.serviceTiers[0]?.priceUsd ??
    getConfiguredTierPriceUsd('session_30', 'one_time', businessConfig) ??
    PRICING_CONFIG.baseTicketUsd;
  const minCommissionPct =
    businessConfig.commissionTiers[0]?.commissionPercent ??
    PRICING_CONFIG.commission.basePercent;
  const maxCommissionPct =
    businessConfig.commissionTiers[businessConfig.commissionTiers.length - 1]
      ?.commissionPercent ?? PRICING_CONFIG.commission.incentiveMaxPercent;

  const handleCopyReferralLink = async () => {
    const baseUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/portal?ref=RS365-VIP`
        : 'https://remotesupport365.com/portal?ref=RS365-VIP';

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: t.referralShareTitle,
          text: t.referralShareText,
          url: baseUrl,
        });
        setReferralCopied(true);
        window.setTimeout(() => setReferralCopied(false), 3000);
        return;
      } catch {
        // Fallback to clipboard copy if user dismisses native share sheet
      }
    }

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(baseUrl);
    }
    setReferralCopied(true);
    window.setTimeout(() => setReferralCopied(false), 3000);
  };

  const handleEnterpriseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (companyName.trim().length < 2) {
      setLeadError(t.saasCompanyError);
      return;
    }
    if (!isValidEmail(contactEmail)) {
      setLeadError(t.saasEmailError);
      return;
    }
    setLeadError(null);
    onSubmitEnterpriseLead({
      companyName: companyName.trim(),
      contactEmail: contactEmail.trim(),
      teamSize: t.saasTeamOptions[teamSizeIndex] ?? t.saasTeamOptions[1],
      planInterest: selectedSaasPlan,
    });
    setLeadSubmitted(true);
    setCompanyName('');
    setContactEmail('');
  };

  return (
    <>
      {/* Human Trust Section */}
      <section
        id="confianza"
        aria-labelledby="trust-human-heading"
        className="scroll-mt-20 py-5 sm:py-16 md:py-20 bg-white border-b border-slate-200/80"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div
            ref={trustReveal.ref}
            className={`reveal-up ${trustReveal.isVisible ? 'is-visible' : ''} bg-[#F2FBF7] border border-emerald-200/70 shadow-sm md:shadow-none rounded-2xl md:rounded-3xl p-4 sm:p-10 lg:p-14 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-8 lg:gap-12 items-center`}
          >
            {/* Left: Compact Corporate Shield Illustration */}
            <div className="lg:col-span-5 flex items-center justify-center">
              <div className="relative w-20 h-20 sm:w-56 sm:h-56 md:w-64 md:h-64 flex items-center justify-center">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 260 260"
                  className="absolute inset-0 w-full h-full text-emerald-500/20"
                  fill="none"
                >
                  <g className="animate-orb-orbit" style={{ animationDuration: '28s' }}>
                    <ellipse
                      cx="130"
                      cy="130"
                      rx="112"
                      ry="86"
                      transform="rotate(-24 130 130)"
                      stroke="currentColor"
                      strokeWidth="1.25"
                    />
                  </g>
                  <g
                    className="animate-orb-orbit-reverse"
                    style={{ animationDuration: '36s' }}
                  >
                    <ellipse
                      cx="130"
                      cy="130"
                      rx="102"
                      ry="114"
                      transform="rotate(18 130 130)"
                      stroke="currentColor"
                      strokeWidth="1.25"
                    />
                  </g>
                </svg>

                <div className="relative z-10 w-12 h-14 sm:w-28 sm:h-32 md:w-32 md:h-36 flex items-center justify-center text-[#10B981]">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 120 136"
                    className="w-full h-full drop-shadow-md md:drop-shadow-lg"
                    fill="none"
                  >
                    <path
                      d="M60 6L110 24V64C110 96.5 88.8 119.8 60 130C31.2 119.8 10 96.5 10 64V24L60 6Z"
                      fill="currentColor"
                    />
                    <path
                      d="M60 6L110 24V64C110 96.5 88.8 119.8 60 130V6Z"
                      fill="#0B1528"
                      fillOpacity="0.2"
                    />
                    <path
                      d="M44 68L55.5 79.5L78 55"
                      stroke="#FFFFFF"
                      strokeWidth="6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>

                <span
                  aria-hidden="true"
                  className="hidden md:flex absolute top-8 right-6 w-10 h-10 rounded-xl bg-white border border-emerald-200/80 shadow-md shadow-emerald-900/5 text-emerald-700 items-center justify-center"
                >
                  <Lock className="w-4 h-4" />
                </span>

                <Sparkles
                  aria-hidden="true"
                  className="hidden md:block absolute bottom-9 left-8 w-5 h-5 text-emerald-600/70"
                />
              </div>
            </div>

            {/* Right: Human Control & Privacy Guarantees */}
            <div className="lg:col-span-7 space-y-3 md:space-y-5">
              <p className="inline-flex items-center gap-1.5 text-[11px] md:text-xs font-semibold uppercase tracking-wider text-emerald-800">
                <Sparkles className="w-3.5 h-3.5 text-[#10B981] shrink-0" aria-hidden="true" />
                <span>{t.trustEyebrow}</span>
              </p>

              <h2
                id="trust-human-heading"
                className="text-2xl sm:text-4xl lg:text-[42px] font-bold tracking-tight leading-[1.12]"
              >
                <span className="block text-[#0B192C]">{t.trustTitle1}</span>
                <span className="block text-[#047857]">{t.trustTitle2}</span>
              </h2>

              <p className="text-sm md:text-base text-slate-700 leading-snug md:leading-relaxed max-w-xl text-justify md:text-left hyphens-auto break-words">
                {t.trustDesc}
              </p>

              <ul className="space-y-2 md:space-y-3 pt-0.5 md:pt-1">
                {t.trustBullets.map((item, idx) => (
                  <li
                    key={item}
                    className={`reveal-up ${trustReveal.isVisible ? 'is-visible' : ''} stagger-${Math.min(idx + 1, 4)} flex items-start gap-2.5 md:gap-3 text-xs md:text-sm text-slate-700`}
                  >
                    <CheckCircle2
                      className="w-4 h-4 md:w-5 md:h-5 text-[#10B981] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span className="leading-snug md:leading-relaxed">{item}</span>
                  </li>
                ))}
              </ul>

              <div className="pt-1 md:pt-2">
                <button
                  type="button"
                  onClick={() => {
                    if (onStartDiagnostic) {
                      onStartDiagnostic();
                    } else if (typeof document !== 'undefined') {
                      document
                        .getElementById('diagnostico')
                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }
                  }}
                  className="cta-arrow-shift inline-flex items-center gap-1.5 text-xs md:text-sm font-bold md:font-semibold text-[#2563EB] hover:text-[#1D4ED8] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
                >
                  <span>{t.trustCta}</span>
                  <ArrowRight
                    className="w-4 h-4 cta-arrow-icon"
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section
        id="como-funciona"
        className="scroll-mt-20 py-5 sm:py-16 md:py-20 bg-white border-b border-slate-200/80"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <ScrollReveal>
            <div className="max-w-2xl mb-3.5 md:mb-12">
              <p className="text-xs font-semibold text-emerald-700 tracking-wide">
                {t.howEyebrow}
              </p>
              <h2 className="text-xl sm:text-3xl font-bold tracking-tight text-[#0B1528] mt-1">
                {t.howTitle}
              </h2>
              <p className="text-xs sm:text-base text-slate-600 mt-1 md:mt-2 leading-snug md:leading-relaxed text-justify md:text-left hyphens-auto break-words">
                {FEATURE_FLAGS.ENABLE_SAAS_MULTITENANT
                  ? t.howDescSaas
                  : t.howDescStandard}
              </p>
            </div>
          </ScrollReveal>

          <div className="relative pt-1 md:pt-4">
            <div className="relative grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-6 lg:gap-8">
              {t.processSteps.map((step, index) => {
                const StepIcon = PROCESS_STEP_ICONS[index] ?? ShieldCheck;
                const staggerLevel = (Math.min(index + 1, 4) as 1 | 2 | 3 | 4);
                return (
                  <ScrollReveal key={step.num} stagger={staggerLevel} className="h-full">
                    <div className="h-full relative rounded-2xl border border-slate-200/90 bg-[#F8FAFC]/80 shadow-sm md:shadow-none p-3.5 md:p-6 space-y-2 md:space-y-3 hover:bg-white hover:shadow-md hover:border-blue-200 transition-all duration-200">
                      <div className="flex items-center justify-between gap-2.5">
                        <span className="relative z-10 w-9 h-9 md:w-12 md:h-12 rounded-xl bg-gradient-to-br from-[#0B1528] to-[#2563EB] text-white flex items-center justify-center shadow-sm shadow-blue-950/15">
                          <StepIcon className="w-4 h-4 md:w-5 md:h-5" aria-hidden="true" />
                        </span>
                        <span
                          aria-hidden="true"
                          className="font-display tabular-nums text-xl md:text-3xl font-bold text-slate-300 md:text-slate-200 select-none"
                        >
                          {step.num}
                        </span>
                      </div>

                      <p className="tabular-nums text-[11px] md:text-xs font-semibold text-[#2563EB]">
                        {step.eyebrow}
                      </p>
                      <h3 className="text-[15px] md:text-lg font-bold md:font-semibold text-[#0B1528]">
                        {step.title}
                      </h3>
                      <p className="text-xs md:text-sm text-slate-600 leading-snug md:leading-relaxed text-justify md:text-left hyphens-auto break-words">
                        {step.description}
                      </p>
                    </div>
                  </ScrollReveal>
                );
              })}
            </div>
          </div>

          {/* Operational Pillars */}
          <div className="mt-5 md:mt-12 pt-4 md:pt-10 border-t border-slate-200">
            <ScrollReveal>
              <p className="text-xs font-semibold text-[#0B1528] uppercase tracking-wider mb-2.5 md:mb-5">
                {t.operationalEyebrow}
              </p>
            </ScrollReveal>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 md:gap-4">
              {t.operationalPillars.map((pillar, index) => {
                const style = PILLAR_STYLES[index] ?? PILLAR_STYLES[0];
                const PillarIcon = style.icon;
                const staggerLevel = (Math.min(index + 1, 4) as 1 | 2 | 3 | 4);
                return (
                  <ScrollReveal key={pillar.title} stagger={staggerLevel} className="h-full">
                    <div className="h-full rounded-2xl md:rounded-xl border border-slate-200/90 shadow-sm md:shadow-md md:shadow-slate-900/[0.05] bg-white md:bg-[#F8FAFC] p-3 md:p-4 space-y-1.5 md:space-y-2.5 hover:bg-white hover:-translate-y-0.5 hover:shadow-md transition-all duration-200">
                      <div className="flex items-center gap-2.5 md:gap-3">
                        <span
                          className={`w-8 h-8 md:w-9 md:h-9 rounded-full md:rounded-lg border flex items-center justify-center shrink-0 ${style.iconBg}`}
                        >
                          <PillarIcon className="w-3.5 h-3.5 md:w-4 md:h-4" aria-hidden="true" />
                        </span>
                        <p className="text-xs font-bold md:font-semibold text-[#0B1528] leading-snug">
                          {pillar.title}
                        </p>
                      </div>
                      <p className="text-xs text-slate-600 leading-snug md:leading-relaxed text-justify md:text-left hyphens-auto break-words">
                        {pillar.description}
                      </p>
                    </div>
                  </ScrollReveal>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Services */}
      <section
        id="servicios"
        className="scroll-mt-20 py-5 sm:py-16 md:py-20 bg-[#F8FAFC] border-b border-slate-200/80"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <ScrollReveal>
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-2.5 md:gap-5 mb-3 md:mb-6">
              <div className="max-w-2xl">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 tracking-wide">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.servicesEyebrow}</span>
                </p>
                <h2 className="text-xl sm:text-3xl font-bold tracking-tight text-[#0B1528] mt-1">
                  {t.servicesTitle}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-1 md:mt-1.5 leading-snug md:leading-relaxed text-justify md:text-left hyphens-auto break-words">
                  {t.servicesDesc}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-1.5 px-3 py-2 rounded-2xl bg-white border border-slate-200/90 shadow-2xs md:shadow-none md:border-0 md:bg-transparent md:p-0 md:flex md:flex-wrap md:items-center md:gap-2 text-[11px] md:text-xs font-medium text-slate-700">
                <span className="inline-flex items-center gap-1.5 md:px-3 md:py-1.5 md:rounded-full md:bg-white md:border md:border-slate-200/90 md:shadow-2xs">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" aria-hidden="true" />
                  <span>{t.servicesBadge1}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 md:px-3 md:py-1.5 md:rounded-full md:bg-white md:border md:border-slate-200/90 md:shadow-2xs">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" aria-hidden="true" />
                  <span>{t.servicesBadge2}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 md:px-3 md:py-1.5 md:rounded-full md:bg-white md:border md:border-slate-200/90 md:shadow-2xs">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" aria-hidden="true" />
                  <span>{t.servicesBadge3}</span>
                </span>
              </div>
            </div>
          </ScrollReveal>

          {/* Quick Category Filter Tabs */}
          <div
            role="tablist"
            aria-label={t.servicesFilterAria}
            className="flex flex-nowrap overflow-x-auto scrollbar-transparent items-center gap-1.5 pb-1 md:pb-0 md:flex-wrap md:gap-2 mb-3 md:mb-7"
          >
            {t.servicesFilters.map((tab) => {
              const active = serviceFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setServiceFilter(tab.id)}
                  className={`px-3 py-1.5 md:px-3.5 md:py-2 rounded-full md:rounded-xl text-xs font-semibold border whitespace-nowrap shrink-0 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                    active
                      ? 'bg-[#0B1528] text-white border-[#0B1528] shadow-xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:text-[#1D4ED8]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div
            key={serviceFilter}
            data-testid="services-card-grid"
            className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-5 wizard-stage-enter"
          >
            {CATEGORY_OPTIONS.filter((service) => {
              if (serviceFilter === 'all') return true;
              if (serviceFilter === 'office') {
                return (
                  service.id === 'Errores de Microsoft 365 y Outlook' ||
                  service.id === 'Aplicaciones que no arrancan'
                );
              }
              if (serviceFilter === 'performance') {
                return (
                  service.id === 'Windows lento o bajo rendimiento' ||
                  service.id === 'Eliminación de malware y virus' ||
                  service.id === 'Pantallazos azules (BSOD)' ||
                  service.id === 'Actualizaciones de Windows' ||
                  service.id === 'Recuperación de archivos'
                );
              }
              return (
                service.id === 'Problemas de Wi-Fi o red' ||
                service.id === 'Configuración de impresoras' ||
                service.id === 'VPN y acceso remoto'
              );
            }).map((rawService, index) => {
              const service = getLocalizedCategoryOption(rawService, language);
              const Icon = SERVICE_ICON_MAP[service.id] ?? Wrench;
              const theme =
                SERVICE_CARD_THEME_MAP[service.id] ?? SERVICE_CARD_THEME_MAP.Otro;
              const staggerLevel = ((index % 4) + 1) as 1 | 2 | 3 | 4;
              return (
                <ScrollReveal
                  key={service.id}
                  stagger={staggerLevel}
                  className="h-full"
                >
                  <button
                    type="button"
                    data-service-category={service.id}
                    onClick={() =>
                      onSelectCategoryForWizard(service.id, service.suggestedTier)
                    }
                    className={`cta-arrow-shift w-full h-full text-left overflow-hidden border ${theme.mobileSurface} md:bg-none md:bg-white md:border-slate-200/90 hover:border-[#2563EB] hover:-translate-y-0.5 active:scale-[0.99] shadow-sm md:shadow-none hover:shadow-lg hover:shadow-slate-900/5 rounded-2xl transition-all duration-200 ease-out-expo flex flex-col justify-between group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]`}
                  >
                    {/* Mobile unique top accent bar */}
                    <span
                      aria-hidden="true"
                      className={`md:hidden block h-1.5 w-full ${theme.topBar}`}
                    />

                    <div className="p-3.5 md:p-6 flex flex-col justify-between gap-2.5 md:gap-4 flex-1 w-full">
                      {/* Horizontal Mobile Layout: Title + Summary LEFT, Circular Icon RIGHT */}
                      <div className="flex items-center justify-between gap-3.5 md:block">
                        <div className="flex-1 min-w-0">
                          <div className="md:flex md:items-center md:gap-3 md:mb-3">
                            <span
                              className={`hidden md:flex w-11 h-11 rounded-xl shadow-xs items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${theme.desktopIconTone}`}
                            >
                              <Icon className="w-5 h-5" aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                              <h3 className="text-[14.5px] md:text-base font-bold md:font-semibold text-[#0B1528] group-hover:text-[#2563EB] transition-colors leading-snug">
                                {service.label}
                              </h3>
                            </div>
                          </div>

                          <p className="mt-1 md:mt-0 text-xs md:text-sm text-slate-600 leading-snug md:leading-relaxed text-justify md:text-left hyphens-auto break-words">
                            {service.summary}
                          </p>
                        </div>

                        {/* Mobile Right-Aligned Perfect Circular Animated Icon */}
                        <span
                          aria-hidden="true"
                          className={`service-card-icon-badge md:hidden w-12 h-12 rounded-full shadow-sm flex items-center justify-center shrink-0 ${theme.mobileCircleIcon}`}
                        >
                          <Icon className="w-5 h-5" />
                        </span>
                      </div>

                      <div
                        className={`flex items-center justify-between gap-2 pt-2.5 md:pt-3 border-t ${theme.mobileDivider} md:border-slate-100`}
                      >
                        <p className="md:hidden text-[11px] font-medium text-slate-500 truncate min-w-0">
                          {service.examples.join(' · ')}
                        </p>
                        <div className="hidden md:flex flex-wrap items-center gap-1.5">
                          {service.examples.map((example) => (
                            <span
                              key={example}
                              className="px-2.5 py-1 rounded bg-slate-100/95 text-slate-700 text-[11px] font-medium"
                            >
                              {example}
                            </span>
                          ))}
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-bold md:font-semibold ${theme.mobileCtaText} md:text-[#2563EB] whitespace-nowrap shrink-0 ml-auto`}
                        >
                          <span>{t.resolveThis}</span>
                          <ArrowRight className="w-3.5 h-3.5 cta-arrow-icon" aria-hidden="true" />
                        </span>
                      </div>
                    </div>
                  </button>
                </ScrollReveal>
              );
            })}
          </div>

          {/* Empathic Safety Net for Undecided Clients */}
          <ScrollReveal stagger={2}>
            <div className="mt-4 md:mt-7 rounded-2xl bg-white border border-slate-200/90 p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 md:gap-4 shadow-sm md:shadow-2xs">
              <div className="space-y-1">
                <p className="text-sm font-bold text-[#0B1528]">{t.undecidedTitle}</p>
                <p className="text-xs sm:text-sm text-slate-600 leading-snug">{t.undecidedDesc}</p>
              </div>
              <button
                type="button"
                onClick={() => onStartDiagnostic?.()}
                className="cta-arrow-shift w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 md:py-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs sm:text-sm font-semibold shadow-sm shadow-blue-600/20 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#2563EB]"
              >
                <span>{t.undecidedCta}</span>
                <ArrowRight className="w-4 h-4 cta-arrow-icon" aria-hidden="true" />
              </button>
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Plans & Pricing */}
      <section
        id="planes-empresas"
        className="scroll-mt-20 py-5 sm:py-16 md:py-20 bg-white border-b border-slate-200/80"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4 md:space-y-10">
          <ScrollReveal>
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3 md:gap-6">
              <div className="max-w-2xl">
                <p className="text-xs font-semibold text-emerald-700 tracking-wide">
                  {t.pricingEyebrow}
                </p>
                <h2 className="text-xl sm:text-3xl font-bold tracking-tight text-[#0B1528] mt-1">
                  {t.pricingTitle}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-1 md:mt-2 leading-snug md:leading-relaxed text-justify md:text-left hyphens-auto break-words">
                  {FEATURE_FLAGS.ENABLE_SAAS_MULTITENANT
                    ? t.pricingDescSaas
                    : t.pricingDescStandard}
                </p>
              </div>

              {FEATURE_FLAGS.ENABLE_SAAS_MULTITENANT && (
                <div
                  role="tablist"
                  aria-label={t.audienceAria}
                  className="grid grid-cols-2 sm:inline-flex items-center p-1 bg-slate-100 border border-slate-200 rounded-xl w-full sm:w-auto self-start lg:self-auto"
                >
                  <button
                    id="pricing-tab-clients"
                    type="button"
                    role="tab"
                    aria-selected={pricingAudience === 'clients'}
                    aria-controls="pricing-panel-clients"
                    onClick={() => setPricingAudience('clients')}
                    className={`inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 text-[11px] sm:text-xs font-semibold rounded-lg transition-all duration-200 text-center sm:whitespace-nowrap ${
                      pricingAudience === 'clients'
                        ? 'bg-[#0B1528] text-white shadow-sm'
                        : 'text-slate-600 hover:text-[#0B1528]'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{t.audienceClients}</span>
                  </button>

                  <button
                    id="pricing-tab-saas"
                    type="button"
                    role="tab"
                    aria-selected={pricingAudience === 'saas'}
                    aria-controls="pricing-panel-saas"
                    onClick={() => setPricingAudience('saas')}
                    className={`inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 text-[11px] sm:text-xs font-semibold rounded-lg transition-all duration-200 text-center sm:whitespace-nowrap ${
                      pricingAudience === 'saas'
                        ? 'bg-[#2563EB] text-white shadow-sm'
                        : 'text-slate-600 hover:text-[#0B1528]'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{t.audienceSaas}</span>
                  </button>
                </div>
              )}
            </div>
          </ScrollReveal>

          {!FEATURE_FLAGS.ENABLE_SAAS_MULTITENANT || pricingAudience === 'clients' ? (
            <div
              key="clients"
              id="pricing-panel-clients"
              role={FEATURE_FLAGS.ENABLE_SAAS_MULTITENANT ? 'tabpanel' : undefined}
              aria-labelledby={
                FEATURE_FLAGS.ENABLE_SAAS_MULTITENANT ? 'pricing-tab-clients' : undefined
              }
              data-testid="plans-clients-panel"
              className="space-y-4 md:space-y-10 wizard-stage-enter"
            >
              {/* Row 1: One-Time Tiers ($15 / $29 / $39 USD) */}
              <div>
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-1.5 md:gap-3 mb-2.5 md:mb-6">
                  <div>
                    <p className="text-xs font-semibold text-slate-700">
                      {t.oneTimeHeading}
                    </p>
                    <p className="text-xs font-medium text-emerald-700 mt-0.5">
                      {t.oneTimeSub}
                    </p>
                  </div>
                </div>

                <div
                  ref={pricingTiersReveal.ref}
                  className="grid grid-cols-1 md:grid-cols-3 gap-3.5 md:gap-6 items-stretch pt-2 md:pt-2"
                >
                  {businessConfig.serviceTiers.map((rawTier, tierIdx) => {
                    const tier = getLocalizedServiceTier(rawTier, language);
                    const isFeatured = Boolean(tier.recommended);
                    const isExpress = tier.id === 'session_30' || tier.id === 'Express $15';
                    const localTierPrice = formatPrice(tier.priceUsd);
                    const TierIcon = isFeatured
                      ? Sparkles
                      : isExpress
                      ? Zap
                      : Shield;
                    const staggerClass = `stagger-${Math.min(tierIdx + 1, 4)}`;

                    return (
                      <div
                        key={tier.id}
                        className={`reveal-up ${pricingTiersReveal.isVisible ? 'is-visible' : ''} ${staggerClass} relative rounded-2xl p-4 md:p-6 flex flex-col justify-between gap-3.5 md:gap-6 transition-all duration-200 hover:-translate-y-0.5 ${
                          isFeatured
                            ? 'bg-white text-[#0B1528] border-2 border-[#2563EB] shadow-[0_8px_20px_rgba(37,99,235,0.14)] md:shadow-2xl md:shadow-blue-950/12'
                            : 'bg-white text-[#0B1528] border border-slate-200 shadow-sm hover:shadow-md hover:border-slate-300'
                        }`}
                      >
                        {isFeatured && (
                          <div className="absolute -top-3 md:-top-3.5 left-4 md:left-1/2 md:-translate-x-1/2 px-3 py-0.5 md:px-3.5 md:py-1 rounded-full bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] text-white text-[10px] md:text-[11px] font-bold tracking-wide whitespace-nowrap shadow-md shadow-blue-600/25">
                            {t.recommendedBadge}
                          </div>
                        )}

                        <div>
                          <div className="flex items-center justify-between gap-2.5 pt-0.5 md:pt-0">
                            <p
                              className={`text-[11px] md:text-xs font-bold md:font-semibold uppercase md:normal-case tracking-wide md:tracking-normal ${
                                isFeatured ? 'text-[#2563EB]' : 'text-slate-600 md:text-slate-500'
                              }`}
                            >
                              {tier.eyebrow}
                            </p>
                            <span
                              className={`w-8 h-8 md:w-9 md:h-9 rounded-full md:rounded-xl flex items-center justify-center shrink-0 border ${
                                isFeatured
                                  ? 'bg-blue-50 text-[#2563EB] border-blue-200'
                                  : isExpress
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                              }`}
                            >
                              <TierIcon className="w-4 h-4" aria-hidden="true" />
                            </span>
                          </div>

                          <h3 className="text-base md:text-xl font-bold text-[#0B1528] mt-1">
                            {tier.displayName}
                          </h3>

                          {/* Differentiated Focal Price Block */}
                          <div
                            className={`mt-2.5 md:mt-3 rounded-xl md:rounded-none px-3.5 py-2.5 md:px-0 md:py-0 border md:border-0 flex items-baseline justify-between gap-2 md:block ${
                              isFeatured
                                ? 'bg-[#0B1528] border-[#0B1528] text-white md:bg-transparent md:text-[#0B1528]'
                                : 'bg-[#F4F7FB] border-blue-200/90 text-[#0B1528] md:bg-transparent'
                            }`}
                          >
                            <p className="font-display tabular-nums text-[28px] leading-none md:text-3xl font-extrabold md:font-bold tracking-tight">
                              {localTierPrice.primary}{' '}
                              <span
                                className={`text-xs font-sans font-medium md:font-normal ${
                                  isFeatured ? 'text-blue-200 md:text-slate-600' : 'text-slate-600'
                                }`}
                              >
                                {t.perIncident}
                              </span>
                            </p>
                            {localTierPrice.usdReference && (
                              <p
                                className={`text-[11px] font-mono tabular-nums md:mt-0.5 ${
                                  isFeatured ? 'text-slate-300 md:text-slate-500' : 'text-slate-500'
                                }`}
                              >
                                {localTierPrice.usdReference} {t.officialRateSuffix}
                              </p>
                            )}
                          </div>

                          <p className="text-xs text-slate-600 mt-2.5 md:mt-3 leading-snug md:leading-relaxed text-justify md:text-left hyphens-auto break-words">
                            {tier.summary}
                          </p>

                          <ul className="mt-2.5 md:mt-5 pt-2.5 md:pt-4 border-t border-slate-200/80 md:border-slate-100 space-y-1.5 md:space-y-2.5 text-xs text-slate-700">
                            {tier.features.map((feat) => (
                              <li key={feat} className="flex items-start gap-2">
                                <Check
                                  className="w-3.5 h-3.5 md:w-4 md:h-4 text-emerald-700 shrink-0 mt-0.5"
                                  aria-hidden="true"
                                />
                                <span className="leading-snug">{feat}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <button
                          type="button"
                          onClick={() => onSelectCategoryForWizard('Otro', tier.id)}
                          className={`cta-arrow-shift w-full min-h-[44px] md:min-h-[46px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 md:py-3 text-xs font-bold md:font-semibold rounded-xl active:scale-[0.98] transition-all whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#2563EB] ${
                            isFeatured
                              ? 'bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] hover:from-[#1D4ED8] hover:to-[#1E40AF] text-white shadow-md shadow-blue-600/20'
                              : isExpress
                              ? 'bg-[#0B1528] text-white hover:bg-[#132544] shadow-sm md:bg-white md:text-[#2563EB] md:border md:border-[#2563EB] md:hover:bg-blue-50 md:shadow-none'
                              : 'bg-[#0B1528] text-white hover:bg-[#132544] shadow-sm md:bg-white md:text-[#0B1528] md:border md:border-slate-300 md:hover:bg-slate-50 md:shadow-none'
                          }`}
                        >
                          <span>
                            {t.requestTierPrefix} {tier.displayName} {localTierPrice.compact}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 cta-arrow-icon" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Row 2: Pyme Monthly Plans or Waitlist */}
              {FEATURE_FLAGS.ENABLE_PYME_PLANS ? (
                <div>
                  <p className="text-xs font-semibold text-slate-600 mb-4">
                    {t.pymeHeading}
                  </p>
                  <div
                    ref={pymePlansReveal.ref}
                    className="grid grid-cols-1 md:grid-cols-2 gap-6"
                  >
                    {businessConfig.pymePlans.map((rawPlan, index) => {
                      const plan = getLocalizedPymePlan(rawPlan, language);
                      const isPrimary = index === 1;
                      const localPlanPrice = formatPrice(plan.priceUsd);
                      const staggerClass = `stagger-${Math.min(index + 1, 4)}`;
                      return (
                        <div
                          key={plan.id}
                          className={`reveal-up ${pymePlansReveal.isVisible ? 'is-visible' : ''} ${staggerClass} rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-6 border transition-all duration-200 hover:-translate-y-0.5 ${
                            isPrimary
                              ? 'bg-[#0B1528] text-white border-[#0B1528] shadow-xl shadow-slate-900/15'
                              : 'bg-white text-[#0B1528] border-slate-200 shadow-sm hover:shadow-md'
                          }`}
                        >
                          <div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                                  isPrimary
                                    ? 'bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/30'
                                    : 'bg-blue-50 text-[#2563EB] border border-blue-200/80'
                                }`}
                              >
                                <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{plan.devicesLimit}</span>
                              </span>
                            </div>
                            <h3 className="text-xl font-bold mt-3">{plan.name}</h3>
                            <p className="font-display tabular-nums text-3xl font-bold mt-3">
                              {localPlanPrice.primary}
                              <span
                                className={`text-xs font-sans font-normal ${
                                  isPrimary ? 'text-slate-300' : 'text-slate-600'
                                }`}
                              >
                                {' '}
                                {t.perMonth}
                              </span>
                            </p>
                            <p
                              className={`text-xs mt-2.5 leading-relaxed ${
                                isPrimary ? 'text-slate-300' : 'text-slate-600'
                              }`}
                            >
                              {plan.summary}
                            </p>
                            <ul
                              className={`mt-4 pt-4 border-t space-y-2 text-xs ${
                                isPrimary
                                  ? 'border-slate-800 text-slate-200'
                                  : 'border-slate-100 text-slate-700'
                              }`}
                            >
                              {plan.features.map((feat) => (
                                <li key={feat} className="flex items-start gap-2">
                                  <Check
                                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                                      isPrimary ? 'text-[#10B981]' : 'text-emerald-700'
                                    }`}
                                    aria-hidden="true"
                                  />
                                  <span>{feat}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                          <div className="pt-4 border-t border-slate-200 flex justify-end">
                            <button
                              type="button"
                              onClick={() =>
                                onSelectCategoryForWizard(
                                  'Otro',
                                  plan.serviceTier,
                                  'pyme_monthly'
                                )
                              }
                              className="px-4 py-2.5 font-semibold rounded-xl bg-[#0B1528] text-white hover:bg-[#132544] transition-colors whitespace-nowrap text-xs"
                            >
                              {t.activatePlan}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div
                  ref={pymePlansReveal.ref}
                  data-testid="pyme-waitlist-card"
                  className={`reveal-up ${pymePlansReveal.isVisible ? 'is-visible' : ''} rounded-2xl border border-slate-200 bg-[#F8FAFC] p-4 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-3 md:gap-6`}
                >
                  <div className="space-y-1.5 max-w-xl">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full md:rounded-lg bg-blue-50 border border-blue-200/80 text-[11px] font-semibold text-[#2563EB]">
                      <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t.waitlistBadge}</span>
                    </span>
                    <h3 className="text-base md:text-lg font-bold text-[#0B1528]">
                      {t.waitlistTitle}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 leading-snug md:leading-relaxed text-justify md:text-left hyphens-auto break-words">
                      {t.waitlistDesc}
                    </p>
                  </div>

                  {pymeWaitlistSubmitted ? (
                    <div
                      data-testid="pyme-waitlist-success"
                      className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 md:px-4 md:py-3 text-xs font-semibold text-emerald-900 flex items-center gap-2 shrink-0"
                    >
                      <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" aria-hidden="true" />
                      <span>{t.waitlistSuccess}</span>
                    </div>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const cleanEmail = pymeWaitlistEmail.trim();
                        if (!isValidEmail(cleanEmail)) {
                          setPymeWaitlistError(t.waitlistEmailError);
                          return;
                        }
                        setPymeWaitlistError(null);
                        onSubmitEnterpriseLead({
                          companyName: pymeWaitlistCompany.trim() || 'Lista de espera Pyme',
                          contactEmail: cleanEmail,
                          teamSize: 'Pyme (Lista de espera)',
                          planInterest: 'Lista de espera Pyme',
                        });
                        setPymeWaitlistSubmitted(true);
                      }}
                      className="w-full lg:w-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0"
                    >
                      <input
                        type="text"
                        aria-label={t.waitlistCompanyAria}
                        value={pymeWaitlistCompany}
                        onChange={(e) => setPymeWaitlistCompany(e.target.value)}
                        placeholder={t.waitlistCompanyPlaceholder}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs text-[#0B1528] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563EB] sm:w-40"
                      />
                      <input
                        type="email"
                        required
                        aria-label={t.waitlistEmailAria}
                        value={pymeWaitlistEmail}
                        onChange={(e) => {
                          setPymeWaitlistEmail(e.target.value);
                          if (pymeWaitlistError) setPymeWaitlistError(null);
                        }}
                        placeholder={t.waitlistEmailPlaceholder}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs text-[#0B1528] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563EB] sm:w-52"
                      />
                      <button
                        type="submit"
                        className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0B1528] hover:bg-[#132544] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        {t.waitlistSubmit}
                      </button>
                      {pymeWaitlistError && (
                        <p className="text-[11px] font-medium text-rose-700 sm:hidden">
                          {pymeWaitlistError}
                        </p>
                      )}
                    </form>
                  )}
                </div>
              )}

              {/* Trust & Payment Methods Bar */}
              <ScrollReveal>
                <div className="rounded-2xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-3 md:px-5 md:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 md:gap-4 text-xs text-slate-600">
                  <div className="flex items-center gap-2">
                    <ShieldCheck
                      className="w-4 h-4 text-[#10B981] shrink-0"
                      aria-hidden="true"
                    />
                    <span>
                      <strong className="text-[#0B1528]">{t.paymentTrustStrong}</strong>{' '}
                      {t.paymentTrustRest}
                    </span>
                  </div>
                  <div
                    className="flex flex-wrap items-center gap-2 shrink-0"
                    aria-label={t.paymentMethodsAria}
                  >
                    <span className="payment-brand-badge h-7 px-2.5 rounded-lg border border-slate-200 bg-white flex items-center justify-center shadow-xs">
                      <GooglePayLogo variant="light" className="h-4" />
                    </span>
                    <span className="payment-brand-badge h-7 px-2.5 rounded-lg border border-slate-200 bg-[#FFC439] flex items-center justify-center shadow-xs">
                      <PayPalLogo className="h-4" />
                    </span>
                    <span className="payment-brand-badge h-7 px-2.5 rounded-lg border border-slate-200 bg-white flex items-center justify-center shadow-xs">
                      <StripeLogo variant="light" className="h-4" />
                    </span>
                    <CardNetworkBadges />
                  </div>
                </div>
              </ScrollReveal>

              {/* Conversion Hook + Viral Referral Strip */}
              <ScrollReveal delayMs={80}>
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 md:gap-5 items-stretch pt-0.5 md:pt-2">
                  <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-[#F8FAFC] p-4 md:p-6 flex flex-col justify-between gap-3 md:gap-4">
                    <div className="space-y-1 md:space-y-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#0B1528]">
                        <ShieldCheck
                          className="w-4 h-4 text-[#10B981] shrink-0"
                          aria-hidden="true"
                        />
                        <span>{t.hookEyebrow}</span>
                      </div>
                      <h3 className="text-base font-bold md:font-semibold text-[#0B1528]">
                        {t.hookTitle}
                      </h3>
                      <p className="text-xs text-slate-600 leading-snug md:leading-relaxed text-justify md:text-left hyphens-auto break-words">
                        {t.hookDesc}
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2 md:gap-4 pt-2.5 md:pt-3 border-t border-slate-200 text-xs">
                      <div>
                        <p className="tabular-nums font-bold text-[#0B1528]">
                          {t.hookStat1Title}
                        </p>
                        <p className="text-[11px] md:text-xs text-slate-600 mt-0.5">{t.hookStat1Sub}</p>
                      </div>
                      <div>
                        <p className="tabular-nums font-bold text-emerald-700">
                          {formatPrice(expressPriceUsd).primary}
                        </p>
                        <p className="text-[11px] md:text-xs text-slate-600 mt-0.5">
                          {formatPrice(expressPriceUsd).usdReference
                            ? t.hookStat2SubRef(formatPrice(expressPriceUsd).usdReference!)
                            : t.hookStat2Sub}
                        </p>
                      </div>
                      <div>
                        <p className="tabular-nums font-bold text-[#2563EB]">
                          {t.hookStat3Title}
                        </p>
                        <p className="text-[11px] md:text-xs text-slate-600 mt-0.5">{t.hookStat3Sub}</p>
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-5 rounded-2xl border border-[#0B1528] bg-[#0B1528] text-white p-4 md:p-6 flex flex-col justify-between gap-3 md:gap-4">
                    <div className="space-y-1 md:space-y-2">
                      <p className="text-xs font-semibold text-[#10B981]">
                        {t.referralEyebrow}
                      </p>
                      <h3 className="text-base font-semibold text-white">
                        {t.referralTitle}
                      </h3>
                      <p className="text-xs text-slate-300 leading-snug md:leading-relaxed">
                        {t.referralDesc}
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1 md:pt-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyReferralLink()}
                        className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 md:py-2.5 text-xs font-semibold bg-[#2563EB] hover:bg-blue-500 text-white rounded-xl transition-colors whitespace-nowrap"
                      >
                        {referralCopied ? (
                          <>
                            <Check className="w-4 h-4 text-[#10B981]" aria-hidden="true" />
                            <span>{t.referralCopied}</span>
                          </>
                        ) : (
                          <>
                            <Share2 className="w-4 h-4" aria-hidden="true" />
                            <span>{t.referralShare}</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleCopyReferralLink()}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 md:py-2.5 text-xs font-mono text-slate-300 hover:text-white border border-slate-700 hover:border-slate-500 rounded-xl transition-colors whitespace-nowrap"
                      >
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>?ref=RS365-VIP</span>
                      </button>
                    </div>
                  </div>
                </div>
              </ScrollReveal>
            </div>
          ) : (
            /* SaaS Tab */
            <div
              key="saas"
              id="pricing-panel-saas"
              role="tabpanel"
              aria-labelledby="pricing-tab-saas"
              data-testid="plans-saas-panel"
              className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start wizard-stage-enter"
            >
              <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-3 gap-5">
                {businessConfig.saasPlans.map((rawPlan) => {
                  const plan = getLocalizedSaasPlan(rawPlan, language);
                  const localSaasPrice = formatPrice(plan.priceUsd);
                  return (
                    <div
                      key={plan.id}
                      className={`rounded-2xl p-6 flex flex-col justify-between gap-5 border transition-all duration-200 hover:-translate-y-0.5 ${
                        plan.highlighted
                          ? 'bg-[#0B1528] text-white border-[#0B1528] shadow-xl shadow-slate-900/15'
                          : 'bg-white text-[#0B1528] border-slate-200 shadow-sm hover:shadow-md'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <p
                            className={`text-xs font-medium ${
                              plan.highlighted ? 'text-[#10B981]' : 'text-[#2563EB]'
                            }`}
                          >
                            {plan.seats}
                          </p>
                          <Layers
                            className={`w-4 h-4 ${
                              plan.highlighted ? 'text-[#10B981]' : 'text-[#2563EB]'
                            }`}
                            aria-hidden="true"
                          />
                        </div>
                        <h3 className="text-lg font-semibold mt-1">{plan.name}</h3>

                        <div className="mt-3 space-y-1">
                          <p className="font-display tabular-nums text-2xl font-bold">
                            {localSaasPrice.primary}{' '}
                            <span
                              className={`text-xs font-sans font-normal ${
                                plan.highlighted ? 'text-slate-300' : 'text-slate-600'
                              }`}
                            >
                              {t.perMonth}
                            </span>
                          </p>
                          {localSaasPrice.usdReference && (
                            <p
                              className={`text-[11px] font-mono tabular-nums ${
                                plan.highlighted ? 'text-slate-300' : 'text-slate-500'
                              }`}
                            >
                              {localSaasPrice.usdReference}
                              {t.perMonth}
                            </p>
                          )}
                        </div>

                        <p
                          className={`text-xs mt-2 leading-relaxed ${
                            plan.highlighted ? 'text-slate-300' : 'text-slate-600'
                          }`}
                        >
                          {plan.summary}
                        </p>
                        <p
                          className={`text-[11px] mt-1.5 font-medium ${
                            plan.highlighted ? 'text-emerald-300' : 'text-emerald-700'
                          }`}
                        >
                          {t.saasMonthlyBilling}
                        </p>

                        <ul
                          className={`mt-4 space-y-2 text-xs ${
                            plan.highlighted ? 'text-slate-200' : 'text-slate-700'
                          }`}
                        >
                          {plan.features.map((feat) => (
                            <li key={feat} className="flex items-start gap-2">
                              <Check
                                className={`w-4 h-4 shrink-0 ${
                                  plan.highlighted ? 'text-[#10B981]' : 'text-emerald-700'
                                }`}
                                aria-hidden="true"
                              />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setSelectedSaasPlan(`${plan.name} ($${plan.priceUsd})`)
                        }
                        className={`w-full px-4 py-2.5 text-xs font-semibold rounded-xl transition-colors ${
                          plan.highlighted
                            ? 'bg-[#2563EB] text-white hover:bg-blue-500'
                            : 'border border-slate-300 text-[#0B1528] hover:bg-slate-50'
                        }`}
                      >
                        {t.saasChoosePrefix} {plan.name}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Right: B2B SaaS Tenant Onboarding Form */}
              <div className="lg:col-span-4 bg-[#F8FAFC] border border-slate-200 rounded-2xl p-6">
                <div className="flex items-center gap-2.5 mb-3">
                  <Building2 className="w-5 h-5 text-[#0B1528]" aria-hidden="true" />
                  <h3 className="text-base font-semibold text-[#0B1528]">
                    {t.saasFormTitle}
                  </h3>
                </div>
                <p className="text-xs text-slate-600 mb-5 leading-relaxed">
                  {t.saasFormDesc}
                </p>

                {leadSubmitted ? (
                  <div
                    data-testid="enterprise-lead-confirmed"
                    className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2"
                  >
                    <p className="text-sm font-semibold text-emerald-800">
                      {t.saasSuccessTitle}
                    </p>
                    <p className="text-xs text-emerald-900/80 leading-relaxed">
                      {t.saasSuccessDescPrefix} <strong>{selectedSaasPlan}</strong>
                      {t.saasSuccessDescSuffix}
                    </p>
                    <button
                      type="button"
                      onClick={() => setLeadSubmitted(false)}
                      className="text-xs font-semibold text-emerald-800 underline pt-1"
                    >
                      {t.saasSendAnother}
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleEnterpriseSubmit} noValidate className="space-y-4">
                    <div>
                      <label
                        htmlFor="b2b-company"
                        className="block text-xs font-semibold text-[#0B1528] mb-1"
                      >
                        {t.saasCompanyLabel}
                      </label>
                      <input
                        id="b2b-company"
                        type="text"
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        placeholder={t.saasCompanyPlaceholder}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="b2b-email"
                        className="block text-xs font-semibold text-[#0B1528] mb-1"
                      >
                        {t.saasEmailLabel}
                      </label>
                      <input
                        id="b2b-email"
                        type="email"
                        value={contactEmail}
                        onChange={(e) => setContactEmail(e.target.value)}
                        placeholder={t.saasEmailPlaceholder}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="b2b-plan"
                        className="block text-xs font-semibold text-[#0B1528] mb-1"
                      >
                        {t.saasPlanLabel}
                      </label>
                      <select
                        id="b2b-plan"
                        value={selectedSaasPlan}
                        onChange={(e) => setSelectedSaasPlan(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
                      >
                        {businessConfig.saasPlans.map((plan) => {
                          const optionVal = `${plan.name} ($${plan.priceUsd})`;
                          return (
                            <option key={plan.id} value={optionVal}>
                              {plan.name} (${plan.priceUsd} {t.perMonth})
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="b2b-size"
                        className="block text-xs font-semibold text-[#0B1528] mb-1"
                      >
                        {t.saasTeamSizeLabel}
                      </label>
                      <select
                        id="b2b-size"
                        value={teamSizeIndex}
                        onChange={(e) => setTeamSizeIndex(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
                      >
                        {t.saasTeamOptions.map((opt, idx) => (
                          <option key={opt} value={idx}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>

                    {leadError && (
                      <p role="alert" className="text-xs font-medium text-red-700">
                        {leadError}
                      </p>
                    )}

                    <button
                      type="submit"
                      className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-blue-500 rounded-xl transition-colors"
                    >
                      {t.saasSubmit}
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Technician Recruitment Section */}
      {FEATURE_FLAGS.ENABLE_TECHNICIAN_RECRUITMENT && onOpenTechnicianApply && (
        <section
          id="trabaja-con-nosotros"
          data-testid="technician-recruitment-section"
          className="scroll-mt-20 py-5 sm:py-16 md:py-20 bg-[#F8FAFC] border-b border-slate-200/80"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <ScrollReveal>
              <div className="bg-[#0B1528] text-white rounded-2xl md:rounded-3xl p-4 sm:p-10 lg:p-12 border border-slate-800 shadow-xl grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-8 items-center">
                <div className="lg:col-span-7 space-y-2.5 md:space-y-5">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs font-semibold">
                    <Sparkles className="w-3.5 h-3.5 text-[#10B981]" aria-hidden="true" />
                    <span>{t.techBadge}</span>
                  </div>

                  <h2 className="text-xl sm:text-3xl font-bold tracking-tight text-white">
                    {t.techTitle}
                  </h2>

                  <p className="text-xs sm:text-base text-slate-300 leading-snug md:leading-relaxed text-justify md:text-left hyphens-auto break-words">
                    {t.techDescStart}{' '}
                    <strong className="text-emerald-300">
                      {minCommissionPct}% {t.techDescJoin} {maxCommissionPct}%
                    </strong>{' '}
                    {t.techDescEnd}
                  </p>

                  <div className="flex flex-wrap gap-1.5 md:gap-2 text-[11px] md:text-xs">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 md:px-3 md:py-1.5 rounded-lg bg-[#0F172A] border border-slate-700/80 text-slate-200">
                      <Clock className="w-3.5 h-3.5 text-[#10B981]" aria-hidden="true" />
                      <span>{t.techChip1}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 md:px-3 md:py-1.5 rounded-lg bg-[#0F172A] border border-slate-700/80 text-slate-200">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" aria-hidden="true" />
                      <span>{t.techChip2}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 md:px-3 md:py-1.5 rounded-lg bg-[#0F172A] border border-slate-700/80 text-slate-200">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#10B981]" aria-hidden="true" />
                      <span>{t.techChip3}</span>
                    </span>
                  </div>

                  <div className="pt-0.5 md:pt-1">
                    <button
                      type="button"
                      data-testid="landing-tech-apply-cta"
                      onClick={onOpenTechnicianApply}
                      className="cta-arrow-shift w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 md:px-6 md:py-3.5 rounded-xl bg-[#10B981] hover:bg-emerald-400 text-[#0B1528] text-sm font-bold shadow-lg shadow-emerald-950/30 active:scale-[0.98] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1528]"
                    >
                      <span>{t.techCta}</span>
                      <ArrowRight className="w-4 h-4 cta-arrow-icon" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-5">
                  <div className="rounded-2xl bg-[#0F172A] border border-slate-800 p-4 md:p-5 space-y-2 md:space-y-3">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                        {t.techCommissionsTitle}
                      </span>
                      <span className="text-xs tabular-nums font-semibold text-emerald-300">
                        {minCommissionPct}% – {maxCommissionPct}%
                      </span>
                    </div>

                    <div className="space-y-1.5 md:space-y-2">
                      {businessConfig.commissionTiers.map((rawTier) => {
                        const tier = getLocalizedCommissionTier(rawTier, language);
                        return (
                          <div
                            key={tier.id}
                            className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2 md:px-3.5 md:py-2.5 border ${
                              tier.id === 'elite'
                                ? 'bg-emerald-500/10 border-emerald-400/30'
                                : 'bg-slate-900/70 border-slate-800'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white">{tier.label}</p>
                              <p className="text-[11px] tabular-nums text-slate-300">
                                {tier.rangeLabel}
                              </p>
                            </div>
                            <span className="text-base font-extrabold font-display tabular-nums text-emerald-300 shrink-0">
                              {tier.commissionPercent}%
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <p className="text-[11px] text-slate-400 leading-snug md:leading-relaxed pt-0.5 md:pt-1">
                      {t.techFootPrefix}
                      {businessConfig.feeConfig.operationalCostUsd.toFixed(2)}
                      {t.techFootSuffix}
                    </p>
                  </div>
                </div>
              </div>
            </ScrollReveal>
          </div>
        </section>
      )}
    </>
  );
}
