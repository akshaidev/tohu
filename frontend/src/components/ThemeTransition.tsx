import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import { BrandMark } from './BrandMark';
import type { ThemeMode } from '../configuration/theme';

export interface TransitionOrigin {
  x: number;
  y: number;
}

interface ThemeTransitionProps {
  targetTheme: ThemeMode;
  origin: TransitionOrigin;
  onMidpoint: () => void;
  onComplete: () => void;
}

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  angle: number;
  spin: number;
  life: number;
  maxLife: number;
  kind: 'leaf' | 'petal' | 'mote' | 'snow' | 'crystal' | 'glint';
  color: string;
}

function TransitionCanvas({
  targetTheme,
  origin,
  durationMs,
}: {
  targetTheme: ThemeMode;
  origin: TransitionOrigin;
  durationMs: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = window.innerWidth;
    const height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const isGarden = targetTheme === 'dawn';
    const particles: BurstParticle[] = [];
    const total = isGarden ? 62 : 76;

    const gardenLeaves = ['#5d7254', '#748868', '#8d9868', '#a89152'];
    const gardenPetals = ['#faf4e6', '#efe2ca', '#e8d7b9'];
    const gardenMotes = ['#f3dfa8', '#fff8e7', '#dcc07b'];

    for (let i = 0; i < total; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = Math.random() * 90;
      const startX = isGarden
        ? Math.random() < 0.65
          ? origin.x + Math.cos(angle) * dist
          : -40 - Math.random() * width * 0.25
        : origin.x + Math.cos(angle) * dist;
      const startY = isGarden
        ? Math.random() < 0.65
          ? origin.y + Math.sin(angle) * dist
          : Math.random() * height
        : origin.y + Math.sin(angle) * dist;

      const speed = 180 + Math.random() * 620;
      const roll = Math.random();

      if (isGarden) {
        const kind = roll < 0.36 ? 'leaf' : roll < 0.68 ? 'petal' : 'mote';
        particles.push({
          x: startX,
          y: startY,
          vx: Math.cos(angle) * speed * 0.65 + (240 + Math.random() * 340),
          vy: Math.sin(angle) * speed * 0.48 - 40 + (Math.random() - 0.5) * 140,
          size: kind === 'mote' ? 2 + Math.random() * 3.5 : kind === 'petal' ? 8 + Math.random() * 9 : 11 + Math.random() * 11,
          angle: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 5.2,
          life: 0,
          maxLife: 0.72 + Math.random() * 0.58,
          kind,
          color:
            kind === 'leaf'
              ? gardenLeaves[i % gardenLeaves.length]
              : kind === 'petal'
                ? gardenPetals[i % gardenPetals.length]
                : gardenMotes[i % gardenMotes.length],
        });
      } else {
        const kind = roll < 0.54 ? 'snow' : roll < 0.8 ? 'crystal' : 'glint';
        const swirl = angle + 0.5;
        particles.push({
          x: startX,
          y: startY,
          vx: Math.cos(swirl) * speed * 0.85,
          vy: Math.sin(swirl) * speed * 0.78 + (kind === 'glint' ? -90 : 35),
          size: kind === 'crystal' ? 5 + Math.random() * 6 : kind === 'glint' ? 1.8 + Math.random() * 2.8 : 2 + Math.random() * 3.5,
          angle: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 2.8,
          life: 0,
          maxLife: 0.68 + Math.random() * 0.6,
          kind,
          color: kind === 'glint' ? '#8edcf5' : kind === 'crystal' ? '#edf2f7' : '#d3e1ee',
        });
      }
    }

    let rafId = 0;
    const start = performance.now();
    let last = start;

    const tick = (now: number) => {
      const elapsedMs = now - start;
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;

      ctx.clearRect(0, 0, width, height);

      for (const p of particles) {
        p.life += dt;
        const t = Math.min(1, p.life / p.maxLife);
        if (t >= 1) continue;

        const drag = Math.exp(-1.55 * dt);
        p.vx *= drag;
        p.vy *= drag;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.angle += p.spin * dt;

        const alpha = t < 0.16 ? t / 0.16 : Math.pow(1 - (t - 0.16) / 0.84, 1.5);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.globalAlpha = Math.max(0, alpha * (p.kind === 'leaf' || p.kind === 'petal' ? 0.86 : 0.92));

        if (p.kind === 'mote' || p.kind === 'glint') {
          const g = ctx.createRadialGradient(0, 0, 0, 0, 0, p.size * 2.6);
          g.addColorStop(0, p.color);
          g.addColorStop(1, p.kind === 'mote' ? 'rgba(255,240,200,0)' : 'rgba(142,220,245,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 2.6, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'snow') {
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(0, 0, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'crystal') {
          ctx.rotate(p.angle);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 0.85;
          for (let k = 0; k < 6; k++) {
            ctx.rotate(Math.PI / 3);
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(0, -p.size);
            ctx.stroke();
          }
        } else if (p.kind === 'petal') {
          ctx.rotate(p.angle);
          ctx.fillStyle = p.color;
          const s = p.size;
          ctx.beginPath();
          ctx.moveTo(0, -s * 0.45);
          ctx.bezierCurveTo(s * 0.72, -s * 0.8, s * 1.1, 0, 0, s * 0.72);
          ctx.bezierCurveTo(-s * 1.1, 0, -s * 0.72, -s * 0.8, 0, -s * 0.45);
          ctx.fill();
        } else {
          ctx.rotate(p.angle);
          ctx.fillStyle = p.color;
          const s = p.size;
          ctx.beginPath();
          ctx.moveTo(-s * 0.9, 0);
          ctx.quadraticCurveTo(0, -s * 0.48, s * 0.9, 0);
          ctx.quadraticCurveTo(0, s * 0.48, -s * 0.9, 0);
          ctx.fill();
        }
        ctx.restore();
      }

      if (elapsedMs < durationMs + 120) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [targetTheme, origin.x, origin.y, durationMs]);

  return <canvas ref={canvasRef} aria-hidden="true" className="world-transition__canvas" />;
}

export function ThemeTransition({
  targetTheme,
  origin,
  onMidpoint,
  onComplete,
}: ThemeTransitionProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [revealing, setRevealing] = useState(false);
  const onMidpointRef = useRef(onMidpoint);
  const onCompleteRef = useRef(onComplete);
  onMidpointRef.current = onMidpoint;
  onCompleteRef.current = onComplete;

  const expandDuration = reducedMotion ? 160 : 980;
  const revealDuration = reducedMotion ? 180 : 520;

  useEffect(() => {
    const midTimer = window.setTimeout(() => {
      onMidpointRef.current();
      setRevealing(true);
    }, expandDuration);

    const endTimer = window.setTimeout(() => {
      onCompleteRef.current();
    }, expandDuration + revealDuration);

    return () => {
      window.clearTimeout(midTimer);
      window.clearTimeout(endTimer);
    };
  }, [expandDuration, revealDuration]);

  const realmClass = targetTheme === 'dawn' ? 'garden' : 'midnight';
  const label = targetTheme === 'dawn' ? 'Garden' : 'Midnight';
  const style = {
    '--origin-x': `${origin.x}px`,
    '--origin-y': `${origin.y}px`,
    '--transition-duration': `${expandDuration}ms`,
  } as CSSProperties;

  return (
    <div
      className={`world-transition world-transition--${realmClass} ${revealing ? 'is-revealing' : ''} ${reducedMotion ? 'is-reduced' : ''}`}
      style={style}
      aria-hidden="true"
    >
      <div className="world-transition__veil" />
      {!reducedMotion && <div className="world-transition__mist" />}
      {!reducedMotion && <div className="world-transition__ring" />}
      {!reducedMotion && (
        <TransitionCanvas
          targetTheme={targetTheme}
          origin={origin}
          durationMs={expandDuration + revealDuration}
        />
      )}
      <div className="world-transition__emblem">
        <BrandMark size={64} />
        <span className="world-transition__caption">{label}</span>
      </div>
    </div>
  );
}
