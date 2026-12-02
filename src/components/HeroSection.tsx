import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  HardDrive,
  Laptop,
  Mail,
  MessageSquare,
  MonitorCheck,
  Pause,
  Play,
  Printer,
  ShieldCheck,
  Sparkles,
  Star,
  Wifi,
  Zap,
} from 'lucide-react';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { PUBLIC_COPY } from '../i18n/publicPortalTranslations';
import type { IssueCategory } from '../types/support';
import { AssistantOrbIcon } from './AssistantOrbIcon';
import heroSpecialistMainImg from '../assets/images/hero_specialist_main.webp';
import heroRemoteSupportImg from '../assets/images/hero_remote_support_screens_1795192443338.webp';
import heroWindowsFixImg from '../assets/images/hero_windows_fix_screen_1795193579297.webp';
import heroCleanWorkstationImg from '../assets/images/hero_clean_workstation_1794958415031.webp';

interface HeroSectionProps {
  onStartDiagnostic: () => void;
  onHowItWorks?: () => void;
  onQuickStartSymptom?: (payload: {
    symptom: string;
    category?: IssueCategory;
  }) => void;
}

const SLIDE_ASSETS = [
  {
    id: 'warm-specialist',
    src: heroSpecialistMainImg,
    objectPosition: 'object-[60%_20%]',
  },
  {
    id: 'dual-monitor-support',
    src: heroRemoteSupportImg,
    objectPosition: 'object-center',
  },
  {
    id: 'windows-fix-live',
    src: heroWindowsFixImg,
    objectPosition: 'object-center',
  },
  {
    id: 'clean-workstation',
    src: heroCleanWorkstationImg,
    objectPosition: 'object-center',
  },
] as const;

const SHORTCUT_ICONS: Record<string, typeof Laptop> = {
  windows: Cpu,
  m365: Laptop,
  outlook: Mail,
  onedrive: HardDrive,
  teams: MessageSquare,
  'wifi-printer': Wifi,
};

const TRUST_INDICATOR_ICONS: Record<string, typeof ShieldCheck> = {
  'no-install': MonitorCheck,
  immediate: Zap,
  verified: BadgeCheck,
  'pay-if-solved': ShieldCheck,
};

type SimStage = 'user' | 'typing' | 'reply' | 'actions';

export function HeroSection({
  onStartDiagnostic,
  onHowItWorks,
  onQuickStartSymptom,
}: HeroSectionProps) {
  const { formatPrice } = useCurrency();
  const { language } = useLanguage();
  const t = PUBLIC_COPY[language].hero;
  const startingPrice = formatPrice(15);

  const heroSlides = SLIDE_ASSETS.map((asset, index) => ({
    ...asset,
    ...t.slides[index],
  }));
  const demoScenarios = t.demoScenarios;

  // 4-Slide Photo Carousel State (auto-advancing with pause on hover)
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [carouselPaused, setCarouselPaused] = useState(false);

  // Live Conversation Simulation State inside the Floating Demo Card
  const [scenarioIndex, setScenarioIndex] = useState(0);
  const [simStage, setSimStage] = useState<SimStage>('actions');
  const [demoPaused, setDemoPaused] = useState(false);
  const [cardTiltActive, setCardTiltActive] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const glareRef = useRef<HTMLDivElement | null>(null);
  const tiltRafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (tiltRafRef.current !== null) {
        window.cancelAnimationFrame(tiltRafRef.current);
      }
    };
  }, []);

  const handleCardPointerEnter = () => {
    setDemoPaused(true);
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!prefersReduced) {
      setCardTiltActive(true);
    }
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const rotateY = (relX - 0.5) * 12;
    const rotateX = (0.5 - relY) * 9;
    const glareX = Math.round(relX * 100);
    const glareY = Math.round(relY * 100);

    if (tiltRafRef.current !== null) {
      window.cancelAnimationFrame(tiltRafRef.current);
    }
    tiltRafRef.current = window.requestAnimationFrame(() => {
      if (cardRef.current) {
        cardRef.current.style.transform = `perspective(1100px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) translateY(-4px)`;
      }
      if (glareRef.current) {
        glareRef.current.style.opacity = '1';
        glareRef.current.style.background = `radial-gradient(280px circle at ${glareX}% ${glareY}%, rgba(37, 99, 235, 0.11), transparent 65%)`;
      }
      tiltRafRef.current = null;
    });
  };

  const handleCardPointerLeave = () => {
    setDemoPaused(false);
    setCardTiltActive(false);
    if (tiltRafRef.current !== null) {
      window.cancelAnimationFrame(tiltRafRef.current);
      tiltRafRef.current = null;
    }
    if (cardRef.current) {
      cardRef.current.style.transform = '';
    }
    if (glareRef.current) {
      glareRef.current.style.opacity = '0';
    }
  };

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (carouselPaused || prefersReduced) return;

    let timer: number | null = null;
    const startTimer = () => {
      if (timer !== null || (typeof document !== 'undefined' && document.hidden)) return;
      timer = window.setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        setActiveSlideIndex((prev) => (prev + 1) % SLIDE_ASSETS.length);
      }, 5500);
    };
    const stopTimer = () => {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };
    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopTimer();
      } else {
        startTimer();
      }
    };

    startTimer();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      stopTimer();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [carouselPaused]);

  // Progressive conversation simulation choreography (dev preview only)
  useEffect(() => {
    if (import.meta.env.PROD) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setSimStage('actions');
      return;
    }

    if (simStage === 'user') {
      const tmr = window.setTimeout(() => setSimStage('typing'), 750);
      return () => window.clearTimeout(tmr);
    }
    if (simStage === 'typing') {
      const tmr = window.setTimeout(() => setSimStage('reply'), 1250);
      return () => window.clearTimeout(tmr);
    }
    if (simStage === 'reply') {
      const tmr = window.setTimeout(() => setSimStage('actions'), 380);
      return () => window.clearTimeout(tmr);
    }
    if (demoPaused) return;
    const tmr = window.setTimeout(() => {
      setScenarioIndex((prev) => (prev + 1) % demoScenarios.length);
      setSimStage('user');
    }, 5800);
    return () => window.clearTimeout(tmr);
  }, [simStage, scenarioIndex, demoPaused, demoScenarios.length]);

  const activeSlide = heroSlides[activeSlideIndex];
  const activeScenario = demoScenarios[scenarioIndex];

  const handlePrevSlide = () => {
    setActiveSlideIndex((prev) => (prev - 1 + heroSlides.length) % heroSlides.length);
  };

  const handleNextSlide = () => {
    setActiveSlideIndex((prev) => (prev + 1) % heroSlides.length);
  };

  const handleSelectScenario = (index: number) => {
    setScenarioIndex(index);
    setSimStage('user');
  };

  const triggerSymptom = (symptom: string, category?: IssueCategory) => {
    if (onQuickStartSymptom) {
      onQuickStartSymptom({ symptom, category });
    } else {
      onStartDiagnostic();
    }
  };

  const handleScrollHowItWorks = () => {
    if (onHowItWorks) {
      onHowItWorks();
      return;
    }
    if (typeof document !== 'undefined') {
      const target = document.getElementById('como-funciona');
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  const orbState: 'idle' | 'thinking' | 'ready' =
    simStage === 'typing' ? 'thinking' : simStage === 'actions' ? 'ready' : 'idle';

  return (
    <section
      id="hero"
      aria-labelledby="hero-heading"
      className="relative overflow-x-clip bg-gradient-to-b from-[#F4F7FB] via-white to-[#F8FAFC] border-b border-slate-200/80"
    >
      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-2.5 pb-4 sm:pt-14 sm:pb-12 lg:pt-16 lg:pb-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 md:gap-8 lg:gap-12 items-start">
          {/* Left Column: Title, Subtitle & Floating Assistant Card */}
          <div className="lg:col-span-5 space-y-2 md:space-y-5">
            <p className="inline-flex items-center gap-2 text-[11px] md:text-xs font-semibold uppercase tracking-wider text-[#2563EB] animate-fade-up">
              <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t.eyebrow}</span>
            </p>

            <h1
              id="hero-heading"
              className="text-[28px] sm:text-5xl lg:text-[52px] font-bold tracking-tight text-[#0B192C] leading-[1.08] animate-fade-up stagger-1"
            >
              <span className="block">{t.titleLine1}</span>
              <span className="block text-[#2563EB]">{t.titleLine2}</span>
              <span className="block">{t.titleLine3}</span>
            </h1>

            <p className="text-sm sm:text-lg text-slate-600 max-w-xl leading-relaxed animate-fade-up stagger-2 text-justify sm:text-left hyphens-auto break-words">
              {t.subtitle}
            </p>

            {/* Interactive Live Conversation Demo Card (dev only; production renders real service summary) */}
            {import.meta.env.PROD ? (
              <div className="hidden md:flex flex-col justify-between gap-4 rounded-2xl bg-white border border-slate-200/90 shadow-lg shadow-slate-900/5 p-5 animate-fade-up stagger-3">
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <AssistantOrbIcon size="sm" state="ready" showOnlineBadge />
                    <div>
                      <p className="text-xs font-bold text-[#0B192C] leading-tight">
                        {t.assistantName}
                      </p>
                      <p className="text-[11px] font-medium text-emerald-700 leading-tight mt-0.5">
                        {t.prodCardSub}
                      </p>
                    </div>
                  </div>
                  <ul className="space-y-2 pt-2 border-t border-slate-100 text-xs text-slate-700">
                    {t.prodBullets.map((bullet) => (
                      <li key={bullet} className="flex items-start gap-2">
                        <CheckCircle2
                          className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={onStartDiagnostic}
                  className="cta-arrow-shift w-full px-3.5 py-2.5 rounded-xl bg-[#F8FAFC] hover:bg-blue-50/70 border border-slate-200 hover:border-[#2563EB] text-xs font-semibold text-[#0B192C] hover:text-[#1D4ED8] transition-all duration-150 flex items-center justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                >
                  <span>{t.prodCta}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#2563EB] shrink-0 cta-arrow-icon" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div
                onPointerEnter={handleCardPointerEnter}
                onPointerMove={handleCardPointerMove}
                onPointerLeave={handleCardPointerLeave}
                onFocusCapture={() => setDemoPaused(true)}
                onBlurCapture={() => setDemoPaused(false)}
                className="hidden md:block relative w-full p-1 pb-2 [perspective:1100px] animate-fade-up stagger-3"
              >
                <div
                  ref={cardRef}
                  data-testid="hero-assistant-card"
                  className={`relative overflow-hidden w-full min-h-[300px] bg-white rounded-2xl shadow-xl shadow-slate-900/10 border border-slate-200/90 p-4 flex flex-col justify-between gap-3 z-10 hover:shadow-2xl hover:border-blue-300/80 ${
                    cardTiltActive
                      ? 'transition-[transform,box-shadow,border-color] duration-75 ease-out'
                      : 'transition-[transform,box-shadow,border-color] duration-300 ease-out-expo'
                  }`}
                  style={{ transformStyle: 'preserve-3d' }}
                >
                  {/* Interactive Pointer Spotlight Glare */}
                  <div
                    ref={glareRef}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 transition-opacity duration-200"
                    style={{ opacity: 0 }}
                  />

                  {/* Card Header with Custom Animated Interactive Assistant Orb */}
                  <div className="relative z-10 flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AssistantOrbIcon
                        size="sm"
                        state={orbState}
                        showOnlineBadge
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold text-[#0B192C] leading-tight truncate">
                            {t.assistantName}
                          </p>
                          <span
                            data-testid="hero-demo-badge"
                            className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-bold uppercase tracking-wider shrink-0"
                          >
                            {t.demoBadge}
                          </span>
                        </div>
                        <p className="text-[11px] font-medium text-emerald-700 leading-tight mt-0.5 truncate">
                          {simStage === 'typing'
                            ? activeScenario.thinkingLabel
                            : t.demoPreviewLabel}
                        </p>
                      </div>
                    </div>

                    {/* Interactive Scenario Switcher Dots */}
                    <div
                      role="tablist"
                      aria-label={t.demoTabsAria}
                      className="flex items-center gap-0.5 shrink-0"
                    >
                      {demoScenarios.map((sc, idx) => (
                        <button
                          key={sc.id}
                          type="button"
                          role="tab"
                          aria-selected={idx === scenarioIndex}
                          aria-label={`${t.demoSimulatePrefix} ${sc.shortLabel}`}
                          title={sc.shortLabel}
                          onClick={() => handleSelectScenario(idx)}
                          className="inline-flex items-center justify-center min-w-6 min-h-6 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                        >
                          <span
                            className={`block h-1.5 rounded-full transition-all duration-300 ${
                              idx === scenarioIndex
                                ? 'w-4 bg-[#2563EB]'
                                : 'w-1.5 bg-slate-300 hover:bg-slate-400'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Live Animated Conversation Simulation Body */}
                  <div
                    key={`${language}-${activeScenario.id}`}
                    className="space-y-2.5 flex-1 flex flex-col justify-center py-1"
                  >
                    <div className="flex justify-end animate-chat-pop">
                      <div className="max-w-[92%] rounded-2xl rounded-tr-sm bg-[#2563EB] text-white px-3 py-2 text-xs leading-relaxed shadow-xs">
                        {activeScenario.userMessage}
                      </div>
                    </div>

                    {simStage === 'typing' && (
                      <div
                        data-testid="hero-demo-typing"
                        className="flex justify-start animate-chat-pop"
                      >
                        <div className="rounded-2xl rounded-tl-sm bg-[#F1F5F9] border border-slate-200/70 px-3.5 py-2.5 inline-flex items-center gap-1.5">
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-[#2563EB] animate-typing-dot"
                            style={{ animationDelay: '0ms' }}
                          />
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-[#2563EB] animate-typing-dot"
                            style={{ animationDelay: '160ms' }}
                          />
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-[#2563EB] animate-typing-dot"
                            style={{ animationDelay: '320ms' }}
                          />
                        </div>
                      </div>
                    )}

                    {(simStage === 'reply' || simStage === 'actions') && (
                      <div className="flex justify-start animate-chat-pop">
                        <div className="max-w-[96%] rounded-2xl rounded-tl-sm bg-[#F1F5F9] text-[#0B192C] px-3 py-2 text-xs leading-relaxed border border-slate-200/60">
                          {activeScenario.assistantReply}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Step 4: Clickable 1-Click Quick-Reply Buttons */}
                  <div
                    className={`pt-1 space-y-1.5 transition-all duration-300 ${
                      simStage === 'actions'
                        ? 'opacity-100 translate-y-0'
                        : 'opacity-40 translate-y-1'
                    }`}
                  >
                    <div className="grid grid-cols-2 gap-1.5">
                      {activeScenario.replies.map((reply) => (
                        <button
                          key={reply.testId}
                          type="button"
                          data-testid={reply.testId}
                          onClick={() =>
                            triggerSymptom(reply.symptom, activeScenario.category)
                          }
                          className="px-2.5 py-2 rounded-xl bg-white hover:bg-blue-50 border border-slate-200 hover:border-[#2563EB] active:scale-[0.98] text-[11px] font-semibold text-[#0B192C] hover:text-[#1D4ED8] transition-all duration-150 text-center truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                        >
                          {reply.label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      data-testid="hero-chat-reply-custom"
                      onClick={onStartDiagnostic}
                      className="cta-arrow-shift w-full px-3 py-2 rounded-xl bg-slate-50 hover:bg-blue-50/70 border border-dashed border-slate-300 hover:border-[#2563EB] active:scale-[0.98] text-[11px] font-medium text-slate-600 hover:text-[#1D4ED8] transition-all duration-150 flex items-center justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                    >
                      <span>{t.demoWriteOwn}</span>
                      <ArrowRight
                        className="w-3.5 h-3.5 text-[#2563EB] shrink-0 cta-arrow-icon"
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right Column: 4-Slide Photo Carousel */}
          <div className="lg:col-span-7 relative animate-fade-up stagger-2">
            <div
              className="relative"
              onMouseEnter={() => setCarouselPaused(true)}
              onMouseLeave={() => setCarouselPaused(false)}
            >
              <div
                data-testid="hero-carousel"
                aria-roledescription="carousel"
                aria-label={t.carouselAria}
                className="relative rounded-2xl md:rounded-3xl overflow-hidden shadow-lg md:shadow-2xl shadow-slate-900/10 border border-slate-200/90 bg-slate-100 aspect-[16/10] sm:aspect-[4/3]"
              >
                {heroSlides.map((slide, index) => {
                  const isActive = index === activeSlideIndex;
                  const isNext = index === (activeSlideIndex + 1) % heroSlides.length;
                  if (!isActive && !isNext) return null;
                  return (
                    <img
                      key={slide.id}
                      src={slide.src}
                      alt={slide.alt}
                      width={1200}
                      height={900}
                      loading={index === 0 ? 'eager' : 'lazy'}
                      decoding="async"
                      fetchPriority={index === 0 ? 'high' : 'low'}
                      referrerPolicy="no-referrer"
                      aria-hidden={!isActive}
                      className={`absolute inset-0 w-full h-full object-cover ${slide.objectPosition} transition-opacity duration-700 ease-out-expo ${
                        isActive
                          ? 'opacity-100 z-[1] animate-ken-burns'
                          : 'opacity-0 z-0 pointer-events-none'
                      }`}
                    />
                  );
                })}

                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-32 z-[2] bg-gradient-to-t from-slate-950/45 via-slate-900/10 to-transparent"
                />

                {/* Previous / Next Carousel Controls */}
                <div className="absolute top-3.5 left-3.5 z-[4] flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="hero-carousel-prev"
                    onClick={handlePrevSlide}
                    aria-label={t.carouselPrevAria}
                    className="w-8 h-8 rounded-full bg-slate-950/55 hover:bg-slate-950/80 backdrop-blur-md text-white border border-white/20 flex items-center justify-center transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-testid="hero-carousel-next"
                    onClick={handleNextSlide}
                    aria-label={t.carouselNextAria}
                    className="w-8 h-8 rounded-full bg-slate-950/55 hover:bg-slate-950/80 backdrop-blur-md text-white border border-white/20 flex items-center justify-center transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                {/* Bottom-Left Trust Mini-Card synced with active slide */}
                <div className="hidden sm:flex items-center gap-2.5 absolute bottom-4 left-4 z-[4] max-w-[310px] rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-lg shadow-slate-900/10 px-3.5 py-2.5">
                  <span className="w-8 h-8 rounded-xl bg-blue-50 border border-blue-100 text-[#2563EB] flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div key={`${language}-${activeSlide.id}`} className="min-w-0 animate-chat-pop">
                    <p className="text-[11px] font-bold text-[#0B192C] leading-tight">
                      {activeSlide.statusTitle}
                    </p>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 mt-0.5 flex items-center gap-1 whitespace-nowrap">
                      <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{activeSlide.statusSub}</span>
                    </p>
                  </div>
                </div>

                {/* Carousel Progress Capsule Dots */}
                <div
                  role="tablist"
                  aria-label={t.carouselDotsAria}
                  className="absolute bottom-3.5 right-3.5 z-[4] flex items-center gap-1 rounded-full bg-slate-950/65 backdrop-blur-md border border-white/20 px-2 py-1 scale-[0.8] sm:scale-100 origin-bottom-right"
                >
                  <button
                    type="button"
                    aria-label={carouselPaused ? t.carouselResumeAria : t.carouselPauseAria}
                    onClick={() => setCarouselPaused((prev) => !prev)}
                    className="inline-flex items-center justify-center w-7 h-7 rounded-full text-white/90 hover:text-white hover:bg-white/15 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    {carouselPaused ? (
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                  {heroSlides.map((slide, idx) => {
                    const isCurrent = idx === activeSlideIndex;
                    return (
                      <button
                        key={slide.id}
                        type="button"
                        role="tab"
                        aria-selected={isCurrent}
                        aria-label={t.carouselSceneAria(idx + 1, heroSlides.length)}
                        onClick={() => setActiveSlideIndex(idx)}
                        className="inline-flex items-center justify-center min-w-7 min-h-7 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                      >
                        <span
                          className={`block h-1.5 rounded-full transition-all duration-300 ${
                            isCurrent
                              ? 'w-5 bg-[#2563EB] md:bg-[#10B981]'
                              : 'w-1.5 bg-white/60 hover:bg-white/90'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Primary & Secondary CTAs + Micro-guarantees directly below the carousel */}
            <div className="mt-3 md:mt-6 space-y-2.5 md:space-y-3.5 animate-fade-up stagger-3">
              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 md:gap-3">
                <button
                  type="button"
                  data-testid="hero-start-diagnostic"
                  onClick={onStartDiagnostic}
                  className="cta-arrow-shift w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white px-5 py-2.5 md:px-6 md:py-3.5 rounded-xl text-sm sm:text-base font-semibold shadow-md shadow-blue-600/20 hover:shadow-xl hover:shadow-blue-600/25 hover:-translate-y-0.5 active:scale-[0.98] transition-all duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#2563EB]"
                >
                  <span>{t.ctaPrimary}</span>
                  <ArrowRight
                    className="w-4 h-4 shrink-0 cta-arrow-icon"
                    aria-hidden="true"
                  />
                </button>

                <button
                  type="button"
                  onClick={handleScrollHowItWorks}
                  className="group w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 bg-white hover:bg-slate-50 text-[#0B192C] border border-slate-300 md:border-slate-200 hover:border-slate-300 px-5 py-2.5 md:py-3.5 rounded-xl text-sm sm:text-base font-semibold shadow-xs hover:-translate-y-0.5 active:scale-[0.98] transition-all duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-slate-400"
                >
                  <span>{t.ctaSecondary}</span>
                  <ArrowDown
                    className="w-4 h-4 text-slate-500 shrink-0 transition-transform duration-150 group-hover:translate-y-0.5"
                    aria-hidden="true"
                  />
                </button>
              </div>

              {/* Mobile (<768px): Compact Rating Strip + 2x2 Trust Indicators Grid */}
              <div
                data-testid="hero-mobile-trust-block"
                className="md:hidden mt-2.5 rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden"
              >
                {/* Integrated Rating / Social Proof Bar */}
                <div
                  aria-label={t.mobileRatingAria}
                  className="px-3 py-2 bg-gradient-to-r from-blue-50/80 via-[#F8FAFC] to-emerald-50/70 border-b border-slate-200/80 flex items-center justify-between gap-2"
                >
                  <div className="inline-flex items-center gap-1.5 shrink-0">
                    <span className="inline-flex items-center gap-0.5 text-amber-500" aria-hidden="true">
                      <Star className="w-3 h-3 fill-amber-500" />
                      <Star className="w-3 h-3 fill-amber-500" />
                      <Star className="w-3 h-3 fill-amber-500" />
                      <Star className="w-3 h-3 fill-amber-500" />
                      <Star className="w-3 h-3 fill-amber-500" />
                    </span>
                    <span className="font-mono tabular-nums text-xs font-bold text-[#0B1528]">
                      {t.mobileRatingScore}
                    </span>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-700 truncate">
                    {t.mobileRatingSummary}
                  </span>
                </div>

                {/* 4 Trust Indicators in Compact 2x2 Grid */}
                <ul className="grid grid-cols-2 gap-2 p-2.5 bg-white">
                  {t.trustIndicators.map((item, idx) => {
                    const TrustIcon = TRUST_INDICATOR_ICONS[item.id] ?? ShieldCheck;
                    const itemAccent =
                      idx === 0
                        ? 'bg-blue-50/70 border-blue-200/70 text-[#2563EB]'
                        : idx === 1
                        ? 'bg-amber-50/70 border-amber-200/70 text-amber-700'
                        : idx === 2
                        ? 'bg-indigo-50/70 border-indigo-200/70 text-indigo-700'
                        : 'bg-emerald-50/70 border-emerald-200/70 text-emerald-700';
                    return (
                      <li
                        key={item.id}
                        className="px-2 py-2 rounded-xl border border-slate-200/80 bg-[#F8FAFC]/70 flex items-center gap-2 min-w-0"
                      >
                        <span
                          className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 ${itemAccent}`}
                        >
                          <TrustIcon className="w-3.5 h-3.5" aria-hidden="true" />
                        </span>
                        <span className="text-[11px] font-semibold text-[#0B1528] leading-tight">
                          {item.label}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* Desktop (>=768px): Unchanged Social Proof Strip */}
              <div className="hidden md:flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center justify-center gap-2 bg-white/95 border border-slate-200/90 shadow-md rounded-xl px-3.5 py-2 text-xs font-semibold text-[#0B1528]">
                  <span>{t.socialProofStrip}</span>
                </span>
              </div>
            </div>

            {/* Bottom Strip: Daily Application Shortcuts Bar */}
            <div className="mt-3 md:mt-6 pt-2.5 md:pt-5 border-t border-slate-200/80 flex flex-col items-start gap-2 md:gap-3.5 animate-fade-up stagger-4 w-full">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">
                <Printer className="w-3.5 h-3.5 text-slate-400 hidden sm:block" aria-hidden="true" />
                <span>{t.dailyHelpTitle}</span>
              </div>

              <div
                role="group"
                aria-label={t.dailyHelpAria}
                className="w-full flex flex-nowrap items-center gap-1.5 overflow-x-auto scrollbar-transparent pb-0.5"
              >
                {t.dailyShortcuts.map((item) => {
                  const Icon = SHORTCUT_ICONS[item.key] ?? Laptop;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => triggerSymptom(item.symptom, item.category)}
                      className="inline-flex items-center gap-1.5 bg-white hover:bg-blue-50/80 border border-slate-300/85 md:border-slate-200/90 hover:border-[#2563EB] active:scale-[0.98] text-slate-700 hover:text-[#1D4ED8] hover:-translate-y-0.5 px-2.5 py-1.5 md:py-2 rounded-xl text-[11px] xl:text-xs font-medium shadow-xs transition-all duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                    >
                      <Icon className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
