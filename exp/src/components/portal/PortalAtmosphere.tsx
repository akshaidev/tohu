import { useEffect, useId, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { ThemeMode } from '../../configuration/theme';

interface PortalAtmosphereProps {
  theme: ThemeMode;
}

interface AmbientParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  angle: number;
  spin: number;
  phase: number;
  depth: number;
  kind: 'mote' | 'petal' | 'snow' | 'crystal';
  color: string;
}

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function buildParticles(
  width: number,
  height: number,
  theme: ThemeMode
): AmbientParticle[] {
  const isGarden = theme === 'dawn';
  const count = width < 700 ? (isGarden ? 20 : 28) : isGarden ? 34 : 52;
  const list: AmbientParticle[] = [];

  for (let i = 0; i < count; i++) {
    const depth = rand(0.18, 0.95);
    if (isGarden) {
      const isPetal = Math.random() < 0.44;
      list.push({
        x: rand(0, width),
        y: rand(0, height),
        vx: isPetal ? rand(8, 18) * depth : rand(4, 10) * depth,
        vy: isPetal ? rand(6, 14) * depth : rand(-4, 4),
        size: isPetal ? rand(5, 9) * (0.65 + depth * 0.45) : rand(1.3, 2.6),
        alpha: isPetal ? rand(0.22, 0.46) : rand(0.2, 0.44),
        angle: rand(0, Math.PI * 2),
        spin: isPetal ? rand(-0.5, 0.5) : 0,
        phase: rand(0, Math.PI * 2),
        depth,
        kind: isPetal ? 'petal' : 'mote',
        color: isPetal ? '#faf2e0' : '#e5cf9a',
      });
    } else {
      const isCrystal = Math.random() < 0.16;
      list.push({
        x: rand(0, width),
        y: rand(0, height),
        vx: rand(-5, 5) * depth,
        vy: (isCrystal ? rand(10, 18) : rand(9, 22)) * (0.6 + depth * 0.5),
        size: isCrystal ? rand(3.8, 6.2) : rand(0.9, 2.2) * (0.7 + depth * 0.5),
        alpha: isCrystal ? rand(0.14, 0.28) : rand(0.16, 0.42),
        angle: rand(0, Math.PI * 2),
        spin: isCrystal ? rand(-0.25, 0.25) : 0,
        phase: rand(0, Math.PI * 2),
        depth,
        kind: isCrystal ? 'crystal' : 'snow',
        color: isCrystal ? '#dceaf5' : '#edf2f7',
      });
    }
  }
  return list;
}

function AmbientCanvas({ theme }: { theme: ThemeMode }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const reducedMotion = Boolean(useReducedMotion());

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    let particles = buildParticles(width, height, theme);

    const drawFrame = (elapsed: number) => {
      ctx.clearRect(0, 0, width, height);
      for (const p of particles) {
        ctx.save();
        ctx.translate(p.x, p.y);
        if (p.kind === 'mote') {
          const twinkle = 0.7 + Math.sin(elapsed * 1.4 + p.phase) * 0.3;
          ctx.globalAlpha = p.alpha * twinkle;
          const g = ctx.createRadialGradient(0, 0, 0, 0, 0, p.size * 2.4);
          g.addColorStop(0, p.color);
          g.addColorStop(1, 'rgba(242, 229, 196, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 2.4, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'petal') {
          ctx.rotate(p.angle);
          ctx.scale(1, 0.45 + Math.abs(Math.cos(elapsed * 1.2 + p.phase)) * 0.55);
          ctx.globalAlpha = p.alpha;
          ctx.fillStyle = p.color;
          ctx.strokeStyle = 'rgba(201, 180, 146, 0.45)';
          ctx.lineWidth = 0.5;
          const s = p.size;
          ctx.beginPath();
          ctx.moveTo(0, -s * 0.45);
          ctx.bezierCurveTo(s * 0.72, -s * 0.85, s * 1.1, 0, 0, s * 0.72);
          ctx.bezierCurveTo(-s * 1.1, 0, -s * 0.72, -s * 0.85, 0, -s * 0.45);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (p.kind === 'crystal') {
          ctx.rotate(p.angle);
          ctx.globalAlpha = p.alpha;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 0.7;
          ctx.lineCap = 'round';
          const r = p.size;
          for (let k = 0; k < 6; k++) {
            ctx.rotate(Math.PI / 3);
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(0, -r);
            ctx.moveTo(0, -r * 0.6);
            ctx.lineTo(-r * 0.22, -r * 0.78);
            ctx.moveTo(0, -r * 0.6);
            ctx.lineTo(r * 0.22, -r * 0.78);
            ctx.stroke();
          }
        } else {
          ctx.globalAlpha = p.alpha;
          const g = ctx.createRadialGradient(0, 0, 0, 0, 0, p.size * 1.9);
          g.addColorStop(0, 'rgba(237, 242, 247, 0.92)');
          g.addColorStop(0.55, 'rgba(142, 220, 245, 0.28)');
          g.addColorStop(1, 'rgba(142, 220, 245, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 1.9, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    };

    if (reducedMotion) {
      drawFrame(0);
      return;
    }

    const onResize = () => {
      resize();
      particles = buildParticles(width, height, theme);
    };
    window.addEventListener('resize', onResize, { passive: true });

    let rafId = 0;
    let last = performance.now();
    let elapsed = 0;
    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (document.hidden) {
        last = now;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      elapsed += dt;

      for (const p of particles) {
        const sway = Math.sin(elapsed * 0.6 + p.phase) * 9 * p.depth;
        p.x += (p.vx + (theme === 'dawn' ? 6 : sway * 0.45)) * dt;
        p.y += p.vy * dt;
        p.angle += p.spin * dt;
        if (p.x > width + 24) p.x = -24;
        if (p.x < -24) p.x = width + 24;
        if (p.y > height + 24) {
          p.y = -24;
          p.x = rand(0, width);
        }
        if (p.y < -24) p.y = height + 24;
      }
      drawFrame(elapsed);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, [theme, reducedMotion]);

  return <canvas ref={canvasRef} className="portal-atmo-canvas" aria-hidden="true" />;
}

/**
 * Full-bleed Garden (dawn) & Midnight (moonlit) celestial backdrop shared with LoginScreen,
 * tuned to whisper softly behind frosted-glass Student Portal surfaces.
 */
export function PortalAtmosphere({ theme }: PortalAtmosphereProps) {
  const uid = useId().replace(/:/g, '');
  const moonMaskGrad = `portal-hill-grad-${uid}`;

  return (
    <div className="portal-atmosphere" aria-hidden="true">
      <AnimatePresence mode="sync" initial={false}>
        {theme === 'dawn' ? (
          <motion.div
            key="portal-garden-atmo"
            className="portal-atmo-layer"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="portal-garden-sky" />
            <div className="portal-garden-sunbloom" />
            <div className="portal-garden-sunbeams">
              <div className="portal-sunbeam portal-sunbeam--1" />
              <div className="portal-sunbeam portal-sunbeam--2" />
              <div className="portal-sunbeam portal-sunbeam--3" />
            </div>

            {/* Delicate olive sprigs framing corners */}
            <svg className="portal-branch portal-branch--tl" viewBox="0 0 420 340" fill="none">
              <path d="M-20 -10 C55 30 120 76 196 142 C240 180 282 212 332 232" stroke="#495b41" strokeWidth="1.5" strokeOpacity="0.34" strokeLinecap="round" />
              <g fill="#5f7456" fillOpacity="0.22" stroke="#3f5238" strokeWidth="0.55" strokeOpacity="0.28">
                <path d="M52 24 C36 44 38 66 56 76 C68 58 68 38 52 24 Z" />
                <path d="M84 44 C104 28 128 28 142 40 C124 54 102 56 84 44 Z" />
                <path d="M114 70 C94 88 92 114 108 128 C122 108 126 86 114 70 Z" />
                <path d="M148 52 C164 30 188 26 204 38 C188 54 166 58 148 52 Z" />
                <path d="M164 134 C140 132 122 146 116 164 C138 166 156 154 164 134 Z" />
              </g>
              <circle cx="192" cy="142" r="7.5" fill="#faf4e6" fillOpacity="0.6" stroke="#c8b48e" strokeWidth="0.5" />
              <circle cx="192" cy="142" r="2.2" fill="#c19a4f" fillOpacity="0.8" />
            </svg>

            <svg className="portal-branch portal-branch--br" viewBox="0 0 420 340" fill="none">
              <path d="M440 350 C362 296 296 242 226 172 C180 126 144 96 96 76" stroke="#495b41" strokeWidth="1.5" strokeOpacity="0.32" strokeLinecap="round" />
              <g fill="#6d8161" fillOpacity="0.2" stroke="#42543b" strokeWidth="0.55" strokeOpacity="0.26">
                <path d="M342 280 C358 254 356 232 338 220 C324 238 326 262 342 280 Z" />
                <path d="M294 252 C278 272 254 276 238 264 C254 248 274 244 294 252 Z" />
                <path d="M204 150 C208 126 196 104 176 96 C172 118 184 140 204 150 Z" />
              </g>
            </svg>

            {/* Whispered etched crescent & stars */}
            <svg className="portal-etch-stars" viewBox="0 0 1440 900" fill="none" preserveAspectRatio="xMidYMid slice">
              <g stroke="rgba(169, 134, 72, 0.34)" strokeLinecap="round" strokeLinejoin="round">
                <path d="M280 176 L283 186 L293 189 L283 192 L280 202 L277 192 L267 189 L277 186 Z" strokeWidth="0.85" />
                <path d="M1196 148 L1198.5 156 L1206.5 158.5 L1198.5 161 L1196 169 L1193.5 161 L1185.5 158.5 L1193.5 156 Z" strokeWidth="0.8" />
                <path d="M980 264 L981.5 270 L987.5 271.5 L981.5 273 L980 279 L978.5 273 L972.5 271.5 L978.5 270 Z" strokeWidth="0.65" />
                <circle cx="420" cy="240" r="1.2" fill="rgba(169, 134, 72, 0.42)" stroke="none" />
                <circle cx="1094" cy="296" r="1.1" fill="rgba(169, 134, 72, 0.38)" stroke="none" />
                <circle cx="760" cy="144" r="1.1" fill="rgba(169, 134, 72, 0.34)" stroke="none" />
              </g>
            </svg>

            {/* Larger engraved celestial sun with sculpted flame rays (light mode) */}
            <svg className="portal-etch-sun" viewBox="0 0 220 220" fill="none">
              <defs>
                <radialGradient id={`${moonMaskGrad}-sun-glow`} cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="rgba(255, 244, 204, 0.56)" />
                  <stop offset="52%" stopColor="rgba(232, 204, 134, 0.22)" />
                  <stop offset="100%" stopColor="rgba(232, 204, 134, 0)" />
                </radialGradient>
                <radialGradient id={`${moonMaskGrad}-sun-core`} cx="45%" cy="42%" r="58%">
                  <stop offset="0%" stopColor="rgba(255, 251, 236, 0.72)" />
                  <stop offset="65%" stopColor="rgba(242, 219, 158, 0.36)" />
                  <stop offset="100%" stopColor="rgba(169, 134, 72, 0.2)" />
                </radialGradient>
              </defs>
              <circle cx="110" cy="110" r="102" fill={`url(#${moonMaskGrad}-sun-glow)`} />
              <g className="portal-sun-flames" style={{ transformOrigin: '110px 110px' }}>
                {/* 8 sculpted wavy baroque sun flames */}
                {Array.from({ length: 8 }, (_, i) => (
                  <g key={`flame-${i}`} transform={`rotate(${i * 45} 110 110)`}>
                    <path
                      d="M110 18 C117 34 103 44 114 58 C116 62 117 65 117 68 L103 68 C103 65 104 61 106 56 C96 42 112 31 110 18 Z"
                      fill="rgba(222, 186, 110, 0.16)"
                      stroke="rgba(169, 134, 72, 0.48)"
                      strokeWidth="0.9"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M110 26 C113 38 106 46 110 62"
                      stroke="rgba(169, 134, 72, 0.34)"
                      strokeWidth="0.55"
                      strokeLinecap="round"
                    />
                  </g>
                ))}
                {/* 8 slender diamond-tipped alternating solar rays */}
                {Array.from({ length: 8 }, (_, i) => (
                  <g key={`ray-${i}`} transform={`rotate(${i * 45 + 22.5} 110 110)`}>
                    <path
                      d="M110 30 L113.4 64 L110 67 L106.6 64 Z"
                      fill="rgba(246, 224, 166, 0.22)"
                      stroke="rgba(169, 134, 72, 0.44)"
                      strokeWidth="0.75"
                      strokeLinejoin="round"
                    />
                    <circle cx="110" cy="23" r="1.6" fill="rgba(169, 134, 72, 0.48)" />
                  </g>
                ))}
              </g>
              <circle cx="110" cy="110" r="46" stroke="rgba(169, 134, 72, 0.28)" strokeWidth="0.7" strokeDasharray="2 5" />
              <circle cx="110" cy="110" r="39" fill={`url(#${moonMaskGrad}-sun-core)`} stroke="rgba(169, 134, 72, 0.54)" strokeWidth="1.2" />
              <circle cx="110" cy="110" r="31" stroke="rgba(169, 134, 72, 0.3)" strokeWidth="0.65" />
              <circle cx="110" cy="110" r="24" stroke="rgba(169, 134, 72, 0.22)" strokeWidth="0.5" strokeDasharray="1.5 3.5" />
              <path
                d="M110 99 L112.4 107.6 L121 110 L112.4 112.4 L110 121 L107.6 112.4 L99 110 L107.6 107.6 Z"
                fill="rgba(169, 134, 72, 0.24)"
                stroke="rgba(169, 134, 72, 0.46)"
                strokeWidth="0.65"
              />
            </svg>

            {/* Subtle warm horizon hills echoing Garden spider-lily meadow */}
            <svg className="portal-horizon-hills" viewBox="0 0 1440 220" preserveAspectRatio="none" fill="none">
              <defs>
                <linearGradient id={moonMaskGrad} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#8c9c7d" stopOpacity="0.16" />
                  <stop offset="100%" stopColor="#5e7252" stopOpacity="0.32" />
                </linearGradient>
              </defs>
              <path d="M0 156 C260 120 510 182 810 144 C1080 112 1280 150 1440 132 V220 H0 Z" fill={`url(#${moonMaskGrad})`} />
            </svg>

            <AmbientCanvas theme="dawn" />
          </motion.div>
        ) : (
          <motion.div
            key="portal-midnight-atmo"
            className="portal-atmo-layer"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="portal-midnight-sky" />

            {/* Whispered celestial stars */}
            <svg className="portal-etch-stars" viewBox="0 0 1440 900" fill="none" preserveAspectRatio="xMidYMid slice">
              <g stroke="rgba(142, 220, 245, 0.34)" strokeLinecap="round" strokeLinejoin="round">
                <path d="M268 158 L271 168 L281 171 L271 174 L268 184 L265 174 L255 171 L265 168 Z" strokeWidth="0.85" fill="rgba(142, 220, 245, 0.05)" />
                <path d="M620 116 L622 124 L630 126 L622 128 L620 136 L618 128 L610 126 L618 124 Z" strokeWidth="0.72" />
                <path d="M1080 220 L1082 228 L1090 230 L1082 232 L1080 240 L1078 232 L1070 230 L1078 228 Z" strokeWidth="0.72" />
                <path d="M1240 420 L1241.5 426 L1247.5 427.5 L1241.5 429 L1240 435 L1238.5 429 L1232.5 427.5 L1238.5 426 Z" strokeWidth="0.65" />
                <circle cx="436" cy="210" r="1.2" fill="rgba(232, 217, 197, 0.42)" stroke="none" />
                <circle cx="842" cy="148" r="1.1" fill="rgba(142, 220, 245, 0.45)" stroke="none" />
                <circle cx="164" cy="520" r="1.1" fill="rgba(182, 206, 228, 0.35)" stroke="none" />
                <circle cx="1160" cy="640" r="1.2" fill="rgba(232, 217, 197, 0.3)" stroke="none" />
              </g>
            </svg>

            {/* Crescent moon with hanging star charm */}
            <svg className="portal-etch-moon" viewBox="0 0 180 180" fill="none">
              <path d="M114 32 A56 56 0 1 0 144 128 A44 44 0 1 1 114 32 Z" stroke="rgba(142, 220, 245, 0.4)" strokeWidth="0.95" fill="rgba(142, 220, 245, 0.04)" />
              <line x1="112" y1="36" x2="112" y2="74" stroke="rgba(232, 217, 197, 0.32)" strokeWidth="0.6" strokeDasharray="1.5 3" />
              <path d="M112 74 L114 80 L120 82 L114 84 L112 90 L110 84 L104 82 L110 80 Z" stroke="rgba(232, 217, 197, 0.42)" fill="rgba(232, 217, 197, 0.14)" strokeWidth="0.7" />
            </svg>

            {/* Faint moonlight horizon ridge */}
            <svg className="portal-horizon-hills" viewBox="0 0 1440 220" preserveAspectRatio="none" fill="none">
              <defs>
                <linearGradient id={moonMaskGrad} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#172436" stopOpacity="0.48" />
                  <stop offset="100%" stopColor="#090e16" stopOpacity="0.82" />
                </linearGradient>
              </defs>
              <path d="M0 156 C240 124 480 176 760 144 C1040 112 1250 152 1440 134 V220 H0 Z" fill={`url(#${moonMaskGrad})`} />
              <path d="M0 156 C240 124 480 176 760 144 C1040 112 1250 152 1440 134" stroke="rgba(142, 220, 245, 0.12)" strokeWidth="1" />
            </svg>

            <AmbientCanvas theme="moonlit" />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
