import React, { useEffect, useRef, useState } from 'react';
import {
  SeasonalThemeId,
  isSeasonalFocusPaused,
  subscribeSeasonalFocusPause,
} from '../utils/seasonalTheme';

interface SeasonalCanvasOverlayProps {
  themeId: SeasonalThemeId;
  enabled: boolean;
  /** External pause override if desired */
  paused?: boolean;
}

type DepthLayer = 0 | 1 | 2; // 0 = far background bokeh, 1 = midground, 2 = rare foreground

interface CanvasParticle {
  x: number;
  y: number;
  layer: DepthLayer;
  size: number;
  speedY: number;
  driftX: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  rotation: number;
  spin: number;
  tiltPhase: number;
  tiltSpeed: number;
  opacity: number;
  variant: number; // 0, 1, 2 for visual variety
  hueTone: number;
}

function createParticle(
  themeId: SeasonalThemeId,
  width: number,
  height: number,
  randomY: boolean
): CanvasParticle {
  const layerRoll = Math.random();
  const layer: DepthLayer = layerRoll < 0.42 ? 0 : layerRoll < 0.84 ? 1 : 2;
  const x = Math.random() * width;

  if (themeId === 'winter_snow') {
    const size =
      layer === 0
        ? 2.2 + Math.random() * 2.4
        : layer === 1
        ? 4.2 + Math.random() * 3.2
        : 7.0 + Math.random() * 4.0;
    const speedY =
      layer === 0
        ? 14 + Math.random() * 10
        : layer === 1
        ? 24 + Math.random() * 14
        : 36 + Math.random() * 16;
    const opacity =
      layer === 0
        ? 0.35 + Math.random() * 0.14
        : layer === 1
        ? 0.50 + Math.random() * 0.16
        : 0.62 + Math.random() * 0.13; // stays within 0.35 - 0.75

    return {
      x,
      y: randomY ? Math.random() * height : -size * 2 - Math.random() * 40,
      layer,
      size,
      speedY,
      driftX: (Math.random() - 0.35) * 8,
      swayAmp: 12 + Math.random() * 24,
      swayFreq: 0.35 + Math.random() * 0.55,
      phase: Math.random() * Math.PI * 2,
      rotation: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.9,
      tiltPhase: 0,
      tiltSpeed: 0,
      opacity,
      variant: layer === 2 ? 1 : Math.random() > 0.45 ? 1 : 0, // 0 = soft flake, 1 = crystal
      hueTone: Math.random(),
    };
  }

  if (themeId === 'new_year') {
    const isBokeh = layer === 0;
    const size = isBokeh
      ? 9 + Math.random() * 14
      : layer === 1
      ? 3.2 + Math.random() * 3.0
      : 5.5 + Math.random() * 3.5;
    const speedY = -(
      layer === 0
        ? 10 + Math.random() * 8
        : layer === 1
        ? 20 + Math.random() * 14
        : 30 + Math.random() * 16
    );
    const opacity = isBokeh
      ? 0.12 + Math.random() * 0.14
      : 0.42 + Math.random() * 0.32;

    return {
      x,
      y: randomY ? Math.random() * height : height + size * 2 + Math.random() * 40,
      layer,
      size,
      speedY,
      driftX: (Math.random() - 0.5) * 5,
      swayAmp: 8 + Math.random() * 16,
      swayFreq: 0.45 + Math.random() * 0.6,
      phase: Math.random() * Math.PI * 2,
      rotation: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.5,
      tiltPhase: Math.random() * Math.PI * 2,
      tiltSpeed: 1.5 + Math.random() * 2.2,
      opacity,
      variant: isBokeh ? 0 : 1, // 0 = champagne bokeh orb, 1 = 4-pt sparkle
      hueTone: Math.random(),
    };
  }

  if (themeId === 'thingyan') {
    const isMist = layer === 0 && Math.random() < 0.45;
    const size = isMist
      ? 3.5 + Math.random() * 4.5
      : layer === 0
      ? 4.5 + Math.random() * 2.5
      : layer === 1
      ? 6.5 + Math.random() * 3.5
      : 9.0 + Math.random() * 4.0;
    const speedY = isMist
      ? 14 + Math.random() * 12
      : layer === 0
      ? 18 + Math.random() * 10
      : layer === 1
      ? 26 + Math.random() * 14
      : 35 + Math.random() * 16;

    return {
      x,
      y: randomY ? Math.random() * height : -size * 2 - Math.random() * 40,
      layer,
      size,
      speedY,
      driftX: 4 + Math.random() * 10,
      swayAmp: 18 + Math.random() * 26,
      swayFreq: 0.5 + Math.random() * 0.65,
      phase: Math.random() * Math.PI * 2,
      rotation: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 1.4,
      tiltPhase: Math.random() * Math.PI * 2,
      tiltSpeed: 1.6 + Math.random() * 2.0, // 3D petal flip aerodynamics
      opacity: isMist ? 0.26 + Math.random() * 0.2 : 0.48 + Math.random() * 0.26,
      variant: isMist ? 2 : Math.random() > 0.72 ? 1 : 0, // 0 = Padauk petal, 1 = mini blossom, 2 = water mist glint
      hueTone: Math.random(),
    };
  }

  // lantern_festival (Thadingyut & Tazaungdaing)
  const isEmber = Math.random() < 0.58;
  const size = isEmber
    ? 1.8 + Math.random() * 2.4
    : layer === 0
    ? 8 + Math.random() * 4
    : layer === 1
    ? 12 + Math.random() * 5
    : 16 + Math.random() * 5;
  const speedY = isEmber
    ? -(18 + Math.random() * 18)
    : -(
        layer === 0
          ? 10 + Math.random() * 6
          : layer === 1
          ? 14 + Math.random() * 8
          : 19 + Math.random() * 8
      );

  return {
    x,
    y: randomY ? Math.random() * height : height + size * 3 + Math.random() * 60,
    layer,
    size,
    speedY,
    driftX: (Math.random() - 0.5) * 4,
    swayAmp: isEmber ? 12 + Math.random() * 18 : 8 + Math.random() * 14,
    swayFreq: isEmber ? 0.7 + Math.random() * 0.8 : 0.3 + Math.random() * 0.35,
    phase: Math.random() * Math.PI * 2,
    rotation: 0,
    spin: 0,
    tiltPhase: Math.random() * Math.PI * 2,
    tiltSpeed: 2.2 + Math.random() * 2.8, // warm flame flicker cadence
    opacity: isEmber
      ? 0.35 + Math.random() * 0.35
      : layer === 0
      ? 0.28 + Math.random() * 0.14
      : 0.42 + Math.random() * 0.2,
    variant: isEmber ? 1 : 0, // 0 = paper lantern, 1 = golden ember mote
    hueTone: Math.random(),
  };
}

function drawSnowParticle(
  ctx: CanvasRenderingContext2D,
  p: CanvasParticle,
  isDark: boolean
) {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rotation);
  ctx.globalAlpha = p.opacity;

  if (p.variant === 0 || p.layer === 0) {
    // Soft bokeh snow orb
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, p.size);
    if (isDark) {
      grad.addColorStop(0, 'rgba(240, 249, 255, 0.95)');
      grad.addColorStop(0.55, 'rgba(186, 230, 253, 0.55)');
      grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
    } else {
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
      grad.addColorStop(0.5, 'rgba(125, 211, 252, 0.68)');
      grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, p.size, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Delicate 6-arm ice crystal snowflake
    const arm = p.size;
    ctx.strokeStyle = isDark
      ? p.hueTone > 0.5
        ? 'rgba(240, 249, 255, 0.95)'
        : 'rgba(186, 230, 253, 0.9)'
      : p.hueTone > 0.5
      ? 'rgba(56, 189, 248, 0.85)'
      : 'rgba(96, 165, 250, 0.82)';
    ctx.lineWidth = p.layer === 2 ? 1.35 : 1.05;
    ctx.lineCap = 'round';

    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 3) * i;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      ctx.moveTo(0, 0);
      ctx.lineTo(cos * arm, sin * arm);

      // Tiny crystal barbs on larger snowflakes
      if (arm >= 5.5) {
        const bDist = arm * 0.62;
        const bLen = arm * 0.28;
        const bx = cos * bDist;
        const by = sin * bDist;
        ctx.moveTo(bx, by);
        ctx.lineTo(
          bx + Math.cos(angle + 0.6) * bLen,
          by + Math.sin(angle + 0.6) * bLen
        );
        ctx.moveTo(bx, by);
        ctx.lineTo(
          bx + Math.cos(angle - 0.6) * bLen,
          by + Math.sin(angle - 0.6) * bLen
        );
      }
    }
    ctx.stroke();

    // Crisp bright center highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(1, arm * 0.18), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawNewYearParticle(
  ctx: CanvasRenderingContext2D,
  p: CanvasParticle,
  t: number,
  isDark: boolean
) {
  const twinkle = 0.68 + 0.32 * Math.sin(t * p.tiltSpeed + p.tiltPhase);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.globalAlpha = p.opacity * twinkle;

  if (p.variant === 0) {
    // Celebratory champagne-gold out-of-focus bokeh orb
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, p.size);
    grad.addColorStop(
      0,
      isDark ? 'rgba(254, 243, 199, 0.75)' : 'rgba(251, 191, 36, 0.55)'
    );
    grad.addColorStop(
      0.55,
      isDark ? 'rgba(245, 158, 11, 0.25)' : 'rgba(245, 158, 11, 0.20)'
    );
    grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, p.size, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Crisp 4-point champagne-gold starlight glint
    ctx.rotate(p.rotation);
    const r = p.size;
    const inner = r * 0.24;
    ctx.fillStyle = isDark
      ? p.hueTone > 0.45
        ? '#fde68a'
        : '#fbbf24'
      : p.hueTone > 0.45
      ? '#d97706'
      : '#f59e0b';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const rad = i % 2 === 0 ? r : inner;
      const a = (Math.PI / 4) * i;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

function drawThingyanParticle(
  ctx: CanvasRenderingContext2D,
  p: CanvasParticle,
  t: number,
  isDark: boolean
) {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.globalAlpha = p.opacity;

  if (p.variant === 2) {
    // Sunlit translucent aqua water-mist glint
    const glint = 0.72 + 0.28 * Math.sin(t * 2.2 + p.phase);
    ctx.globalAlpha = p.opacity * glint;
    const grad = ctx.createRadialGradient(-p.size * 0.25, -p.size * 0.25, 0, 0, 0, p.size);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
    grad.addColorStop(0.55, isDark ? 'rgba(125, 211, 252, 0.55)' : 'rgba(56, 189, 248, 0.5)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, p.size, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Organic tumbling Padauk petal with 3D-like flip foreshortening
    const flipScale = 0.35 + 0.65 * Math.abs(Math.cos(t * p.tiltSpeed + p.tiltPhase));
    ctx.rotate(p.rotation);
    ctx.scale(1, flipScale);

    if (p.variant === 1) {
      // Mini 5-petal golden Padauk blossom
      const r = p.size * 0.42;
      ctx.fillStyle = p.hueTone > 0.5 ? '#facc15' : '#fbbf24';
      for (let i = 0; i < 5; i++) {
        const a = (Math.PI * 2 * i) / 5;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r * 1.05, Math.sin(a) * r * 1.05, r * 0.72, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#d97706';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Single sculpted golden Padauk petal
      const s = p.size;
      const grad = ctx.createLinearGradient(0, -s, 0, s);
      grad.addColorStop(0, '#fef08a');
      grad.addColorStop(0.55, '#facc15');
      grad.addColorStop(1, '#eab308');
      ctx.fillStyle = grad;

      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.bezierCurveTo(s * 0.78, -s * 0.35, s * 0.65, s * 0.55, 0, s * 0.95);
      ctx.bezierCurveTo(-s * 0.65, s * 0.55, -s * 0.78, -s * 0.35, 0, -s);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawLanternParticle(
  ctx: CanvasRenderingContext2D,
  p: CanvasParticle,
  t: number
) {
  const flicker = 0.84 + 0.16 * Math.sin(t * p.tiltSpeed + p.tiltPhase);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.globalAlpha = p.opacity * flicker;

  if (p.variant === 1) {
    // Rising golden ember mote
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, p.size * 2.2);
    grad.addColorStop(0, 'rgba(254, 243, 199, 0.95)');
    grad.addColorStop(0.45, 'rgba(251, 191, 36, 0.65)');
    grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, p.size * 2.2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Soft glowing Myanmar sky paper lantern (မီးပုံးပျံ)
    const w = p.size;
    const h = p.size * 1.28;
    const tilt = Math.sin(t * p.swayFreq + p.phase) * 0.09;
    ctx.rotate(tilt);

    // Outer ambient warm glow halo
    const halo = ctx.createRadialGradient(0, 0, w * 0.15, 0, 0, w * 1.55);
    halo.addColorStop(0, 'rgba(251, 191, 36, 0.42)');
    halo.addColorStop(0.55, 'rgba(249, 115, 22, 0.14)');
    halo.addColorStop(1, 'rgba(249, 115, 22, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, w * 1.55, 0, Math.PI * 2);
    ctx.fill();

    // Paper lantern dome silhouette
    const bodyGrad = ctx.createLinearGradient(0, -h * 0.5, 0, h * 0.5);
    bodyGrad.addColorStop(0, '#ea580c');
    bodyGrad.addColorStop(0.45, '#f59e0b');
    bodyGrad.addColorStop(0.85, '#fde68a');
    bodyGrad.addColorStop(1, '#fffbeb');
    ctx.fillStyle = bodyGrad;

    ctx.beginPath();
    ctx.moveTo(0, -h * 0.52);
    ctx.bezierCurveTo(w * 0.58, -h * 0.50, w * 0.56, 0, w * 0.34, h * 0.46);
    ctx.lineTo(-w * 0.34, h * 0.46);
    ctx.bezierCurveTo(-w * 0.56, 0, -w * 0.58, -h * 0.50, 0, -h * 0.52);
    ctx.closePath();
    ctx.fill();

    // Inner bright flame dot
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.beginPath();
    ctx.ellipse(0, h * 0.25, w * 0.14, h * 0.11, 0, 0, Math.PI * 2);
    ctx.fill();

    // Bottom thin lantern rim
    ctx.fillStyle = 'rgba(120, 53, 15, 0.65)';
    ctx.fillRect(-w * 0.30, h * 0.45, w * 0.60, Math.max(1.2, h * 0.06));
  }

  ctx.restore();
}

export const SeasonalCanvasOverlay: React.FC<SeasonalCanvasOverlayProps> = ({
  themeId,
  enabled,
  paused = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [focusPaused, setFocusPaused] = useState<boolean>(() => isSeasonalFocusPaused());
  const [isPrinting, setIsPrinting] = useState<boolean>(false);
  const [isTabHidden, setIsTabHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const mqMotion =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    const onMotionChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    if (mqMotion) {
      setPrefersReducedMotion(mqMotion.matches);
      mqMotion.addEventListener?.('change', onMotionChange);
    }

    const onBeforePrint = () => setIsPrinting(true);
    const onAfterPrint = () => setIsPrinting(false);
    const onVisibility = () => setIsTabHidden(document.visibilityState === 'hidden');

    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    document.addEventListener('visibilitychange', onVisibility);

    const unsubFocus = subscribeSeasonalFocusPause(setFocusPaused);

    return () => {
      mqMotion?.removeEventListener?.('change', onMotionChange);
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
      document.removeEventListener('visibilitychange', onVisibility);
      unsubFocus();
    };
  }, []);

  const shouldRun =
    themeId !== 'default' &&
    enabled &&
    !paused &&
    !focusPaused &&
    !isPrinting &&
    !isTabHidden &&
    !prefersReducedMotion;

  useEffect(() => {
    if (!shouldRun) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const getTargetCount = (vw: number): number => {
      const isDesktop = vw >= 768;
      if (themeId === 'lantern_festival') {
        return isDesktop ? 34 : 18;
      }
      return isDesktop ? 38 : 19; // Mobile: 16-22, Desktop: 32-42
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();

    let particles: CanvasParticle[] = Array.from({ length: getTargetCount(width) }, () =>
      createParticle(themeId, width, height, true)
    );

    const handleResize = () => {
      resize();
      const target = getTargetCount(width);
      if (particles.length > target) {
        particles = particles.slice(0, target);
      } else {
        while (particles.length < target) {
          particles.push(createParticle(themeId, width, height, true));
        }
      }
    };

    window.addEventListener('resize', handleResize, { passive: true });

    let rafId = 0;
    let lastTime = performance.now();
    let elapsedSec = 0;

    const renderFrame = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05); // clamp dt on slow frames
      lastTime = now;
      elapsedSec += dt;

      ctx.clearRect(0, 0, width, height);
      const isDark = document.documentElement.classList.contains('dark');

      // Gentle sinusoidal wind gust for winter & thingyan
      const globalWind =
        themeId === 'winter_snow'
          ? Math.sin(elapsedSec * 0.28) * 12 + Math.sin(elapsedSec * 0.71) * 5
          : themeId === 'thingyan'
          ? Math.sin(elapsedSec * 0.35) * 14
          : 0;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const depthFactor = p.layer === 0 ? 0.65 : p.layer === 1 ? 1.0 : 1.25;

        p.y += p.speedY * dt;
        const swayVelocity =
          Math.cos(elapsedSec * p.swayFreq + p.phase) * p.swayAmp * 0.45;
        p.x += (p.driftX + swayVelocity + globalWind * depthFactor) * dt;
        p.rotation += p.spin * dt;

        // Wrap particles smoothly around viewport edges
        const isRising = themeId === 'new_year' || themeId === 'lantern_festival';
        if (isRising) {
          if (p.y < -p.size * 3 - 20) {
            particles[i] = createParticle(themeId, width, height, false);
            continue;
          }
        } else if (p.y > height + p.size * 3 + 20) {
          particles[i] = createParticle(themeId, width, height, false);
          continue;
        }

        if (p.x < -36) p.x = width + 30;
        else if (p.x > width + 36) p.x = -30;

        if (themeId === 'winter_snow') {
          drawSnowParticle(ctx, p, isDark);
        } else if (themeId === 'new_year') {
          drawNewYearParticle(ctx, p, elapsedSec, isDark);
        } else if (themeId === 'thingyan') {
          drawThingyanParticle(ctx, p, elapsedSec, isDark);
        } else if (themeId === 'lantern_festival') {
          drawLanternParticle(ctx, p, elapsedSec);
        }
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      ctx.clearRect(0, 0, width, height);
    };
  }, [shouldRun, themeId]);

  if (!shouldRun) {
    return null;
  }

  return (
    <>
      {themeId === 'winter_snow' && (
        <div
          aria-hidden="true"
          className="seasonal-frost-vignette pointer-events-none fixed inset-0 overflow-hidden z-[29] print:hidden"
        />
      )}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="seasonal-canvas-root pointer-events-none fixed inset-0 w-full h-full overflow-hidden z-[30] print:hidden"
      />
    </>
  );
};
