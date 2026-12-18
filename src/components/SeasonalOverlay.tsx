import React, { useEffect, useMemo, useState } from 'react';
import {
  SeasonalThemeId,
  isSeasonalFocusPaused,
  subscribeSeasonalFocusPause,
} from '../utils/seasonalTheme';

interface SeasonalOverlayProps {
  themeId: SeasonalThemeId;
  enabled: boolean;
  /** External pause flag (e.g., when printing or inside focus modal) */
  paused?: boolean;
}

interface ParticleSpec {
  id: number;
  leftPct: number;
  sizePx: number;
  opacity: number;
  durationSec: number;
  delaySec: number;
  swayPx: number;
  spinDeg: number;
  variant: number;
}

/** Deterministic pseudo-random generator (zero layout jitter across renders) */
function seededFraction(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function buildParticles(themeId: SeasonalThemeId, count: number): ParticleSpec[] {
  const list: ParticleSpec[] = [];
  for (let i = 0; i < count; i++) {
    const r1 = seededFraction(i * 11 + 1);
    const r2 = seededFraction(i * 17 + 3);
    const r3 = seededFraction(i * 23 + 5);
    const r4 = seededFraction(i * 29 + 7);
    const r5 = seededFraction(i * 37 + 9);

    // Distribute horizontally across 3%..97% with gentle organic jitter
    const bucketWidth = 94 / Math.max(1, count);
    const leftPct = Number((3 + i * bucketWidth + (r1 - 0.5) * bucketWidth * 0.7).toFixed(2));

    if (themeId === 'winter_snow') {
      const durationSec = Number((11 + r3 * 9).toFixed(2));
      list.push({
        id: i,
        leftPct,
        sizePx: Math.round(10 + r2 * 11),
        opacity: Number((0.46 + r4 * 0.24).toFixed(2)), // 0.46 - 0.70
        durationSec,
        delaySec: Number((-r5 * durationSec).toFixed(2)),
        swayPx: Math.round((r1 > 0.5 ? 1 : -1) * (16 + r4 * 26)),
        spinDeg: Math.round((r2 > 0.5 ? 1 : -1) * (120 + r5 * 180)),
        variant: i % 3,
      });
    } else if (themeId === 'new_year') {
      const durationSec = Number((9 + r3 * 7).toFixed(2));
      list.push({
        id: i,
        leftPct,
        sizePx: Math.round(9 + r2 * 10),
        opacity: Number((0.42 + r4 * 0.28).toFixed(2)),
        durationSec,
        delaySec: Number((-r5 * durationSec).toFixed(2)),
        swayPx: Math.round((r1 > 0.5 ? 1 : -1) * (10 + r4 * 18)),
        spinDeg: Math.round((r2 > 0.5 ? 1 : -1) * (45 + r5 * 90)),
        variant: i % 3,
      });
    } else if (themeId === 'thingyan') {
      const durationSec = Number((10 + r3 * 8).toFixed(2));
      list.push({
        id: i,
        leftPct,
        sizePx: Math.round(11 + r2 * 10),
        opacity: Number((0.5 + r4 * 0.25).toFixed(2)),
        durationSec,
        delaySec: Number((-r5 * durationSec).toFixed(2)),
        swayPx: Math.round((r1 > 0.5 ? 1 : -1) * (20 + r4 * 32)),
        spinDeg: Math.round((r2 > 0.5 ? 1 : -1) * (180 + r5 * 220)),
        variant: i % 3,
      });
    } else {
      // lantern_festival: fewer, slower, serene rising warm paper lanterns
      const durationSec = Number((16 + r3 * 12).toFixed(2));
      list.push({
        id: i,
        leftPct,
        sizePx: Math.round(18 + r2 * 14),
        opacity: Number((0.36 + r4 * 0.24).toFixed(2)),
        durationSec,
        delaySec: Number((-r5 * durationSec).toFixed(2)),
        swayPx: Math.round((r1 > 0.5 ? 1 : -1) * (14 + r4 * 22)),
        spinDeg: Math.round((r2 > 0.5 ? 1 : -1) * (4 + r5 * 6)),
        variant: i % 2,
      });
    }
  }
  return list;
}

const SnowflakeSvg: React.FC<{ variant: number }> = ({ variant }) => {
  if (variant === 0) {
    return (
      <svg viewBox="0 0 24 24" className="w-full h-full" fill="none" aria-hidden="true">
        <path
          d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M19.07 4.93L4.93 19.07"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <circle cx="12" cy="12" r="2.2" fill="currentColor" opacity="0.85" />
      </svg>
    );
  }
  if (variant === 1) {
    return (
      <svg viewBox="0 0 24 24" className="w-full h-full" fill="none" aria-hidden="true">
        <path
          d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M10 5l2 2 2-2M10 19l2-2 2 2"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" className="w-full h-full" aria-hidden="true">
      <circle cx="8" cy="8" r="4.5" fill="currentColor" opacity="0.9" />
      <circle cx="8" cy="8" r="6.8" fill="currentColor" opacity="0.22" />
    </svg>
  );
};

const SparkleSvg: React.FC<{ variant: number }> = ({ variant }) => {
  if (variant === 0) {
    return (
      <svg viewBox="0 0 24 24" className="w-full h-full" aria-hidden="true">
        <path
          d="M12 1.5L14.3 9.7L22.5 12L14.3 14.3L12 22.5L9.7 14.3L1.5 12L9.7 9.7L12 1.5Z"
          fill="currentColor"
        />
      </svg>
    );
  }
  if (variant === 1) {
    return (
      <svg viewBox="0 0 24 24" className="w-full h-full" aria-hidden="true">
        <path
          d="M12 3L13.7 10.3L21 12L13.7 13.7L12 21L10.3 13.7L3 12L10.3 10.3L12 3Z"
          fill="currentColor"
          opacity="0.85"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" className="w-full h-full" aria-hidden="true">
      <circle cx="8" cy="8" r="3.5" fill="currentColor" />
      <circle cx="8" cy="8" r="6.5" fill="currentColor" opacity="0.22" />
    </svg>
  );
};

const PadaukPetalSvg: React.FC<{ variant: number }> = ({ variant }) => {
  if (variant === 0) {
    // Graceful Padauk golden flower petal
    return (
      <svg viewBox="0 0 24 24" className="w-full h-full" aria-hidden="true">
        <path
          d="M12 2C16.8 5.2 19.5 10.6 17.5 16C15.9 20.1 12 22 12 22C12 22 8.1 20.1 6.5 16C4.5 10.6 7.2 5.2 12 2Z"
          fill="currentColor"
        />
        <path
          d="M12 5.5C12.7 9.5 12.6 14.5 12 19"
          stroke="#fef08a"
          strokeWidth="1.1"
          strokeLinecap="round"
          opacity="0.7"
        />
      </svg>
    );
  }
  if (variant === 1) {
    // Delicate 5-petal mini Padauk blossom
    return (
      <svg viewBox="0 0 24 24" className="w-full h-full" aria-hidden="true">
        <circle cx="12" cy="6.5" r="3.8" fill="currentColor" />
        <circle cx="17.2" cy="10.3" r="3.8" fill="currentColor" />
        <circle cx="15.2" cy="16.4" r="3.8" fill="currentColor" />
        <circle cx="8.8" cy="16.4" r="3.8" fill="currentColor" />
        <circle cx="6.8" cy="10.3" r="3.8" fill="currentColor" />
        <circle cx="12" cy="12" r="2.6" fill="#d97706" opacity="0.85" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="w-full h-full" aria-hidden="true">
      <path
        d="M13.5 3C18 6.5 18.8 13.4 14.4 18.5C11.4 21.8 7 20.5 6.2 16.3C5.3 11.4 8.5 6.2 13.5 3Z"
        fill="currentColor"
      />
    </svg>
  );
};

const PaperLanternSvg: React.FC<{ variant: number }> = ({ variant }) => (
  <svg viewBox="0 0 28 36" className="w-full h-full" aria-hidden="true">
    {/* Soft ambient warm glow halo */}
    <ellipse cx="14" cy="16" rx="12" ry="13" fill="#fbbf24" opacity="0.22" />
    {/* Lantern dome body */}
    <path
      d="M7 10C7 5.5 10.1 3 14 3C17.9 3 21 5.5 21 10L19.2 24.5C19 25.8 17.8 26.8 16.4 26.8H11.6C10.2 26.8 9 25.8 8.8 24.5L7 10Z"
      fill={variant === 0 ? '#f59e0b' : '#fb923c'}
      opacity="0.85"
    />
    {/* Warm glowing core */}
    <ellipse cx="14" cy="17" rx="4.5" ry="6.2" fill="#fef3c7" opacity="0.88" />
    {/* Bottom rim & subtle flame */}
    <rect x="10.2" y="26.5" width="7.6" height="1.8" rx="0.9" fill="#92400e" opacity="0.7" />
    <circle cx="14" cy="23.2" r="1.8" fill="#ffffff" opacity="0.92" />
  </svg>
);

export const SeasonalOverlay: React.FC<SeasonalOverlayProps> = ({
  themeId,
  enabled,
  paused = false,
}) => {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );
  const [focusPaused, setFocusPaused] = useState<boolean>(() => isSeasonalFocusPaused());
  const [isPrinting, setIsPrinting] = useState<boolean>(false);
  const [isTabHidden, setIsTabHidden] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const mqDesktop = window.matchMedia('(min-width: 768px)');
    const mqMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    const onDesktopChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    const onMotionChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);

    setIsDesktop(mqDesktop.matches);
    setPrefersReducedMotion(mqMotion.matches);

    mqDesktop.addEventListener?.('change', onDesktopChange);
    mqMotion.addEventListener?.('change', onMotionChange);

    const onBeforePrint = () => setIsPrinting(true);
    const onAfterPrint = () => setIsPrinting(false);
    const onVisibility = () => setIsTabHidden(document.visibilityState === 'hidden');

    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    document.addEventListener('visibilitychange', onVisibility);

    const unsubscribeFocus = subscribeSeasonalFocusPause(setFocusPaused);

    return () => {
      mqDesktop.removeEventListener?.('change', onDesktopChange);
      mqMotion.removeEventListener?.('change', onMotionChange);
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
      document.removeEventListener('visibilitychange', onVisibility);
      unsubscribeFocus();
    };
  }, []);

  // Viewport-scaled particle budget: max 14-18 mobile, 24-30 desktop
  const particleCount = useMemo(() => {
    if (themeId === 'default') return 0;
    if (themeId === 'lantern_festival') {
      return isDesktop ? 24 : 14;
    }
    return isDesktop ? 28 : 16;
  }, [themeId, isDesktop]);

  const particles = useMemo(
    () => (particleCount > 0 ? buildParticles(themeId, particleCount) : []),
    [themeId, particleCount]
  );

  if (
    themeId === 'default' ||
    !enabled ||
    paused ||
    focusPaused ||
    isPrinting ||
    prefersReducedMotion
  ) {
    return null;
  }

  const isRising = themeId === 'new_year' || themeId === 'lantern_festival';

  return (
    <div
      aria-hidden="true"
      className={`seasonal-overlay-root pointer-events-none fixed inset-0 overflow-hidden z-[35] select-none print:hidden ${
        isTabHidden ? 'seasonal-paused' : ''
      }`}
    >
      {particles.map((p) => {
        const colorClass =
          themeId === 'winter_snow'
            ? p.variant === 0
              ? 'text-sky-400/90 dark:text-sky-100/90'
              : p.variant === 1
              ? 'text-sky-300/95 dark:text-white/90'
              : 'text-blue-300/85 dark:text-sky-200/85'
            : themeId === 'new_year'
            ? p.variant === 0
              ? 'text-amber-400 dark:text-amber-300'
              : p.variant === 1
              ? 'text-yellow-500/90 dark:text-amber-200'
              : 'text-amber-500/80 dark:text-yellow-200'
            : themeId === 'thingyan'
            ? p.variant === 0
              ? 'text-yellow-400 dark:text-yellow-300'
              : p.variant === 1
              ? 'text-amber-400 dark:text-amber-300'
              : 'text-yellow-500/90 dark:text-yellow-200'
            : 'text-amber-400';

        const animClass = isRising
          ? themeId === 'lantern_festival'
            ? 'seasonal-particle-rise-lantern'
            : 'seasonal-particle-rise-sparkle'
          : 'seasonal-particle-fall';

        return (
          <span
            key={`${themeId}-${p.id}`}
            className={`seasonal-particle ${animClass} ${colorClass}`}
            style={
              {
                left: `${p.leftPct}%`,
                width: `${p.sizePx}px`,
                height:
                  themeId === 'lantern_festival'
                    ? `${Math.round(p.sizePx * 1.28)}px`
                    : `${p.sizePx}px`,
                '--sp-opacity': p.opacity,
                '--sp-duration': `${p.durationSec}s`,
                '--sp-delay': `${p.delaySec}s`,
                '--sp-sway': `${p.swayPx}px`,
                '--sp-spin': `${p.spinDeg}deg`,
              } as React.CSSProperties
            }
          >
            {themeId === 'winter_snow' && <SnowflakeSvg variant={p.variant} />}
            {themeId === 'new_year' && <SparkleSvg variant={p.variant} />}
            {themeId === 'thingyan' && <PadaukPetalSvg variant={p.variant} />}
            {themeId === 'lantern_festival' && <PaperLanternSvg variant={p.variant} />}
          </span>
        );
      })}
    </div>
  );
};
