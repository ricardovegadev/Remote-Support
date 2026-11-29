import type { ReactNode } from 'react';
import { useScrollReveal } from '../hooks/useScrollReveal';

interface ScrollRevealProps {
  children: ReactNode;
  className?: string;
  delayMs?: number;
  stagger?: 1 | 2 | 3 | 4;
  direction?: 'up' | 'left' | 'right' | 'scale';
  immediate?: boolean;
}

/**
 * Lightweight IntersectionObserver scroll-reveal wrapper powered by `useScrollReveal`.
 * Uses compositor-only `transform` and `opacity` transitions (`500ms`, `cubic-bezier(0.16, 1, 0.3, 1)`)
 * with immediate fallback when `prefers-reduced-motion: reduce` is enabled.
 */
export function ScrollReveal({
  children,
  className = '',
  delayMs = 0,
  stagger,
  direction = 'up',
  immediate = false,
}: ScrollRevealProps) {
  const { ref, isVisible } = useScrollReveal<HTMLDivElement>({ immediate });

  const staggerClass = stagger ? `stagger-${stagger}` : '';

  if (direction === 'up') {
    return (
      <div
        ref={ref}
        style={!stagger && delayMs > 0 ? { transitionDelay: `${delayMs}ms` } : undefined}
        className={`reveal-up ${isVisible ? 'is-visible' : ''} ${staggerClass} ${className}`.trim()}
      >
        {children}
      </div>
    );
  }

  const hiddenTransform =
    direction === 'left'
      ? '-translate-x-4'
      : direction === 'right'
      ? 'translate-x-4'
      : 'scale-[0.98]';

  return (
    <div
      ref={ref}
      style={!stagger && delayMs > 0 ? { transitionDelay: `${delayMs}ms` } : undefined}
      className={`transition-[opacity,transform] duration-500 ease-out-expo will-change-[opacity,transform] ${
        isVisible
          ? 'opacity-100 translate-x-0 translate-y-0 scale-100'
          : `opacity-0 ${hiddenTransform}`
      } ${staggerClass} ${className}`.trim()}
    >
      {children}
    </div>
  );
}
