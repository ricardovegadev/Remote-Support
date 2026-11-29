import { useEffect, useRef, useState } from 'react';

export interface UseScrollRevealOptions {
  /** Visibility ratio needed to trigger the reveal. Defaults to 0.08. */
  threshold?: number;
  /** Viewport margin for IntersectionObserver. Defaults to '-40px 0px -40px 0px'. */
  rootMargin?: string;
  /** When false (default), reveals bidirectionally on enter and resets on full exit. */
  once?: boolean;
  /** When true, marks visible immediately on mount without hiding on scroll exit. */
  immediate?: boolean;
}

const prefersReducedMotion = (): boolean => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
};

/**
 * Lightweight IntersectionObserver bidirectional scroll-reveal hook.
 * Defaults to `once: false` (`threshold: 0.08`, `rootMargin: '-40px 0px -40px 0px'`)
 * so sections animate smoothly on entry from above or below and reset once fully off-screen.
 * Falls back immediately to permanently visible when `prefers-reduced-motion: reduce` is active.
 */
export function useScrollReveal<T extends HTMLElement = HTMLDivElement>(
  options: UseScrollRevealOptions = {},
) {
  const {
    threshold = 0.08,
    rootMargin = '-40px 0px -40px 0px',
    once = false,
    immediate = false,
  } = options;

  const ref = useRef<T | null>(null);
  const [isVisible, setIsVisible] = useState<boolean>(() => {
    if (immediate) return true;
    if (typeof window === 'undefined') return true;
    if (prefersReducedMotion()) return true;
    if (typeof IntersectionObserver === 'undefined') return true;
    return false;
  });

  useEffect(() => {
    if (immediate || prefersReducedMotion() || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }

    const node = ref.current;
    if (!node) return;

    // Reveal immediately if already intersecting the initial viewport
    const rect = node.getBoundingClientRect();
    const viewHeight = window.innerHeight || document.documentElement.clientHeight;
    const initiallyVisible = rect.top < viewHeight - 40 && rect.bottom > 40;
    if (initiallyVisible) {
      setIsVisible(true);
      if (once) return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsVisible(true);
            if (once) {
              observer.unobserve(entry.target);
            }
          } else if (!once) {
            setIsVisible(false);
          }
        }
      },
      { threshold, rootMargin },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [threshold, rootMargin, once, immediate]);

  return { ref, isVisible } as const;
}
