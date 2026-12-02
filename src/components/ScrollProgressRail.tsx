import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useLanguage } from '../context/LanguageContext';

interface RailSection {
  id: string;
  label: { es: string; en: string };
}

const RAIL_SECTIONS: RailSection[] = [
  { id: 'hero', label: { es: 'Inicio', en: 'Home' } },
  { id: 'diagnostico', label: { es: 'Diagnóstico', en: 'Diagnosis' } },
  { id: 'como-funciona', label: { es: 'Cómo funciona', en: 'How it works' } },
  { id: 'servicios', label: { es: 'Soluciones', en: 'Solutions' } },
  { id: 'planes-empresas', label: { es: 'Planes', en: 'Pricing' } },
  { id: 'faq', label: { es: 'FAQ', en: 'FAQ' } },
];

interface ScrollProgressRailProps {
  containerRef: RefObject<HTMLDivElement | null>;
}

const DEFAULT_RATIOS = RAIL_SECTIONS.map((_, idx) =>
  RAIL_SECTIONS.length > 1 ? idx / (RAIL_SECTIONS.length - 1) : 0
);

/**
 * GPU-accelerated bidirectional vertical scroll progress rail for the public Client Portal landing page.
 * Updates line scale (`scaleY`) and luminous tip position at 60 fps via passive scroll + requestAnimationFrame.
 */
export function ScrollProgressRail({ containerRef }: ScrollProgressRailProps) {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const desktopTrackRef = useRef<HTMLDivElement | null>(null);
  const desktopFillRef = useRef<HTMLDivElement | null>(null);
  const desktopTipRef = useRef<HTMLDivElement | null>(null);

  const mobileTrackRef = useRef<HTMLDivElement | null>(null);
  const mobileFillRef = useRef<HTMLDivElement | null>(null);
  const mobileTipRef = useRef<HTMLDivElement | null>(null);

  const sectionRatiosRef = useRef<number[]>(DEFAULT_RATIOS);
  const [sectionRatios, setSectionRatios] = useState<number[]>(DEFAULT_RATIOS);
  const [reachedCount, setReachedCount] = useState<number>(1);
  const [activeIndex, setActiveIndex] = useState<number>(0);

  const measureSectionRatios = useCallback(() => {
    if (typeof window === 'undefined') return;
    const container = containerRef.current;
    if (!container) return;

    const containerRect = container.getBoundingClientRect();
    const containerTop = containerRect.top + window.scrollY;
    const totalScrollable = Math.max(1, container.offsetHeight - window.innerHeight);

    const nextRatios = RAIL_SECTIONS.map((sec, idx) => {
      if (idx === 0) return 0;
      const el = document.getElementById(sec.id);
      if (!el) return DEFAULT_RATIOS[idx];
      const elTop = el.getBoundingClientRect().top + window.scrollY;
      // Offset slightly so the node activates cleanly when the section enters the upper viewport
      const relativeOffset = Math.max(0, elTop - containerTop - window.innerHeight * 0.22);
      const clamped = Math.min(0.98, Math.max(0.04, relativeOffset / totalScrollable));
      return clamped;
    });

    // Enforce strictly ascending spacing so nodes never overlap visually
    const normalized: number[] = [];
    for (let i = 0; i < nextRatios.length; i += 1) {
      if (i === 0) {
        normalized.push(0);
      } else {
        const minPos = normalized[i - 1] + 0.08;
        const maxPos = 1 - (nextRatios.length - 1 - i) * 0.06;
        normalized.push(Math.min(maxPos, Math.max(minPos, nextRatios[i])));
      }
    }

    sectionRatiosRef.current = normalized;
    setSectionRatios((prev) =>
      prev.length === normalized.length &&
      prev.every((val, i) => Math.abs(val - normalized[i]) < 0.005)
        ? prev
        : normalized
    );
  }, [containerRef]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let rafId: number | null = null;
    let lastReached = -1;
    let lastActive = -1;

    const updateRail = () => {
      rafId = null;
      const container = containerRef.current;
      let progress = 0;

      if (container) {
        const rect = container.getBoundingClientRect();
        const totalScrollable = Math.max(1, container.offsetHeight - window.innerHeight);
        const scrolled = Math.min(totalScrollable, Math.max(0, -rect.top));
        progress = Math.min(1, Math.max(0, scrolled / totalScrollable));
      } else {
        const docScrollable = Math.max(
          1,
          document.documentElement.scrollHeight - window.innerHeight
        );
        progress = Math.min(1, Math.max(0, window.scrollY / docScrollable));
      }

      const scaleTransform = `scaleY(${progress.toFixed(4)})`;

      if (desktopFillRef.current) {
        desktopFillRef.current.style.transform = scaleTransform;
      }
      if (desktopTipRef.current && desktopTrackRef.current) {
        const trackHeight = desktopTrackRef.current.clientHeight;
        const tipY = progress * trackHeight;
        desktopTipRef.current.style.transform = `translate3d(-50%, ${tipY.toFixed(1)}px, 0)`;
        desktopTipRef.current.style.opacity = progress > 0.005 ? '1' : '0.85';
      }

      if (mobileFillRef.current) {
        mobileFillRef.current.style.transform = `scaleX(${progress.toFixed(4)})`;
      }
      if (mobileTipRef.current && mobileTrackRef.current) {
        const trackWidth = mobileTrackRef.current.clientWidth;
        const tipX = progress * trackWidth;
        mobileTipRef.current.style.transform = `translate3d(${tipX.toFixed(1)}px, -50%, 0)`;
        mobileTipRef.current.style.opacity = progress > 0.005 ? '1' : '0';
      }

      const ratios = sectionRatiosRef.current;
      let reached = 1;
      let currentIdx = 0;
      for (let i = 0; i < ratios.length; i += 1) {
        if (progress >= ratios[i] - 0.015) {
          reached = i + 1;
          currentIdx = i;
        }
      }

      if (reached !== lastReached) {
        lastReached = reached;
        setReachedCount(reached);
      }
      if (currentIdx !== lastActive) {
        lastActive = currentIdx;
        setActiveIndex(currentIdx);
      }
    };

    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateRail);
    };

    const handleResize = () => {
      measureSectionRatios();
      scheduleUpdate();
    };

    measureSectionRatios();
    updateRail();

    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        measureSectionRatios();
        scheduleUpdate();
      });
      resizeObserver.observe(containerRef.current);
    }

    return () => {
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', handleResize);
      resizeObserver?.disconnect();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [containerRef, measureSectionRatios]);

  const handleJumpToSection = (sectionId: string) => {
    const target = document.getElementById(sectionId);
    if (!target) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({
      behavior: prefersReduced ? 'auto' : 'smooth',
      block: 'start',
    });
  };

  return (
    <>
      {/* Wide Desktop (>= 1500px where real lateral margin exists outside max-w-7xl): Discreet left vertical progress rail */}
      <nav
        data-testid="scroll-progress-rail"
        aria-label={
          isEn
            ? 'Reading progress and section navigation'
            : 'Progreso de lectura y navegación por secciones'
        }
        className="hidden min-[1500px]:flex fixed left-4 xl:left-5 top-28 bottom-20 z-30 w-5 flex-col items-center pointer-events-none select-none"
      >
        <div
          ref={desktopTrackRef}
          className="relative w-[2px] h-full rounded-full bg-slate-300/80 dark:bg-[#243B63]"
        >
          {/* Active Bidirectional Gradient Fill */}
          <div
            ref={desktopFillRef}
            data-testid="scroll-progress-fill"
            aria-hidden="true"
            className="absolute inset-0 w-[2px] rounded-full bg-gradient-to-b from-[#2563EB] via-[#1D4ED8] to-[#10B981] origin-top will-change-transform"
            style={{ transform: 'scaleY(0)' }}
          />

          {/* Glowing 8px Luminous Tip Dot */}
          <div
            ref={desktopTipRef}
            data-testid="scroll-progress-tip"
            aria-hidden="true"
            className="absolute top-0 left-1/2 -mt-1 w-2 h-2 rounded-full bg-[#10B981] ring-2 ring-white dark:ring-[#060D1A] scroll-rail-tip-pulse will-change-transform"
            style={{ transform: 'translate3d(-50%, 0px, 0)' }}
          />

          {/* Interactive Section Nodes aligned along the rail */}
          {RAIL_SECTIONS.map((section, idx) => {
            const topPercent = `${(sectionRatios[idx] * 100).toFixed(2)}%`;
            const isReached = idx < reachedCount;
            const isCurrent = idx === activeIndex;
            const label = section.label[language];

            return (
              <button
                key={section.id}
                type="button"
                data-testid={`scroll-rail-node-${section.id}`}
                data-reached={isReached ? 'true' : 'false'}
                data-active={isCurrent ? 'true' : 'false'}
                onClick={() => handleJumpToSection(section.id)}
                aria-label={isEn ? `Go to ${label}` : `Ir a ${label}`}
                aria-current={isCurrent ? 'location' : undefined}
                style={{ top: topPercent }}
                className="group pointer-events-auto absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] cursor-pointer"
              >
                <span
                  className={`block rounded-full transition-all duration-200 ${
                    isCurrent
                      ? 'w-2.5 h-2.5 bg-[#2563EB] dark:bg-[#3B82F6] ring-4 ring-blue-100 dark:ring-[#2563EB]/30 shadow-xs'
                      : isReached
                      ? 'w-2 h-2 bg-[#10B981] ring-2 ring-white dark:ring-[#060D1A]'
                      : 'w-2 h-2 bg-slate-300 dark:bg-[#334E7A] ring-2 ring-white dark:ring-[#060D1A] group-hover:bg-[#2563EB]/70'
                  }`}
                />

                {/* Hover / Focus Tooltip Label */}
                <span className="pointer-events-none absolute left-full ml-2.5 px-2.5 py-1 rounded-lg bg-[#0B1528] dark:bg-[#132544] dark:border dark:border-[#2C4775] text-white text-[11px] font-semibold tracking-wide whitespace-nowrap opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-150 shadow-md">
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Mobile & Compact Tablet (< 1500px): Top horizontal 2px reading progress bar pinned at top-0 (static header) */}
      <div
        data-testid="scroll-progress-rail-mobile"
        aria-hidden="true"
        className="min-[1500px]:hidden fixed top-0 inset-x-0 z-30 h-[2px] pointer-events-none select-none"
      >
        <div
          ref={mobileTrackRef}
          className="relative w-full h-[2px] bg-slate-200/60 dark:bg-[#243B63]/60"
        >
          <div
            ref={mobileFillRef}
            className="absolute inset-0 h-[2px] bg-gradient-to-r from-[#2563EB] to-[#10B981] origin-left will-change-transform"
            style={{ transform: 'scaleX(0)' }}
          />
          <div
            ref={mobileTipRef}
            className="absolute top-1/2 left-0 -ml-0.5 w-1.5 h-1.5 rounded-full bg-[#10B981] ring-1 ring-white dark:ring-[#060D1A] will-change-transform"
            style={{ transform: 'translate3d(0px, -50%, 0)', opacity: 0 }}
          />
        </div>
      </div>
    </>
  );
}
