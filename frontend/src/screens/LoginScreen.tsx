import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  AnimatePresence,
  animate,
  motion,
  useAnimation,
  useMotionValue,
  useSpring,
  useTransform,
} from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Cookie,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  RotateCw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { FLUID_SPRING, TACTILE_SPRING } from '../configuration/motion';
import {
  loginWithCookiesFile,
  loginWithEmail,
  openNewtonSsoWindow,
  requestPasswordReset,
  sendPhoneOtp,
  subscribeSsoEvents,
  verifyPhoneOtp,
  warmRecaptchaWorker,
} from '../services/bridge';
import type { AuthSession } from '../services/session';
import { formatDisplayError } from '../services/errors';

type AuthMode = 'phone' | 'email';
type ThemeKind = 'dawn' | 'moonlit';
type GuardianMood = 'idle' | 'typing' | 'privacy' | 'peeking' | 'ready' | 'success' | 'error';
type SoundKind = 'tab' | 'digit' | 'backspace' | 'ripple' | 'peek' | 'flip' | 'success' | 'error';

interface LoginScreenProps {
  onAuthenticated: (session: AuthSession) => void;
  onRequestTheme?: (target: ThemeKind, origin: { x: number; y: number }) => void;
}

interface PointerFieldState {
  x: number;
  y: number;
  nx: number;
  ny: number;
  vx: number;
  vy: number;
  lastMoveAt: number;
  active: boolean;
  isTouch: boolean;
}

const OTP_LENGTH = 4;
const MOMENTUM_SPRING = { type: 'spring' as const, bounce: 0.24, duration: 0.56 };
const TAUT_SPRING = { type: 'spring' as const, bounce: 0, duration: 0.34 };

/* Apple Fluid Interfaces helpers */
function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

function projectMomentum(velocityPxPerSec: number, decelerationRate = 0.992): number {
  return ((velocityPxPerSec / 1000) * decelerationRate) / (1 - decelerationRate);
}

function getPasswordSignal(password: string): { score: number; label: string } {
  if (!password) return { score: 0, label: '' };
  let score = 0;
  if (password.length >= 6) score += 1;
  if (password.length >= 10) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/[0-9]/.test(password) || /[^A-Za-z0-9]/.test(password)) score += 1;
  const clamped = Math.max(1, Math.min(4, score));
  return { score: clamped, label: ['', 'Soft', 'Warm', 'Crisp', 'Radiant'][clamped] };
}

function formatMaskedPhone(rawDigits: string): string {
  if (!rawDigits) return '+91 ••••• •••••';
  const padded = rawDigits.padEnd(10, '•');
  return `+91 ${padded.slice(0, 5)} ${padded.slice(5, 10)}`;
}

/* Optional subtle Web Audio chimes (on by default) */
let sharedAudioCtx: AudioContext | null = null;
function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioCtx) {
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    sharedAudioCtx = new AudioCtor();
  }
  if (sharedAudioCtx.state === 'suspended') sharedAudioCtx.resume().catch(() => { });
  return sharedAudioCtx;
}

const PENTATONIC = [587.33, 659.25, 739.99, 880.0, 987.77, 1174.66];

function playSound(enabled: boolean, kind: SoundKind, step = 0): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const strike = (
    freq: number,
    delay: number,
    dur: number,
    peak: number,
    type: OscillatorType = 'sine',
    endFreq?: number
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now + delay);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + delay + dur);
    }
    gain.gain.setValueAtTime(0.0001, now + delay);
    gain.gain.linearRampToValueAtTime(peak, now + delay + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + delay);
    osc.stop(now + delay + dur + 0.02);
  };
  switch (kind) {
    case 'tab': strike(520, 0, 0.08, 0.032, 'triangle', 680); break;
    case 'digit': {
      const f = PENTATONIC[step % PENTATONIC.length];
      strike(f, 0, 0.22, 0.034, 'sine');
      strike(f * 2, 0, 0.12, 0.011, 'triangle');
      break;
    }
    case 'backspace': strike(320, 0, 0.07, 0.026, 'sine', 210); break;
    case 'ripple': {
      const f = 440 + Math.max(0, Math.min(1, step)) * 440;
      strike(f, 0, 0.36, 0.024, 'sine', f * 1.015);
      break;
    }
    case 'peek': strike(740, 0, 0.07, 0.022, 'triangle', 920); break;
    case 'flip': strike(360, 0, 0.14, 0.028, 'sine', 590); break;
    case 'success':
      strike(587.33, 0, 0.45, 0.03, 'sine');
      strike(739.99, 0.055, 0.48, 0.026, 'sine');
      strike(880.0, 0.11, 0.52, 0.024, 'sine');
      strike(1174.66, 0.17, 0.65, 0.02, 'triangle');
      break;
    case 'error':
      strike(195, 0, 0.14, 0.038, 'triangle', 142);
      strike(165, 0.09, 0.18, 0.032, 'triangle', 120);
      break;
  }
}

/* Theme & Motion Hooks */
function useCurrentTheme(): ThemeKind {
  const [theme, setTheme] = useState<ThemeKind>(() => {
    if (typeof document === 'undefined') return 'dawn';
    return document.documentElement.getAttribute('data-theme') === 'moonlit' ? 'moonlit' : 'dawn';
  });
  useEffect(() => {
    const sync = () => setTheme(document.documentElement.getAttribute('data-theme') === 'moonlit' ? 'moonlit' : 'dawn');
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    sync();
    return () => observer.disconnect();
  }, []);
  return theme;
}

function setAppTheme(target: ThemeKind, current: ThemeKind): void {
  if (target === current) return;
  const existingBtn = document.querySelector<HTMLButtonElement>('.window-bar .icon-btn');
  if (existingBtn) {
    existingBtn.click();
    return;
  }
  document.documentElement.setAttribute('data-theme', target);
  try { localStorage.setItem('tohu_theme', target); } catch { /* ignore */ }
}

export function useReducedMotionPref(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(mql.matches);
    sync();
    mql.addEventListener('change', sync);
    return () => mql.removeEventListener('change', sync);
  }, []);
  return reduced;
}

export function usePointerField(): React.RefObject<PointerFieldState> {
  const ref = useRef<PointerFieldState>({
    x: -9999, y: -9999, nx: 0, ny: 0, vx: 0, vy: 0, lastMoveAt: 0, active: false, isTouch: false,
  });
  useEffect(() => {
    let prevX = 0, prevY = 0, prevTime = 0, hasPrev = false;
    const handleMove = (event: PointerEvent) => {
      const now = performance.now();
      const x = event.clientX, y = event.clientY;
      const state = ref.current;
      state.x = x; state.y = y;
      state.nx = (x / Math.max(window.innerWidth, 1)) * 2 - 1;
      state.ny = (y / Math.max(window.innerHeight, 1)) * 2 - 1;
      state.lastMoveAt = now; state.active = true; state.isTouch = event.pointerType === 'touch';
      if (hasPrev) {
        const dt = Math.max((now - prevTime) / 1000, 0.008);
        state.vx = state.vx * 0.65 + Math.max(-2400, Math.min(2400, (x - prevX) / dt)) * 0.35;
        state.vy = state.vy * 0.65 + Math.max(-2400, Math.min(2400, (y - prevY) / dt)) * 0.35;
      }
      prevX = x; prevY = y; prevTime = now; hasPrev = true;
    };
    const handleLeave = () => { hasPrev = false; ref.current.active = false; };
    window.addEventListener('pointermove', handleMove, { passive: true });
    window.addEventListener('pointerleave', handleLeave, { passive: true });
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerleave', handleLeave);
    };
  }, []);
  return ref;
}

/* Icons */
function RealmSunIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <circle cx="9" cy="9" r="3.2" stroke="currentColor" strokeWidth="1.25" />
      <path d="M9 1.8V3.4M9 14.6V16.2M1.8 9H3.4M14.6 9H16.2M3.9 3.9L5 5M13 13L14.1 14.1M14.1 3.9L13 5M5 13L3.9 14.1" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function RealmMoonIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path d="M14.3 11.4A5.8 5.8 0 0 1 6.6 3.7a5.9 5.9 0 1 0 7.7 7.7Z" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" />
    </svg>
  );
}

/* ============================================================================
   Restored Celestial Fine-Line Art (Angel, Fairy, Crescent Moon & Stars)
   Adapts live to both light (Garden) and dark (Midnight / HomeScreen) palettes.
   ============================================================================ */
interface EtchPalette {
  line: string;
  accent: string;
  fillSoft: string;
  opacity: number;
}

function CelestialLineArt({
  palette,
  layerRef,
}: {
  palette: EtchPalette;
  layerRef: React.RefObject<HTMLDivElement | null>;
}) {
  const { line, accent, fillSoft, opacity } = palette;
  const uid = useId().replace(/:/g, '');
  const fadeId = `tohu-angel-fade-${uid}`;
  const maskId = `tohu-angel-mask-${uid}`;

  return (
    <div className="etch-layer" ref={layerRef} style={{ opacity }}>
      {/* Scattered etched 4-point & 8-point celestial stars */}
      <svg className="etch-svg etch-stars" viewBox="0 0 1160 740" fill="none" preserveAspectRatio="xMidYMid slice">
        <g stroke={accent} strokeLinecap="round" strokeLinejoin="round">
          <path d="M368 134 L371 144 L381 147 L371 150 L368 160 L365 150 L355 147 L365 144 Z" strokeWidth="0.85" fill={fillSoft} />
          <path d="M405 92 L406.5 98 L412.5 99.5 L406.5 101 L405 107 L403.5 101 L397.5 99.5 L403.5 98 Z" strokeWidth="0.7" />
          <path d="M326 210 L327.5 215 L332.5 216.5 L327.5 218 L326 223 L324.5 218 L319.5 216.5 L324.5 215 Z" strokeWidth="0.65" />
          <path d="M620 116 L622 124 L630 126 L622 128 L620 136 L618 128 L610 126 L618 124 Z" strokeWidth="0.75" fill={fillSoft} />
          <path d="M694 176 L695.2 181 L700.2 182.2 L695.2 183.4 L694 188.4 L692.8 183.4 L687.8 182.2 L692.8 181 Z" strokeWidth="0.65" />
          <path d="M518 82 L519.4 87 L524.4 88.4 L519.4 89.8 L518 94.8 L516.6 89.8 L511.6 88.4 L516.6 87 Z" strokeWidth="0.6" />
          <path d="M918 118 L921 128 L931 131 L921 134 L918 144 L915 134 L905 131 L915 128 Z" strokeWidth="0.85" fill={fillSoft} />
          <path d="M1078 214 L1080 222 L1088 224 L1080 226 L1078 234 L1076 226 L1068 224 L1076 222 Z" strokeWidth="0.75" />
          <path d="M846 196 L847.2 201 L852.2 202.2 L847.2 203.4 L846 208.4 L844.8 203.4 L839.8 202.2 L844.8 201 Z" strokeWidth="0.6" />
          <g transform="translate(500 180)" strokeWidth="0.75">
            <line x1="0" y1="-11" x2="0" y2="11" />
            <line x1="-11" y1="0" x2="11" y2="0" />
            <line x1="-6" y1="-6" x2="6" y2="6" strokeOpacity="0.65" />
            <line x1="6" y1="-6" x2="-6" y2="6" strokeOpacity="0.65" />
            <circle cx="0" cy="0" r="1.4" fill={accent} stroke="none" />
          </g>
          <circle cx="436" cy="148" r="1.1" fill={accent} stroke="none" />
          <circle cx="566" cy="126" r="1" fill={accent} stroke="none" />
          <circle cx="772" cy="122" r="1.2" fill={accent} stroke="none" />
          <circle cx="964" cy="242" r="1" fill={accent} stroke="none" />
          <circle cx="448" cy="520" r="1.2" fill={accent} stroke="none" />
          <circle cx="578" cy="482" r="1" fill={accent} stroke="none" />
        </g>
      </svg>

      {/* Layered-wing Celestial Angel with halo & softly fading gown hem */}
      <svg className="etch-svg etch-angel" viewBox="0 0 320 340" fill="none">
        <defs>
          <linearGradient id={fadeId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="white" stopOpacity="1" />
            <stop offset="68%" stopColor="white" stopOpacity="0.9" />
            <stop offset="100%" stopColor="white" stopOpacity="0" />
          </linearGradient>
          <mask id={maskId}>
            <rect x="0" y="0" width="320" height="340" fill={`url(#${fadeId})`} />
          </mask>
        </defs>
        <g mask={`url(#${maskId})`}>
          <ellipse cx="160" cy="84" rx="29" ry="9" stroke={accent} strokeWidth="0.95" strokeOpacity="0.88" />
          <ellipse cx="160" cy="84" rx="22" ry="6" stroke={accent} strokeWidth="0.5" strokeDasharray="2 4" strokeOpacity="0.6" />
          <g stroke={line} strokeLinecap="round" strokeLinejoin="round">
            <path d="M144 134 C118 96 76 74 28 70 C50 96 66 116 86 128 C58 122 38 118 18 118 C40 140 62 154 90 158 C66 160 48 164 34 170 C58 182 86 186 112 182 C92 192 78 202 68 214 C94 212 122 196 144 170" fill={fillSoft} strokeWidth="1.05" />
            <path d="M136 138 C110 108 82 94 52 88" strokeWidth="0.65" strokeOpacity="0.65" />
            <path d="M132 146 C104 128 74 122 44 126" strokeWidth="0.65" strokeOpacity="0.6" />
            <path d="M132 156 C104 152 78 156 54 166" strokeWidth="0.6" strokeOpacity="0.55" />
            <path d="M136 166 C114 174 96 186 84 202" strokeWidth="0.55" strokeOpacity="0.5" />
          </g>
          <g stroke={line} strokeLinecap="round" strokeLinejoin="round">
            <path d="M176 134 C202 96 244 74 292 70 C270 96 254 116 234 128 C262 122 282 118 302 118 C280 140 258 154 230 158 C254 160 272 164 286 170 C262 182 234 186 208 182 C228 192 242 202 252 214 C226 212 198 196 176 170" fill={fillSoft} strokeWidth="1.05" />
            <path d="M184 138 C210 108 238 94 268 88" strokeWidth="0.65" strokeOpacity="0.65" />
            <path d="M188 146 C216 128 246 122 276 126" strokeWidth="0.65" strokeOpacity="0.6" />
            <path d="M188 156 C216 152 242 156 266 166" strokeWidth="0.6" strokeOpacity="0.55" />
            <path d="M184 166 C206 174 224 186 236 202" strokeWidth="0.55" strokeOpacity="0.5" />
          </g>
          <g stroke={line} strokeLinecap="round" strokeLinejoin="round" strokeWidth="1">
            <circle cx="160" cy="108" r="10.5" fill={fillSoft} />
            <path d="M150 105 C144 114 142 126 146 136" strokeWidth="0.8" />
            <path d="M170 105 C176 114 178 126 174 136" strokeWidth="0.8" />
            <path d="M152 121 C142 128 136 142 138 158 C144 150 152 146 160 144 C168 146 176 150 182 158 C184 142 178 128 168 121" fill={fillSoft} />
            <path d="M154 146 C156 136 158 132 160 130 C162 132 164 136 166 146" stroke={accent} strokeWidth="0.85" />
            <path d="M142 162 C136 206 126 254 108 308" strokeWidth="0.95" />
            <path d="M178 162 C184 206 194 254 212 308" strokeWidth="0.95" />
            <path d="M152 170 C148 214 142 260 134 316" strokeWidth="0.65" strokeOpacity="0.6" />
            <path d="M168 170 C172 214 178 260 186 316" strokeWidth="0.65" strokeOpacity="0.6" />
            <path d="M160 174 C160 220 160 268 160 320" strokeWidth="0.55" strokeOpacity="0.45" />
          </g>
          <path d="M160 152 L162 158 L168 160 L162 162 L160 168 L158 162 L152 160 L158 158 Z" stroke={accent} fill={accent} fillOpacity="0.35" strokeWidth="0.7" />
        </g>
      </svg>

      {/* Drifting Winged Fairy with sparkle trail */}
      <svg className="etch-svg etch-fairy" viewBox="0 0 180 150" fill="none">
        <g stroke={line} strokeLinecap="round" strokeLinejoin="round">
          <path d="M74 62 C52 28 24 14 14 30 C8 44 34 64 68 68" fill={fillSoft} strokeWidth="0.95" />
          <path d="M68 66 C48 48 30 38 18 36" strokeWidth="0.5" strokeOpacity="0.55" />
          <path d="M72 72 C48 76 34 90 42 100 C50 108 68 94 76 76" fill={fillSoft} strokeWidth="0.85" />
          <circle cx="94" cy="46" r="6" fill={fillSoft} strokeWidth="0.95" />
          <path d="M88 44 C78 46 68 42 60 36" strokeWidth="0.75" strokeOpacity="0.7" />
          <path d="M90 54 C84 68 78 82 70 104 C82 98 92 98 100 108 C98 86 98 72 96 56" fill={fillSoft} strokeWidth="0.95" />
          <path d="M96 58 C108 56 122 50 134 42" strokeWidth="0.85" />
          <path d="M78 102 C74 114 68 126 60 134" strokeWidth="0.75" strokeOpacity="0.8" />
          <path d="M90 104 C90 116 88 128 84 138" strokeWidth="0.7" strokeOpacity="0.75" />
        </g>
        <path d="M136 40 C148 34 156 26 168 18" stroke={accent} strokeWidth="0.65" strokeDasharray="1.5 4" strokeLinecap="round" />
        <path d="M136 33 L137.5 38 L142.5 39.5 L137.5 41 L136 46 L134.5 41 L129.5 39.5 L134.5 38 Z" stroke={accent} fill={accent} fillOpacity="0.4" strokeWidth="0.65" />
        <path d="M156 20 L157 24 L161 25 L157 26 L156 30 L155 26 L151 25 L155 24 Z" stroke={accent} strokeWidth="0.6" />
        <circle cx="118" cy="70" r="1.2" fill={accent} />
        <circle cx="146" cy="54" r="1" fill={accent} />
      </svg>

      {/* Crescent Moon with hanging star charm */}
      <svg className="etch-svg etch-moon" viewBox="0 0 180 180" fill="none">
        <path d="M114 32 A56 56 0 1 0 144 128 A44 44 0 1 1 114 32 Z" stroke={accent} strokeWidth="1.05" fill={fillSoft} strokeLinejoin="round" />
        <path d="M106 42 A49 49 0 0 0 132 126" stroke={line} strokeWidth="0.55" strokeOpacity="0.55" strokeLinecap="round" />
        <line x1="112" y1="36" x2="112" y2="76" stroke={accent} strokeWidth="0.6" strokeDasharray="1.5 3" strokeOpacity="0.7" />
        <path d="M112 76 L114.2 83 L121.2 85.2 L114.2 87.4 L112 94.4 L109.8 87.4 L102.8 85.2 L109.8 83 Z" stroke={accent} fill={accent} fillOpacity="0.28" strokeWidth="0.75" />
        <path d="M138 62 L139.5 67 L144.5 68.5 L139.5 70 L138 75 L136.5 70 L131.5 68.5 L136.5 67 Z" stroke={accent} strokeWidth="0.7" />
      </svg>
    </div>
  );
}

/* ============================================================================
   Living Lily Garden Ground Components
   1. WhiteLilyGarden (dark mode): luminous white trumpet lilies in snow
   2. SpiderLilyGarden (light mode): reddish-maroon Higanbana spider lilies
   ============================================================================ */
function WhiteLilyBloom({ x, y, scale = 1, rot = 0 }: { x: number; y: number; scale?: number; rot?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${scale})`}>
      {/* Soft moonlit aura behind white blossom */}
      <circle cx="0" cy="-12" r="36" fill="rgba(237, 244, 252, 0.08)" />
      {/* Back petals */}
      <path d="M0 12 C-24 -6 -36 -30 -20 -52 C-4 -38 4 -14 0 12 Z" fill="#dce7f3" fillOpacity="0.88" stroke="#b9cce0" strokeWidth="0.7" />
      <path d="M0 12 C24 -6 36 -30 20 -52 C4 -38 -4 -14 0 12 Z" fill="#dce7f3" fillOpacity="0.88" stroke="#b9cce0" strokeWidth="0.7" />
      {/* Sweeping side petals */}
      <path d="M0 12 C-28 12 -50 -2 -52 -22 C-30 -24 -12 -8 0 12 Z" fill="#eef4fa" fillOpacity="0.94" stroke="#c3d4e6" strokeWidth="0.75" />
      <path d="M0 12 C28 12 50 -2 52 -22 C30 -24 12 -8 0 12 Z" fill="#eef4fa" fillOpacity="0.94" stroke="#c3d4e6" strokeWidth="0.75" />
      {/* Center radiant upright petal */}
      <path d="M0 14 C-12 -10 -12 -40 0 -58 C12 -40 12 -10 0 14 Z" fill="#f9fcff" stroke="#d0dfee" strokeWidth="0.8" />
      {/* Lower recurved lip petal */}
      <path d="M0 12 C-15 26 -16 40 0 46 C16 40 15 26 0 12 Z" fill="#e6eff8" fillOpacity="0.92" stroke="#bfd1e3" strokeWidth="0.7" />
      {/* Delicate central veins */}
      <path d="M0 8 L0 -44" stroke="#b4c8dc" strokeWidth="0.45" strokeOpacity="0.65" />
      <path d="M-2 8 C-18 -4 -30 -10 -42 -18" stroke="#b4c8dc" strokeWidth="0.4" strokeOpacity="0.55" />
      <path d="M2 8 C18 -4 30 -10 42 -18" stroke="#b4c8dc" strokeWidth="0.4" strokeOpacity="0.55" />
      {/* Warm pearl-gold stamens */}
      <g stroke="#e8d9c5" strokeWidth="0.9" strokeLinecap="round">
        <path d="M0 10 C-7 -8 -12 -20 -15 -31" />
        <path d="M0 10 C0 -12 0 -24 1 -36" />
        <path d="M0 10 C8 -6 14 -18 17 -28" />
        <ellipse cx="-15.5" cy="-32" rx="2.4" ry="1.3" transform="rotate(-35 -15.5 -32)" fill="#e8d9c5" />
        <ellipse cx="1" cy="-37.5" rx="2.4" ry="1.3" fill="#e8d9c5" />
        <ellipse cx="17.5" cy="-29" rx="2.4" ry="1.3" transform="rotate(32 17.5 -29)" fill="#e8d9c5" />
      </g>
    </g>
  );
}

function WhiteLilyGarden() {
  const stems: Array<{
    d: string; bx: number; by: number; scale: number; rot: number;
    leaves?: string[]; bud?: { x: number; y: number; rot: number }; delay: number; dur: string;
  }> = [
      {
        d: 'M68 290 C66 226 58 176 74 114', bx: 75, by: 108, scale: 0.96, rot: -10, delay: 40, dur: '7.4s',
        leaves: ['M64 236 C34 214 14 208 2 216 C26 234 46 240 64 236 Z', 'M68 228 C96 208 118 204 134 212 C110 228 88 234 68 228 Z'],
        bud: { x: 42, y: 158, rot: -32 }
      },
      {
        d: 'M162 290 C158 234 148 192 162 146', bx: 163, by: 140, scale: 0.78, rot: 14, delay: 160, dur: '8.2s',
        leaves: ['M156 244 C132 224 112 222 100 230 C120 242 140 246 156 244 Z']
      },
      {
        d: 'M256 290 C258 248 264 218 250 182', bx: 249, by: 176, scale: 0.66, rot: -16, delay: 260, dur: '7.8s',
        leaves: ['M256 248 C280 232 298 230 310 238 C290 248 272 252 256 248 Z']
      },
      {
        d: 'M468 290 C464 238 456 196 472 148', bx: 473, by: 142, scale: 0.76, rot: -8, delay: 190, dur: '8.6s',
        leaves: ['M464 242 C436 226 416 224 402 232 C424 242 446 246 464 242 Z', 'M468 234 C494 218 514 218 526 226 C504 236 486 240 468 234 Z']
      },
      {
        d: 'M556 290 C562 232 574 186 560 128', bx: 559, by: 122, scale: 0.88, rot: 10, delay: 90, dur: '7.6s',
        leaves: ['M562 236 C590 218 612 214 626 224 C602 236 580 242 562 236 Z'],
        bud: { x: 590, y: 172, rot: 28 }
      },
      { d: 'M642 290 C638 248 632 220 644 184', bx: 645, by: 178, scale: 0.62, rot: 20, delay: 340, dur: '8.9s' },
      {
        d: 'M1134 290 C1132 246 1126 214 1142 172', bx: 1143, by: 166, scale: 0.72, rot: -14, delay: 240, dur: '8.1s',
        leaves: ['M1132 242 C1106 224 1086 222 1072 230 C1094 242 1114 246 1132 242 Z']
      },
      {
        d: 'M1268 290 C1272 232 1282 184 1266 130', bx: 1265, by: 124, scale: 0.9, rot: -12, delay: 120, dur: '7.5s',
        leaves: ['M1270 236 C1242 218 1220 216 1206 224 C1228 238 1250 242 1270 236 Z', 'M1274 228 C1304 210 1326 208 1340 218 C1316 232 1294 236 1274 228 Z'],
        bud: { x: 1298, y: 176, rot: 30 }
      },
      {
        d: 'M1368 290 C1372 222 1384 170 1368 106', bx: 1367, by: 100, scale: 0.98, rot: 8, delay: 60, dur: '8.3s',
        leaves: ['M1370 232 C1398 212 1420 208 1434 216 C1410 232 1390 238 1370 232 Z']
      },
    ];

  return (
    <div className="lily-garden" aria-hidden="true">
      <svg className="lily-garden-svg" viewBox="0 0 1440 290" preserveAspectRatio="xMidYMax slice" fill="none">
        <defs>
          <linearGradient id="white-hill-back" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#172436" stopOpacity="0.72" />
            <stop offset="100%" stopColor="#090e16" stopOpacity="0.96" />
          </linearGradient>
          <linearGradient id="white-hill-front" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0f1826" stopOpacity="0.94" />
            <stop offset="100%" stopColor="#070c14" stopOpacity="1" />
          </linearGradient>
        </defs>

        {/* Soft rolling midnight garden meadow with faint moonlight ridge */}
        <path d="M0 242 C240 216 470 250 740 228 C1010 208 1220 240 1440 222 V290 H0 Z" fill="url(#white-hill-back)" />
        <path d="M0 242 C240 216 470 250 740 228 C1010 208 1220 240 1440 222" stroke="rgba(142, 220, 245, 0.16)" strokeWidth="1" />

        {/* Growing white lily stems */}
        {stems.map((s, idx) => (
          <g
            key={idx}
            className="garden-stem-grow"
            style={{ ['--grow-delay' as string]: `${s.delay}ms`, ['--sway-dur' as string]: s.dur }}
          >
            <path d={s.d} stroke="#4e6b78" strokeWidth="2.1" strokeLinecap="round" />
            {s.leaves?.map((ld, li) => (
              <path key={li} d={ld} fill="#253b4a" fillOpacity="0.9" stroke="#537282" strokeWidth="0.8" />
            ))}
            {s.bud && (
              <g transform={`translate(${s.bud.x} ${s.bud.y}) rotate(${s.bud.rot})`}>
                <path d="M0 10 C-9 -4 -8 -24 0 -34 C8 -24 9 -4 0 10 Z" fill="#dce8f4" stroke="#b5c9dc" strokeWidth="0.6" />
              </g>
            )}
            <WhiteLilyBloom x={s.bx} y={s.by} scale={s.scale} rot={s.rot} />
          </g>
        ))}

        {/* Foreground meadow ridge + swaying grass blades */}
        <path d="M0 264 C260 248 520 274 820 254 C1120 236 1280 260 1440 252 V290 H0 Z" fill="url(#white-hill-front)" />
        <g stroke="#395264" strokeWidth="1.25" strokeLinecap="round" fill="none">
          {[32, 88, 128, 210, 310, 376, 434, 514, 608, 696, 860, 996, 1086, 1188, 1244, 1326, 1404].map((gx, i) => (
            <path
              key={gx}
              className="garden-grass-tuft"
              style={{ ['--grow-delay' as string]: `${(i % 6) * 140}ms` }}
              d={`M${gx} 290 C${gx - 6} ${266 - (i % 3) * 8} ${gx + (i % 2 ? 10 : -12)} ${250 - (i % 3) * 6} ${gx + (i % 2 ? 14 : -16)} ${236 - (i % 3) * 7}`}
            />
          ))}
        </g>
      </svg>
    </div>
  );
}

/* Reddish-Maroon Spider Lily (Lycoris radiata / Higanbana) */
function SpiderLilyBloom({ x, y, scale = 1, rot = 0 }: { x: number; y: number; scale?: number; rot?: number }) {
  const petalAngles = [-148, -112, -76, -38, 22, 62, 106, 146];
  const stamenAngles = [-124, -102, -80, -58, -36, -14, 8, 30, 52, 74, 96, 118];

  return (
    <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${scale})`}>
      {/* Soft warm crimson halo behind burst */}
      <circle cx="0" cy="-6" r="36" fill="rgba(139, 28, 42, 0.08)" />
      {/* Recurved wavy reddish-maroon spider petals arching gracefully outward */}
      {petalAngles.map((deg, idx) => {
        const dark = idx % 2 === 0;
        const fill = dark ? '#781625' : '#962133';
        const edge = dark ? '#4d0d17' : '#681220';
        const curl = idx % 2 === 0 ? -1 : 1;
        return (
          <path
            key={`p-${deg}`}
            transform={`rotate(${deg})`}
            d={`M0 0 C${-3.4 * curl} -11 ${2.6 * curl} -20 ${-3.8 * curl} -30 C${-6.2 * curl} -37 ${-1.5 * curl} -43 ${4.8 * curl} -39 C${2.2 * curl} -35 ${-0.2 * curl} -31 ${1.8 * curl} -24 C${3.8 * curl} -16 ${1.6 * curl} -8 0 0 Z`}
            fill={fill}
            fillOpacity="0.93"
            stroke={edge}
            strokeWidth="0.45"
          />
        );
      })}
      {/* Sweeping long spider stamens arcing dramatically past the petals */}
      <g fill="none" strokeLinecap="round">
        {stamenAngles.map((deg, idx) => {
          const dir = idx % 2 === 0 ? -1 : 1;
          const len = 56 + (idx % 3) * 9;
          const tipX = dir * (16 + (idx % 2) * 5);
          return (
            <g key={`s-${deg}`} transform={`rotate(${deg})`}>
              <path
                d={`M0 0 C${dir * 3} ${-len * 0.36} ${dir * 9} ${-len * 0.72} ${tipX} ${-len}`}
                stroke={idx % 3 === 0 ? '#a62a3a' : '#7a1626'}
                strokeWidth="1.05"
              />
              <ellipse
                cx={tipX}
                cy={-len}
                rx="1.9"
                ry="1.25"
                transform={`rotate(${dir * 28} ${tipX} ${-len})`}
                fill="#dfb76c"
              />
            </g>
          );
        })}
      </g>
      {/* Compact maroon receptacle crown */}
      <circle cx="0" cy="0" r="3.6" fill="#4c0d17" />
    </g>
  );
}

function SpiderLilyGarden() {
  const stems: Array<{
    d: string; bx: number; by: number; scale: number; rot: number;
    delay: number; dur: string;
  }> = [
      { d: 'M62 290 C58 228 52 174 68 112', bx: 68, by: 112, scale: 1.0, rot: -6, delay: 40, dur: '7.2s' },
      { d: 'M154 290 C148 238 140 198 156 156', bx: 156, by: 156, scale: 0.78, rot: 12, delay: 170, dur: '8.1s' },
      { d: 'M246 290 C248 250 254 218 240 186', bx: 240, by: 186, scale: 0.66, rot: -14, delay: 290, dur: '7.6s' },
      { d: 'M468 290 C464 238 456 196 474 148', bx: 474, by: 148, scale: 0.78, rot: -8, delay: 200, dur: '8.4s' },
      { d: 'M558 290 C564 230 574 182 558 124', bx: 558, by: 124, scale: 0.92, rot: 8, delay: 90, dur: '7.5s' },
      { d: 'M644 290 C638 248 632 218 646 184', bx: 646, by: 184, scale: 0.64, rot: 18, delay: 350, dur: '8.7s' },
      { d: 'M1132 290 C1130 246 1124 214 1140 176', bx: 1140, by: 176, scale: 0.72, rot: -10, delay: 240, dur: '8.0s' },
      { d: 'M1268 290 C1272 232 1280 186 1264 134', bx: 1264, by: 134, scale: 0.92, rot: -10, delay: 120, dur: '7.3s' },
      { d: 'M1368 290 C1372 222 1384 168 1368 106', bx: 1368, by: 106, scale: 1.0, rot: 6, delay: 60, dur: '8.2s' },
    ];

  return (
    <div className="lily-garden" aria-hidden="true">
      <svg className="lily-garden-svg" viewBox="0 0 1440 290" preserveAspectRatio="xMidYMax slice" fill="none">
        <defs>
          <linearGradient id="garden-hill-back" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#8c9c7d" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#657858" stopOpacity="0.46" />
          </linearGradient>
          <linearGradient id="garden-hill-front" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#5e7252" stopOpacity="0.52" />
            <stop offset="100%" stopColor="#46583d" stopOpacity="0.68" />
          </linearGradient>
          <linearGradient id="spider-stalk" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" stopColor="#465b3f" />
            <stop offset="72%" stopColor="#525d42" />
            <stop offset="100%" stopColor="#6c2a30" />
          </linearGradient>
        </defs>

        {/* Warm sunlit rolling meadow hills */}
        <path d="M0 242 C240 216 470 250 740 228 C1010 208 1220 240 1440 222 V290 H0 Z" fill="url(#garden-hill-back)" />

        {/* Growing reddish-maroon spider lily stalks & blooms */}
        {stems.map((s, idx) => (
          <g
            key={idx}
            className="garden-stem-grow"
            style={{ ['--grow-delay' as string]: `${s.delay}ms`, ['--sway-dur' as string]: s.dur }}
          >
            <path d={s.d} stroke="url(#spider-stalk)" strokeWidth="2.1" strokeLinecap="round" />
            <SpiderLilyBloom x={s.bx} y={s.by} scale={s.scale} rot={s.rot} />
          </g>
        ))}

        {/* Foreground mossy garden ridge & swaying blades */}
        <path d="M0 264 C260 248 520 274 820 254 C1120 236 1280 260 1440 252 V290 H0 Z" fill="url(#garden-hill-front)" />
        <g stroke="#3d5236" strokeOpacity="0.72" strokeWidth="1.25" strokeLinecap="round" fill="none">
          {[32, 88, 128, 210, 310, 376, 434, 514, 608, 696, 860, 996, 1086, 1188, 1244, 1326, 1404].map((gx, i) => (
            <path
              key={gx}
              className="garden-grass-tuft"
              style={{ ['--grow-delay' as string]: `${(i % 6) * 140}ms` }}
              d={`M${gx} 290 C${gx - 6} ${266 - (i % 3) * 8} ${gx + (i % 2 ? 10 : -12)} ${250 - (i % 3) * 6} ${gx + (i % 2 ? 14 : -16)} ${236 - (i % 3) * 7}`}
            />
          ))}
        </g>
      </svg>
    </div>
  );
}

/* ============================================================================
   Atmosphere 1: Enchanted Garden (Light Mode — dawn)
   Clean parchment sky, morning sunlight, swaying olive branches, celestial
   fine-line art, wind-driven petals/leaves & growing maroon spider lilies!
   ============================================================================ */
type WindParticleKind = 'pollen' | 'petal' | 'leaf';
interface WindParticle {
  kind: WindParticleKind;
  depth: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  angle: number;
  angularVel: number;
  tilt: number;
  tiltSpeed: number;
  phase: number;
  alpha: number;
  color: string;
  strokeColor: string;
}

const LEAF_PALETTE = [
  { fill: '#6c8062', stroke: '#4d6044' },
  { fill: '#7f9171', stroke: '#5c6f50' },
  { fill: '#5b6f53', stroke: '#3f5038' },
  { fill: '#8e966c', stroke: '#69704c' },
  { fill: '#9f915d', stroke: '#776b3e' },
];
const PETAL_PALETTE = [
  { fill: '#f7f1e3', stroke: '#d9cbb0' },
  { fill: '#efe4d0', stroke: '#cfc0a2' },
  { fill: '#e8dcc8', stroke: '#cbb89b' },
  { fill: '#f2e8da', stroke: '#d4c3ab' },
];
const POLLEN_PALETTE = ['#e5cf9a', '#f2e5c4', '#d8be82', '#f7efe0'];

function rand(min: number, max: number): number { return min + Math.random() * (max - min); }
function pick<T>(items: T[]): T { return items[Math.floor(Math.random() * items.length)]; }

function createWindParticles(width: number, height: number, compact = false): WindParticle[] {
  const areaScale = Math.min(1.25, Math.max(0.55, (width * height) / (1440 * 900)));
  const count = compact ? Math.round(16 * areaScale + 8) : Math.round(48 * areaScale + 18);
  const particles: WindParticle[] = [];
  for (let i = 0; i < count; i++) {
    const roll = Math.random();
    const kind: WindParticleKind = roll < 0.42 ? 'pollen' : roll < 0.72 ? 'petal' : 'leaf';
    const depth = kind === 'pollen' ? rand(0.1, 0.72) : kind === 'petal' ? rand(0.35, 1) : rand(0.28, 0.96);
    if (kind === 'pollen') {
      particles.push({ kind, depth, x: rand(-20, width + 20), y: rand(-20, height + 20), vx: rand(6, 18) * (0.5 + depth * 0.6), vy: rand(-8, 6), size: rand(1.1, 2.8) * (0.7 + depth * 0.55), angle: 0, angularVel: 0, tilt: rand(0, Math.PI * 2), tiltSpeed: rand(0.6, 1.5), phase: rand(0, Math.PI * 2), alpha: rand(0.22, 0.56), color: pick(POLLEN_PALETTE), strokeColor: 'transparent' });
    } else if (kind === 'petal') {
      const swatch = pick(PETAL_PALETTE);
      particles.push({ kind, depth, x: rand(-40, width + 40), y: rand(-40, height + 40), vx: rand(12, 28) * (0.6 + depth * 0.65), vy: rand(10, 24) * (0.55 + depth * 0.6), size: (compact ? rand(4.5, 7.5) : rand(6, 11.5)) * (0.62 + depth * 0.58), angle: rand(0, Math.PI * 2), angularVel: rand(-0.7, 0.7), tilt: rand(0, Math.PI * 2), tiltSpeed: rand(1.2, 2.6), phase: rand(0, Math.PI * 2), alpha: rand(0.38, 0.78) * (0.55 + depth * 0.45), color: swatch.fill, strokeColor: swatch.stroke });
    } else {
      const swatch = pick(LEAF_PALETTE);
      particles.push({ kind, depth, x: rand(-50, width + 50), y: rand(-50, height + 50), vx: rand(14, 32) * (0.55 + depth * 0.68), vy: rand(8, 20) * (0.5 + depth * 0.55), size: (compact ? rand(6.5, 10) : rand(9, 17)) * (0.58 + depth * 0.62), angle: rand(-0.8, 0.8), angularVel: rand(-0.55, 0.55), tilt: rand(0, Math.PI * 2), tiltSpeed: rand(0.9, 2.0), phase: rand(0, Math.PI * 2), alpha: rand(0.28, 0.66) * (0.5 + depth * 0.5), color: swatch.fill, strokeColor: swatch.stroke });
    }
  }
  return particles;
}

function drawWindParticle(ctx: CanvasRenderingContext2D, p: WindParticle, time: number): void {
  ctx.save();
  ctx.translate(p.x, p.y);
  if (p.kind === 'pollen') {
    const shimmer = 0.72 + Math.sin(time * p.tiltSpeed + p.phase) * 0.28;
    ctx.globalAlpha = p.alpha * shimmer;
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, p.size * 2.2);
    grad.addColorStop(0, p.color);
    grad.addColorStop(1, 'rgba(242, 229, 196, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(0, 0, p.size * 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    return;
  }
  ctx.rotate(p.angle);
  ctx.scale(1, 0.28 + Math.abs(Math.cos(p.tilt)) * 0.72);
  ctx.globalAlpha = p.alpha;
  const s = p.size;
  ctx.fillStyle = p.color;
  ctx.strokeStyle = p.strokeColor;
  if (p.kind === 'petal') {
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.45);
    ctx.bezierCurveTo(s * 0.75, -s * 0.85, s * 1.15, -s * 0.05, 0, s * 0.75);
    ctx.bezierCurveTo(-s * 1.15, -s * 0.05, -s * 0.75, -s * 0.85, 0, -s * 0.45);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  } else {
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(-s * 0.9, 0);
    ctx.quadraticCurveTo(-s * 0.12, -s * 0.46, s * 0.9, 0);
    ctx.quadraticCurveTo(-s * 0.12, s * 0.46, -s * 0.9, 0);
    ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-s * 0.72, 0); ctx.lineTo(s * 0.65, 0);
    ctx.globalAlpha = p.alpha * 0.55; ctx.stroke();
  }
  ctx.restore();
}

const GARDEN_ETCH_PALETTE: EtchPalette = {
  line: 'rgba(84, 102, 74, 0.52)',
  accent: 'rgba(169, 134, 72, 0.62)',
  fillSoft: 'rgba(255, 250, 236, 0.28)',
  opacity: 0.72,
};

export function GardenAtmosphere({ pointerRef, reducedMotion }: { pointerRef: React.RefObject<PointerFieldState>; reducedMotion: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const topLeftBranchRef = useRef<SVGSVGElement | null>(null);
  const bottomRightBranchRef = useRef<SVGSVGElement | null>(null);
  const lowerLeftSprigRef = useRef<SVGSVGElement | null>(null);
  const sunShaftsRef = useRef<HTMLDivElement | null>(null);
  const etchRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !parent || !ctx) return;

    let width = parent.clientWidth || window.innerWidth;
    let height = parent.clientHeight || window.innerHeight;
    const resize = () => {
      width = parent.clientWidth || window.innerWidth;
      height = parent.clientHeight || window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    let particles = createWindParticles(width, height, width < 640);
    if (reducedMotion) {
      ctx.clearRect(0, 0, width, height);
      for (const p of particles) drawWindParticle(ctx, p, 0);
      return;
    }
    const ro = new ResizeObserver(() => { resize(); particles = createWindParticles(width, height, width < 640); });
    ro.observe(parent);

    let rafId = 0, lastTime = performance.now(), elapsed = 0, smoothedWindX = 0, smoothedWindY = 0;
    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (document.hidden) { lastTime = now; return; }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now; elapsed += dt;

      const ptr = pointerRef.current;
      const sinceMove = now - ptr.lastMoveAt;
      if (!(ptr.active && sinceMove < 220)) {
        const decay = Math.exp(-3.4 * dt);
        ptr.vx *= decay; ptr.vy *= decay;
      }
      const rect = canvas.getBoundingClientRect();
      const pointerX = ptr.x - rect.left, pointerY = ptr.y - rect.top;
      const pointerActive = ptr.active && sinceMove < 450;

      const targetWindX = Math.sin(elapsed * 0.34) * 18 + Math.sin(elapsed * 0.88) * 7 + Math.max(-180, Math.min(180, ptr.vx * 0.14));
      const targetWindY = Math.cos(elapsed * 0.27) * 6 + Math.max(-90, Math.min(90, ptr.vy * 0.08));
      const windEase = 1 - Math.exp(-2.2 * dt);
      smoothedWindX += (targetWindX - smoothedWindX) * windEase;
      smoothedWindY += (targetWindY - smoothedWindY) * windEase;

      ctx.clearRect(0, 0, width, height);
      const margin = 56;
      for (const p of particles) {
        const df = 0.42 + p.depth * 0.78;
        let tvx = ((p.kind === 'pollen' ? 10 : p.kind === 'petal' ? 18 : 22) + smoothedWindX * 0.62) * df + Math.sin(elapsed * 0.55 + p.phase + p.y * 0.004) * 14 * df;
        let tvy = ((p.kind === 'pollen' ? -3 : p.kind === 'petal' ? 16 : 12) + smoothedWindY * 0.42) * df + Math.cos(elapsed * 0.72 + p.phase * 1.3 + p.x * 0.003) * 11 * df;
        if (pointerActive && p.kind !== 'pollen') {
          const dx = p.x - pointerX, dy = p.y - pointerY, distSq = dx * dx + dy * dy;
          if (distSq < 180 * 180 && distSq > 1) {
            const dist = Math.sqrt(distSq), falloff = (1 - dist / 180) * (1 - dist / 180) * p.depth;
            tvx += ptr.vx * 0.24 * falloff + (dx / dist) * 26 * falloff;
            tvy += ptr.vy * 0.24 * falloff + (dy / dist) * 18 * falloff;
            p.angularVel += (ptr.vx * 0.0009 * falloff - p.angularVel * 0.2) * dt * 4;
          }
        }
        const blend = 1 - Math.exp(-(p.kind === 'pollen' ? 1.8 : 2.5) * dt);
        p.vx += (tvx - p.vx) * blend; p.vy += (tvy - p.vy) * blend;
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.tilt += p.tiltSpeed * dt * (1 + Math.min(1.6, Math.hypot(p.vx, p.vy) * 0.006));
        p.angularVel += (Math.sin(elapsed * 0.9 + p.phase) * 0.35 - p.angularVel) * (1 - Math.exp(-1.1 * dt));
        p.angle += p.angularVel * dt + p.vx * 0.00045 * dt;
        if (p.x > width + margin) { p.x = -margin; p.y = rand(-margin * 0.4, height + margin * 0.4); }
        else if (p.x < -margin) { p.x = width + margin; p.y = rand(-margin * 0.4, height + margin * 0.4); }
        if (p.y > height + margin) { p.y = -margin; p.x = rand(-margin * 0.4, width + margin * 0.4); }
        else if (p.y < -margin) { p.y = height + margin; p.x = rand(-margin * 0.4, width + margin * 0.4); }
        drawWindParticle(ctx, p, elapsed);
      }
      const sx = Math.max(-1.6, Math.min(1.6, smoothedWindX / 45 + ptr.nx * 0.14));
      const sy = Math.max(-1.2, Math.min(1.2, smoothedWindY / 40 + ptr.ny * 0.1));
      if (topLeftBranchRef.current) topLeftBranchRef.current.style.transform = `translate3d(${sx * 7}px, ${sy * 4}px, 0) rotate(${sx * 2.4}deg)`;
      if (bottomRightBranchRef.current) bottomRightBranchRef.current.style.transform = `translate3d(${sx * 9}px, ${sy * 5}px, 0) rotate(${sx * -2.2}deg)`;
      if (lowerLeftSprigRef.current) lowerLeftSprigRef.current.style.transform = `translate3d(${sx * 5}px, ${sy * 3}px, 0) rotate(${sx * 1.9}deg)`;
      if (sunShaftsRef.current) sunShaftsRef.current.style.transform = `translate3d(${sx * -10}px, ${sy * -4}px, 0) rotate(${sx * 0.7}deg)`;
      if (etchRef.current) etchRef.current.style.transform = `translate3d(${ptr.nx * -7}px, ${ptr.ny * -5}px, 0)`;
    };
    rafId = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(rafId); ro.disconnect(); };
  }, [pointerRef, reducedMotion]);

  return (
    <div className="realm-atmosphere realm-atmosphere--garden" aria-hidden="true">
      <div className="garden-sky" />

      <div className="garden-sunbeams" ref={sunShaftsRef}>
        <div className="garden-sunbeam garden-sunbeam--1" />
        <div className="garden-sunbeam garden-sunbeam--2" />
        <div className="garden-sunbeam garden-sunbeam--3" />
      </div>

      <div className="garden-sun-bloom" />

      <CelestialLineArt palette={GARDEN_ETCH_PALETTE} layerRef={etchRef} />

      <SpiderLilyGarden />

      <svg className="garden-horizon" viewBox="0 0 1440 260" preserveAspectRatio="none" fill="none">
        <path d="M0 175 C210 125 390 198 640 165 C890 132 1080 105 1440 148 V260 H0 Z" fill="#8c9c7d" fillOpacity="0.16" />
        <path d="M0 205 C260 155 510 220 790 185 C1060 150 1260 178 1440 170 V260 H0 Z" fill="#5c6f52" fillOpacity="0.14" />
      </svg>

      <svg ref={topLeftBranchRef} className="garden-branch garden-branch--top-left" viewBox="0 0 420 340" fill="none">
        <g stroke="#495b41" strokeLinecap="round" strokeLinejoin="round">
          <path d="M-20 -10 C55 30 120 76 196 142 C240 180 282 212 332 232" strokeWidth="1.6" strokeOpacity="0.52" />
          <path d="M98 62 C132 48 175 44 218 54" strokeWidth="1.1" strokeOpacity="0.4" />
          <path d="M168 118 C154 156 150 198 164 236" strokeWidth="1.05" strokeOpacity="0.38" />
        </g>
        <g fill="#5f7456" fillOpacity="0.34" stroke="#3f5238" strokeWidth="0.6" strokeOpacity="0.4">
          <path d="M52 24 C36 44 38 66 56 76 C68 58 68 38 52 24 Z" />
          <path d="M84 44 C104 28 128 28 142 40 C124 54 102 56 84 44 Z" />
          <path d="M114 70 C94 88 92 114 108 128 C122 108 126 86 114 70 Z" />
          <path d="M148 52 C164 30 188 26 204 38 C188 54 166 58 148 52 Z" />
          <path d="M190 54 C208 38 232 38 244 50 C226 62 206 64 190 54 Z" />
          <path d="M164 134 C140 132 122 146 116 164 C138 166 156 154 164 134 Z" />
          <path d="M160 168 C138 176 128 196 134 214 C152 204 162 186 160 168 Z" />
          <path d="M214 156 C228 134 252 128 268 138 C252 156 232 162 214 156 Z" />
        </g>
        <g>
          <circle cx="192" cy="142" r="9" fill="#faf4e6" fillOpacity="0.82" stroke="#c8b48e" strokeWidth="0.6" />
          <circle cx="192" cy="142" r="2.6" fill="#c19a4f" />
          <circle cx="122" cy="54" r="6" fill="#faf4e6" fillOpacity="0.74" stroke="#c8b48e" strokeWidth="0.5" />
          <circle cx="122" cy="54" r="1.8" fill="#c19a4f" />
        </g>
      </svg>

      <svg ref={bottomRightBranchRef} className="garden-branch garden-branch--bottom-right" viewBox="0 0 420 340" fill="none">
        <g stroke="#495b41" strokeLinecap="round">
          <path d="M440 350 C362 296 296 242 226 172 C180 126 144 96 96 76" strokeWidth="1.6" strokeOpacity="0.5" />
          <path d="M308 248 C264 252 222 246 184 230" strokeWidth="1.05" strokeOpacity="0.38" />
        </g>
        <g fill="#6d8161" fillOpacity="0.32" stroke="#42543b" strokeWidth="0.6" strokeOpacity="0.4">
          <path d="M342 280 C358 254 356 232 338 220 C324 238 326 262 342 280 Z" />
          <path d="M294 252 C278 272 254 276 238 264 C254 248 274 244 294 252 Z" />
          <path d="M236 242 C214 252 192 246 180 232 C198 222 220 226 236 242 Z" />
          <path d="M204 150 C208 126 196 104 176 96 C172 118 184 140 204 150 Z" />
          <path d="M168 118 C144 126 122 120 110 104 C128 96 150 100 168 118 Z" />
        </g>
        <g>
          <circle cx="222" cy="170" r="8.5" fill="#faf4e6" fillOpacity="0.82" stroke="#c8b48e" strokeWidth="0.6" />
          <circle cx="222" cy="170" r="2.4" fill="#c19a4f" />
        </g>
      </svg>

      <svg ref={lowerLeftSprigRef} className="garden-branch garden-branch--lower-left" viewBox="0 0 240 260" fill="none">
        <path d="M-10 270 C36 200 78 144 132 82" stroke="#53684b" strokeOpacity="0.32" strokeWidth="1.2" strokeLinecap="round" />
        <g fill="#738767" fillOpacity="0.24" stroke="#46593e" strokeWidth="0.5" strokeOpacity="0.28">
          <path d="M36 206 C18 190 16 170 28 158 C38 172 42 190 36 206 Z" />
          <path d="M46 196 C66 196 82 184 88 168 C68 168 54 178 46 196 Z" />
          <path d="M72 160 C56 144 56 124 68 112 C78 126 80 144 72 160 Z" />
        </g>
      </svg>

      <canvas ref={canvasRef} className="atmosphere-canvas" />
    </div>
  );
}

/* ============================================================================
   Atmosphere 2: Midnight Snow (Dark Mode — matches HomeScreen #090e16 theme)
   Pure home-screen colors + interactive falling snowflakes only. No art.
   ============================================================================ */
type SnowParticleKind = 'far-flake' | 'mid-flake' | 'crystal';
interface SnowParticle {
  kind: SnowParticleKind;
  depth: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  baseVy: number;
  size: number;
  angle: number;
  angularVel: number;
  phase: number;
  wobbleAmp: number;
  wobbleSpeed: number;
  alpha: number;
}

function createSnowParticles(width: number, height: number, compact = false): SnowParticle[] {
  const areaScale = Math.min(1.25, Math.max(0.55, (width * height) / (1440 * 900)));
  const count = compact ? Math.round(24 * areaScale + 12) : Math.round(74 * areaScale + 32);
  const particles: SnowParticle[] = [];
  for (let i = 0; i < count; i++) {
    const roll = Math.random();
    const kind: SnowParticleKind = roll < 0.48 ? 'far-flake' : roll < 0.86 ? 'mid-flake' : 'crystal';
    if (kind === 'far-flake') {
      particles.push({ kind, depth: rand(0.06, 0.3), x: rand(0, width), y: rand(0, height), vx: rand(-3, 3), vy: rand(10, 20), baseVy: rand(10, 20), size: rand(0.75, 1.5), angle: 0, angularVel: 0, phase: rand(0, Math.PI * 2), wobbleAmp: rand(3, 8), wobbleSpeed: rand(0.4, 0.85), alpha: rand(0.18, 0.4) });
    } else if (kind === 'mid-flake') {
      const depth = rand(0.35, 0.82), baseVy = rand(18, 34) * (0.65 + depth * 0.55);
      particles.push({ kind, depth, x: rand(0, width), y: rand(0, height), vx: rand(-5, 5), vy: baseVy, baseVy, size: (compact ? rand(1.4, 2.5) : rand(1.6, 3.2)) * (0.7 + depth * 0.48), angle: 0, angularVel: 0, phase: rand(0, Math.PI * 2), wobbleAmp: rand(8, 18), wobbleSpeed: rand(0.65, 1.3), alpha: rand(0.28, 0.62) * (0.55 + depth * 0.45) });
    } else {
      const depth = rand(0.62, 1), baseVy = rand(18, 30) * (0.7 + depth * 0.45);
      particles.push({ kind, depth, x: rand(0, width), y: rand(0, height), vx: 0, vy: baseVy, baseVy, size: compact ? rand(3.5, 5.2) : rand(4.8, 8.2), angle: rand(0, Math.PI * 2), angularVel: rand(-0.28, 0.28), phase: rand(0, Math.PI * 2), wobbleAmp: rand(10, 20), wobbleSpeed: rand(0.55, 1.05), alpha: rand(0.24, 0.52) });
    }
  }
  return particles;
}

function drawSnowParticle(ctx: CanvasRenderingContext2D, p: SnowParticle): void {
  ctx.save();
  ctx.translate(p.x, p.y);
  if (p.kind === 'crystal') {
    ctx.rotate(p.angle); ctx.globalAlpha = p.alpha; ctx.strokeStyle = '#dceaf5'; ctx.lineWidth = 0.72; ctx.lineCap = 'round';
    const r = p.size;
    for (let i = 0; i < 6; i++) {
      ctx.save(); ctx.rotate((i * Math.PI) / 3);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -r);
      ctx.moveTo(0, -r * 0.58); ctx.lineTo(-r * 0.24, -r * 0.76);
      ctx.moveTo(0, -r * 0.58); ctx.lineTo(r * 0.24, -r * 0.76);
      ctx.stroke(); ctx.restore();
    }
    ctx.restore(); return;
  }
  ctx.globalAlpha = p.alpha;
  if (p.kind === 'far-flake') {
    ctx.fillStyle = '#d3e1ee'; ctx.beginPath(); ctx.arc(0, 0, p.size, 0, Math.PI * 2); ctx.fill();
  } else {
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, p.size * 1.6);
    grad.addColorStop(0, 'rgba(237, 242, 247, 0.94)');
    grad.addColorStop(0.55, 'rgba(142, 220, 245, 0.36)');
    grad.addColorStop(1, 'rgba(142, 220, 245, 0)');
    ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(0, 0, p.size * 1.6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

const MIDNIGHT_ETCH_PALETTE: EtchPalette = {
  line: 'rgba(182, 206, 228, 0.5)',
  accent: 'rgba(142, 220, 245, 0.68)',
  fillSoft: 'rgba(142, 220, 245, 0.05)',
  opacity: 0.85,
};

export function MidnightAtmosphere({ pointerRef, reducedMotion }: { pointerRef: React.RefObject<PointerFieldState>; reducedMotion: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const etchRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !parent || !ctx) return;

    let width = parent.clientWidth || window.innerWidth;
    let height = parent.clientHeight || window.innerHeight;
    const resize = () => {
      width = parent.clientWidth || window.innerWidth;
      height = parent.clientHeight || window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    let particles = createSnowParticles(width, height, width < 640);
    if (reducedMotion) {
      ctx.clearRect(0, 0, width, height);
      for (const p of particles) drawSnowParticle(ctx, p);
      return;
    }
    const ro = new ResizeObserver(() => { resize(); particles = createSnowParticles(width, height, width < 640); });
    ro.observe(parent);

    let rafId = 0, lastTime = performance.now(), elapsed = 0, gustX = 0;
    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (document.hidden) { lastTime = now; return; }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now; elapsed += dt;

      const ptr = pointerRef.current;
      const sinceMove = now - ptr.lastMoveAt;
      if (!(ptr.active && sinceMove < 220)) {
        const decay = Math.exp(-3.2 * dt);
        ptr.vx *= decay; ptr.vy *= decay;
      }
      const rect = canvas.getBoundingClientRect();
      const pointerX = ptr.x - rect.left, pointerY = ptr.y - rect.top;
      const pointerActive = ptr.active && !ptr.isTouch && sinceMove < 900;

      gustX += (Math.sin(elapsed * 0.25) * 14 + Math.cos(elapsed * 0.62) * 5 + Math.max(-130, Math.min(130, ptr.vx * 0.1)) - gustX) * (1 - Math.exp(-2.1 * dt));
      if (etchRef.current) etchRef.current.style.transform = `translate3d(${ptr.nx * -8}px, ${ptr.ny * -5}px, 0)`;

      ctx.clearRect(0, 0, width, height);
      const margin = 28;
      for (const p of particles) {
        const interactivity = p.kind === 'far-flake' ? 0.06 : p.depth;
        let tvx = Math.sin(elapsed * p.wobbleSpeed + p.phase) * p.wobbleAmp * (0.4 + p.depth * 0.6) + gustX * 0.32 * interactivity;
        let tvy = p.baseVy;
        if (pointerActive && interactivity > 0.15) {
          const dx = p.x - pointerX, dy = p.y - pointerY, distSq = dx * dx + dy * dy;
          if (distSq < 155 * 155 && distSq > 4) {
            const dist = Math.sqrt(distSq), norm = 1 - dist / 155, force = norm * norm * interactivity;
            tvx += (dx / dist) * 72 * force + ptr.vx * 0.16 * force - (dy / dist) * 18 * force;
            tvy += (dy / dist) * 46 * force + ptr.vy * 0.12 * force;
          }
        }
        const blend = 1 - Math.exp(-3.1 * dt);
        p.vx += (tvx - p.vx) * blend; p.vy += (tvy - p.vy) * blend;
        p.x += p.vx * dt; p.y += p.vy * dt; p.angle += p.angularVel * dt;
        if (p.y > height + margin) { p.y = -margin; p.x = rand(-margin * 0.5, width + margin * 0.5); }
        if (p.x > width + margin) p.x = -margin; else if (p.x < -margin) p.x = width + margin;
        drawSnowParticle(ctx, p);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(rafId); ro.disconnect(); };
  }, [pointerRef, reducedMotion]);

  return (
    <div className="realm-atmosphere realm-atmosphere--midnight" aria-hidden="true">
      <div className="midnight-sky" />
      <CelestialLineArt palette={MIDNIGHT_ETCH_PALETTE} layerRef={etchRef} />
      <WhiteLilyGarden />
      <canvas ref={canvasRef} className="atmosphere-canvas" />
    </div>
  );
}

/* ============================================================================
   Reactive Guardian Star
   ============================================================================ */
function GuardianStar({
  mood, typingRatio, pulseKey, spinCount, compact = false, onTap,
}: {
  mood: GuardianMood; typingRatio: number; pulseKey: number; spinCount: number; compact?: boolean; onTap?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const pupilX = useSpring(rawX, { stiffness: 260, damping: 22 });
  const pupilY = useSpring(rawY, { stiffness: 260, damping: 22 });

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (mood === 'privacy') return;
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const dx = e.clientX - (rect.left + rect.width * 0.5);
      const dy = e.clientY - (rect.top + rect.height * 0.5);
      const dist = Math.hypot(dx, dy) || 1;
      const factor = Math.min(1, dist / 240);
      rawX.set((dx / dist) * 4.2 * factor);
      rawY.set((dy / dist) * 4.2 * factor);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [mood, rawX, rawY]);

  useEffect(() => {
    if (mood === 'typing') { rawX.set(-3.2 + typingRatio * 6.4); rawY.set(1.4); }
    else if (mood === 'privacy') { rawX.set(0); rawY.set(0); }
    else if (mood === 'peeking') { rawX.set(2.4); rawY.set(-0.6); }
  }, [mood, typingRatio, rawX, rawY]);

  const starRotate = spinCount * 90 + (mood === 'success' ? 180 : mood === 'privacy' ? -22 : 0);
  const coreScale = mood === 'privacy' ? 0.15 : mood === 'peeking' ? 0.72 : mood === 'ready' ? 1.25 : 1;

  return (
    <motion.div
      ref={containerRef}
      className={`guardian-lens ${compact ? 'guardian-lens-compact' : ''}`}
      onClick={(e) => { e.stopPropagation(); onTap?.(); }}
      whileHover={{ scale: 1.06 }}
      whileTap={{ scale: 0.92 }}
      transition={TACTILE_SPRING}
      role="button"
      tabIndex={0}
      aria-label="Tohu star emblem — click to pulse"
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTap?.(); } }}
    >
      <AnimatePresence>
        {pulseKey > 0 && (
          <motion.span
            key={pulseKey}
            className="guardian-ring"
            initial={{ opacity: 0.72, scale: 0.85 }}
            animate={{ opacity: 0, scale: 1.58 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.58, ease: [0.22, 1, 0.36, 1] }}
          />
        )}
      </AnimatePresence>

      <motion.svg
        viewBox="0 0 24 24"
        fill="none"
        className="guardian-svg"
        animate={{
          rotate: starRotate,
          scale: mood === 'success' ? 1.14 : mood === 'error' ? [1, 0.92, 1.04, 1] : 1,
          x: mood === 'error' ? [0, -3.5, 3.5, -2, 0] : 0,
        }}
        transition={mood === 'error' ? { duration: 0.42, ease: 'easeOut' } : MOMENTUM_SPRING}
        aria-hidden="true"
      >
        <motion.circle cx="12" cy="12" r="9" fill="var(--login-star-core)" animate={{ opacity: mood === 'success' ? 0.28 : mood === 'ready' ? 0.2 : mood === 'privacy' ? 0.05 : 0.11, scale: mood === 'success' ? 1.3 : 1 }} transition={FLUID_SPRING} />
        <path d="M12 2.2L14.8 9.2L21.8 12L14.8 14.8L12 21.8L9.2 14.8L2.2 12L9.2 9.2L12 2.2Z" stroke={mood === 'error' ? '#d97a86' : 'var(--login-star-stroke)'} strokeWidth="1.2" strokeLinejoin="round" />
        <motion.path d="M12 5.4L13.7 10.3L18.6 12L13.7 13.7L12 18.6L10.3 13.7L5.4 12L10.3 10.3L12 5.4Z" stroke={mood === 'error' ? '#d97a86' : 'var(--login-star-core-alt)'} strokeWidth="0.7" strokeLinejoin="round" animate={{ opacity: mood === 'privacy' ? 0.9 : 0.56, scale: mood === 'privacy' ? 0.55 : 1, rotate: mood === 'peeking' ? 45 : 0 }} style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }} transition={FLUID_SPRING} />
        <motion.g style={{ x: pupilX, y: pupilY }}>
          <motion.circle cx="12" cy="12" r="2.45" fill={mood === 'error' ? '#d97a86' : 'var(--login-star-core)'} animate={{ scale: coreScale }} style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }} transition={TACTILE_SPRING} />
          <motion.circle cx="11.2" cy="11.2" r="0.75" fill="#ffffff" animate={{ opacity: mood === 'privacy' ? 0 : 0.9 }} transition={TACTILE_SPRING} />
        </motion.g>
        <motion.path d="M8.4 12C9.6 13.2 14.4 13.2 15.6 12" stroke="var(--login-star-core-alt)" strokeWidth="1.25" strokeLinecap="round" initial={false} animate={{ opacity: mood === 'privacy' ? 1 : 0, pathLength: mood === 'privacy' ? 1 : 0 }} transition={TACTILE_SPRING} />
      </motion.svg>
    </motion.div>
  );
}

/* ============================================================================
   Draggable, Flickable, Flippable Holographic Tohu Pass Card
   ============================================================================ */
function TohuPassCard({
  mode, otpSent, forgotMode, mood, phoneDigits, otpLength, email, passwordScore, typingRatio, pulseKey, spinCount, soundEnabled, reducedMotion, onSpinStar, onToggleSound,
}: {
  mode: AuthMode; otpSent: boolean; forgotMode: boolean; mood: GuardianMood; phoneDigits: string; otpLength: number; email: string; passwordScore: number; typingRatio: number; pulseKey: number; spinCount: number; soundEnabled: boolean; reducedMotion: boolean; onSpinStar: () => void; onToggleSound: () => void;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const grabRef = useRef({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });
  const historyRef = useRef<Array<{ x: number; y: number; t: number }>>([]);

  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const tiltX = useSpring(0, { stiffness: 210, damping: 22 });
  const tiltY = useSpring(0, { stiffness: 210, damping: 22 });
  const bankZ = useTransform(x, [-220, 220], [-9, 9]);

  const statusMeta = useMemo(() => {
    switch (mood) {
      case 'privacy': return { title: 'Shuttered', sub: 'Eyes closed while you type' };
      case 'peeking': return { title: 'Peeking', sub: 'Password revealed — stay safe' };
      case 'success': return { title: 'Welcome in', sub: 'Workspace unlocked' };
      case 'error': return { title: 'Try again', sub: 'Something didn’t match' };
      case 'ready':
        return mode === 'phone'
          ? { title: otpSent ? 'Code ready' : 'Number ready', sub: otpSent ? 'Press enter to verify' : 'Tap Send OTP to continue' }
          : { title: 'Ready', sub: forgotMode ? 'Reset link standing by' : 'Press enter to sign in' };
      case 'typing':
        return mode === 'phone'
          ? { title: otpSent ? 'Entering code' : 'Listening…', sub: otpSent ? `${otpLength} of ${OTP_LENGTH} digits` : `${phoneDigits.length} of 10 digits` }
          : { title: 'Tracking…', sub: email.trim() ? 'Looks crisp' : 'Enter your address' };
      default: return { title: 'Drag or flip me', sub: 'Live workspace pass' };
    }
  }, [mood, mode, otpSent, forgotMode, phoneDigits.length, otpLength, email]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button') || reducedMotion) return;
    e.stopPropagation();
    const el = wrapRef.current;
    if (!el) return;
    el.setPointerCapture(e.pointerId);
    x.stop(); y.stop();
    grabRef.current = { active: true, startX: e.clientX, startY: e.clientY, originX: x.get(), originY: y.get() };
    historyRef.current = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
    setDragging(true);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = wrapRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const px = ((e.clientX - rect.left) / rect.width) * 100;
      const py = ((e.clientY - rect.top) / rect.height) * 100;
      el.style.setProperty('--px', `${px.toFixed(1)}%`);
      el.style.setProperty('--py', `${py.toFixed(1)}%`);
      el.style.setProperty('--foil-x', `${((px - 50) * 0.42).toFixed(1)}%`);
      el.style.setProperty('--foil-y', `${((py - 50) * 0.28).toFixed(1)}%`);
      el.style.setProperty('--glare-opacity', '0.85');
      if (!grabRef.current.active && !reducedMotion) {
        tiltX.set(((py - 50) / 50) * -9);
        tiltY.set(((px - 50) / 50) * 11);
      }
    }
    if (!grabRef.current.active) return;
    x.set(rubberband(grabRef.current.originX + (e.clientX - grabRef.current.startX), 230, 0.62));
    y.set(rubberband(grabRef.current.originY + (e.clientY - grabRef.current.startY), 170, 0.62));
    const now = performance.now();
    const hist = historyRef.current;
    hist.push({ x: e.clientX, y: e.clientY, t: now });
    while (hist.length > 6 || (hist.length > 2 && now - hist[0].t > 110)) hist.shift();
    if (hist.length >= 2) {
      const dt = Math.max(0.012, (now - hist[0].t) / 1000);
      tiltY.set(Math.max(-18, Math.min(18, ((e.clientX - hist[0].x) / dt) * 0.018)));
      tiltX.set(Math.max(-14, Math.min(14, -((e.clientY - hist[0].y) / dt) * 0.016)));
    }
  };

  const handlePointerUp = () => {
    if (!grabRef.current.active) return;
    grabRef.current.active = false;
    setDragging(false);
    const hist = historyRef.current;
    let vx = 0, vy = 0;
    if (hist.length >= 2) {
      const dt = Math.max(0.012, (hist[hist.length - 1].t - hist[0].t) / 1000);
      vx = (hist[hist.length - 1].x - hist[0].x) / dt;
      vy = (hist[hist.length - 1].y - hist[0].y) / dt;
    }
    const speed = Math.hypot(vx, vy);
    if (speed > 520) playSound(soundEnabled, 'ripple', Math.min(1, speed / 1600));
    const cappedVx = Math.max(-1800, Math.min(1800, vx));
    const cappedVy = Math.max(-1800, Math.min(1800, vy));
    const projX = Math.max(-24, Math.min(24, projectMomentum(cappedVx, 0.9) * 0.14));
    const projY = Math.max(-18, Math.min(18, projectMomentum(cappedVy, 0.9) * 0.14));
    if (speed > 420) {
      animate(x, projX, { type: 'spring', stiffness: 210, damping: 18, velocity: cappedVx }).then(() => {
        if (!grabRef.current.active) animate(x, 0, { type: 'spring', bounce: 0.18, duration: 0.55 });
      });
      animate(y, projY, { type: 'spring', stiffness: 210, damping: 18, velocity: cappedVy }).then(() => {
        if (!grabRef.current.active) animate(y, 0, { type: 'spring', bounce: 0.18, duration: 0.55 });
      });
    } else {
      animate(x, 0, { type: 'spring', stiffness: 200, damping: 19, velocity: cappedVx });
      animate(y, 0, { type: 'spring', stiffness: 200, damping: 19, velocity: cappedVy });
    }
    tiltX.set(0); tiltY.set(0);
  };

  const toggleFlip = () => { setFlipped((p) => !p); playSound(soundEnabled, 'flip'); };
  const pipCount = mode === 'phone' ? (otpSent ? OTP_LENGTH : 10) : 4;
  const filledPips = mode === 'phone' ? (otpSent ? otpLength : phoneDigits.length) : passwordScore;
  const modeLabel = mode === 'phone' ? (otpSent ? 'OTP' : 'Phone') : forgotMode ? 'Reset' : 'Email';

  return (
    <div className="pass-stage">
      <div className="pass-anchor-ring" data-visible={dragging ? 'true' : 'false'} />
      <motion.div
        ref={wrapRef}
        className="pass-motion-wrap"
        data-dragging={dragging ? 'true' : 'false'}
        style={reducedMotion ? undefined : { x, y, rotateX: tiltX, rotateY: tiltY, rotateZ: bankZ }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => { if (!grabRef.current.active) { tiltX.set(0); tiltY.set(0); wrapRef.current?.style.setProperty('--glare-opacity', '0.35'); } }}
        onDoubleClick={(e) => { e.stopPropagation(); toggleFlip(); }}
      >
        <motion.div className="pass-flipper" animate={{ rotateY: flipped ? 180 : 0 }} transition={FLUID_SPRING}>
          <div className="pass-face pass-front">
            <div className="pass-foil" aria-hidden="true" />
            <div className="pass-glare" aria-hidden="true" />
            <div className="pass-top-row">
              <div className="pass-label-group">
                <span className="pass-dot" data-mode={mode} />
                <span className="pass-eyebrow">Tohu Pass</span>
              </div>
              <div className="pass-controls">
                <span className="pass-mode-chip" data-mode={mode}>{modeLabel}</span>
                <button type="button" className="pass-icon-btn" onClick={(e) => { e.stopPropagation(); toggleFlip(); }} aria-label="Flip pass card" title="Flip pass">
                  <RotateCw size={12} />
                </button>
              </div>
            </div>
            <div className="pass-center">
              <GuardianStar mood={mood} typingRatio={typingRatio} pulseKey={pulseKey} spinCount={spinCount} onTap={onSpinStar} />
              <div className="pass-status-stack">
                <div className="pass-status-title">{statusMeta.title}</div>
                <div className="pass-status-sub">{statusMeta.sub}</div>
              </div>
            </div>
            <div className="pass-bottom-row">
              <div className="pass-identity">
                <span className="pass-identity-label">{mode === 'phone' ? 'Mobile identity' : 'Email identity'}</span>
                <span className="pass-identity-value">{mode === 'phone' ? formatMaskedPhone(phoneDigits) : email.trim() || 'you@example.com'}</span>
              </div>
              <div className="pass-pips" aria-hidden="true">
                {Array.from({ length: pipCount }).map((_, idx) => (
                  <span key={idx} className="pass-pip" data-filled={idx < filledPips ? 'true' : 'false'} data-tone={idx >= pipCount * 0.7 ? 'alt' : idx >= pipCount * 0.35 ? 'mid' : 'base'} />
                ))}
              </div>
            </div>
          </div>

          <div className="pass-face pass-back">
            <div className="pass-foil" aria-hidden="true" />
            <div className="pass-top-row">
              <div className="pass-label-group">
                <span className="pass-dot" data-mode="email" />
                <span className="pass-eyebrow">Studio Specimen</span>
              </div>
              <button type="button" className="pass-icon-btn" onClick={(e) => { e.stopPropagation(); toggleFlip(); }} aria-label="Flip back to front">
                <RotateCw size={12} />
              </button>
            </div>
            <div className="pass-magstripe" aria-hidden="true" />
            <div className="pass-back-grid">
              <div className="pass-meta-cell"><span className="pass-meta-key">Shell</span><span className="pass-meta-val">macOS</span></div>
              <div className="pass-meta-cell"><span className="pass-meta-key">Auth</span><span className="pass-meta-val">Newton</span></div>
              <div className="pass-meta-cell"><span className="pass-meta-key">Physics</span><span className="pass-meta-val">Spring</span></div>
            </div>
            <div className="pass-back-actions">
              <button type="button" className="pass-mini-btn" onClick={(e) => { e.stopPropagation(); onSpinStar(); }}><Sparkles size={12} />Pulse crest</button>
              <button type="button" className="pass-mini-btn" onClick={(e) => { e.stopPropagation(); onToggleSound(); }}>
                {soundEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
                {soundEnabled ? 'Chimes on' : 'Chimes off'}
              </button>
            </div>
          </div>
        </motion.div>
        <span className="pass-drag-hint">{dragging ? 'Flick to launch back' : 'Flick to toss · Double-click to flip'}</span>
      </motion.div>
    </div>
  );
}

/* ============================================================================
   4-Digit Mechanical Glass OTP Tumbler
   ============================================================================ */
function OtpTumbler({
  id, value, disabled, onChange, onDigitPulse,
}: {
  id: string; value: string; disabled: boolean; onChange: (next: string) => void; onDigitPulse: (added: boolean, index: number) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [focused, setFocused] = useState(false);
  const chars = value.split('');
  const activeIdx = Math.min(value.length, OTP_LENGTH - 1);

  return (
    <div className="otp-tumbler" onClick={() => inputRef.current?.focus()}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        className="otp-native-input"
        value={value}
        maxLength={OTP_LENGTH}
        disabled={disabled}
        autoFocus
        required
        aria-label="4-digit one-time verification code"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          const cleaned = e.target.value.replace(/\D/g, '').slice(0, OTP_LENGTH);
          onChange(cleaned);
          onDigitPulse(cleaned.length > value.length, Math.max(0, cleaned.length - 1));
        }}
      />
      {Array.from({ length: OTP_LENGTH }).map((_, idx) => {
        const ch = chars[idx];
        const isActive = focused && idx === activeIdx;
        return (
          <div key={idx} className="otp-slot" data-filled={ch ? 'true' : 'false'} data-active={isActive ? 'true' : 'false'} aria-hidden="true">
            <AnimatePresence mode="popLayout" initial={false}>
              {ch ? (
                <motion.span key={`${idx}-${ch}`} className="otp-digit" initial={{ opacity: 0, y: 12, scale: 0.65 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -10, scale: 0.7 }} transition={MOMENTUM_SPRING}>
                  {ch}
                </motion.span>
              ) : isActive ? (
                <span key="caret" className="otp-caret" />
              ) : null}
            </AnimatePresence>
            {isActive && <motion.span layoutId="otp-active-rail" className="otp-active-rail" transition={TAUT_SPRING} />}
          </div>
        );
      })}
    </div>
  );
}

/* Magnetic Primary Submit Button */
function MagneticButton({ disabled, reducedMotion, children }: { disabled: boolean; reducedMotion: boolean; children: ReactNode }) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const bx = useSpring(0, { stiffness: 260, damping: 20 });
  const by = useSpring(0, { stiffness: 260, damping: 20 });
  const ix = useTransform(bx, (v) => v * 0.45);
  const iy = useTransform(by, (v) => v * 0.45);

  const onMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (disabled || reducedMotion || !wrapRef.current || !btnRef.current) return;
    const r = wrapRef.current.getBoundingClientRect();
    bx.set(Math.max(-6, Math.min(6, (e.clientX - (r.left + r.width * 0.5)) * 0.1)));
    by.set(Math.max(-5, Math.min(5, (e.clientY - (r.top + r.height * 0.5)) * 0.18)));
    btnRef.current.style.setProperty('--bx', `${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}%`);
    btnRef.current.style.setProperty('--by', `${(((e.clientY - r.top) / r.height) * 100).toFixed(1)}%`);
  };

  return (
    <motion.div ref={wrapRef} className="magnetic-wrap" style={reducedMotion ? undefined : { x: bx, y: by }} onMouseMove={onMove} onMouseLeave={() => { bx.set(0); by.set(0); }}>
      <button ref={btnRef} type="submit" className="btn-primary" disabled={disabled}>
        <motion.span className="btn-primary-inner" style={reducedMotion ? undefined : { x: ix, y: iy }}>
          {children}
        </motion.span>
      </button>
    </motion.div>
  );
}

/* Main LoginScreen */
export function LoginScreen({ onAuthenticated, onRequestTheme }: LoginScreenProps) {
  const [mode, setMode] = useState<AuthMode>('phone');
  const [modeDir, setModeDir] = useState<1 | -1>(1);
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [cookieOpen, setCookieOpen] = useState(false);
  const [cookiePath, setCookiePath] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorSeq, setErrorSeq] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [celebrating, setCelebrating] = useState(false);

  const [soundEnabled, setSoundEnabled] = useState(true);
  const [pulseKey, setPulseKey] = useState(0);
  const [spinCount, setSpinCount] = useState(0);
  const [inputFocused, setInputFocused] = useState(false);

  const theme = useCurrentTheme();
  const reducedMotion = useReducedMotionPref();
  const pointerRef = usePointerField();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const authTimerRef = useRef<number | null>(null);

  const cardTiltX = useSpring(0, { stiffness: 180, damping: 24 });
  const cardTiltY = useSpring(0, { stiffness: 180, damping: 24 });
  const cardControls = useAnimation();

  const phoneDigits = useMemo(() => phone.replace(/\D/g, '').slice(-10), [phone]);
  const passwordSignal = useMemo(() => getPasswordSignal(password), [password]);
  const emailLooksValid = useMemo(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()), [email]);

  useEffect(() => {
    warmRecaptchaWorker().catch(() => { });
    return () => { if (authTimerRef.current !== null) window.clearTimeout(authTimerRef.current); };
  }, []);

  const triggerSuccessHandoff = useCallback(
    (session: AuthSession) => {
      setCelebrating(true); setError(null); playSound(soundEnabled, 'success');
      setSpinCount((n) => n + 2); setPulseKey((k) => k + 1);
      if (reducedMotion) { onAuthenticated(session); return; }
      void cardControls.start({ scale: [1, 1.022, 0.985], transition: FLUID_SPRING });
      authTimerRef.current = window.setTimeout(() => onAuthenticated(session), 260);
    },
    [onAuthenticated, reducedMotion, soundEnabled, cardControls]
  );

  const raiseError = useCallback(
    (message: string) => {
      setError(formatDisplayError(message)); setErrorSeq((n) => n + 1); playSound(soundEnabled, 'error');
      if (!reducedMotion) {
        void cardControls.start({ x: [0, -9, 8, -6, 4, -2, 0], transition: { duration: 0.44, ease: [0.36, 0.07, 0.19, 0.97] } });
      }
    },
    [soundEnabled, reducedMotion, cardControls]
  );

  useEffect(() => {
    let cleanup = () => { };
    subscribeSsoEvents(
      (session) => { setBusy(false); triggerSuccessHandoff(session); },
      (message) => { setBusy(false); raiseError(message); }
    ).then((unlisten) => { cleanup = unlisten; }).catch(() => { });
    return () => cleanup();
  }, [triggerSuccessHandoff, raiseError]);

  useEffect(() => { if (inputFocused) { cardTiltX.set(0); cardTiltY.set(0); } }, [inputFocused, cardTiltX, cardTiltY]);

  const guardianMood: GuardianMood = useMemo(() => {
    if (celebrating) return 'success';
    if (error) return 'error';
    if (mode === 'email' && !forgotMode && passwordFocused) return showPassword ? 'peeking' : 'privacy';
    if (mode === 'phone') {
      if (otpSent && otp.length === OTP_LENGTH) return 'ready';
      if (!otpSent && phoneDigits.length === 10) return 'ready';
      if (otpSent || phoneDigits.length > 0) return 'typing';
    } else {
      if (forgotMode && emailLooksValid) return 'ready';
      if (!forgotMode && emailLooksValid && password.length > 0) return 'ready';
      if (email.length > 0) return 'typing';
    }
    return 'idle';
  }, [celebrating, error, mode, forgotMode, passwordFocused, showPassword, otpSent, otp.length, phoneDigits.length, emailLooksValid, email.length, password.length]);

  const typingRatio = mode === 'phone' ? (otpSent ? otp.length / OTP_LENGTH : phoneDigits.length / 10) : Math.min(1, email.trim().length / 22);

  function switchMode(next: AuthMode) {
    if (next === mode) return;
    setModeDir(next === 'email' ? 1 : -1); setMode(next); setForgotMode(false); setPasswordFocused(false);
    setError(null); setNotice(null); playSound(soundEnabled, 'tab'); setSpinCount((n) => n + (next === 'email' ? 1 : -1));
  }

  function handleSelectRealm(target: ThemeKind, e: ReactMouseEvent<HTMLButtonElement>) {
    if (target === theme) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const origin = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    if (onRequestTheme) {
      onRequestTheme(target, origin);
    } else {
      setAppTheme(target, theme);
    }
    playSound(soundEnabled, 'tab');
    setSpinCount((n) => n + (target === 'moonlit' ? 1 : -1));
  }

  function handleSpinStar() { setSpinCount((n) => n + 1); setPulseKey((k) => k + 1); playSound(soundEnabled, 'digit', spinCount % PENTATONIC.length); }
  function handleToggleSound() { setSoundEnabled((prev) => { const next = !prev; if (next) playSound(true, 'digit', 2); return next; }); }

  function handleCardPointerMove(e: ReactMouseEvent<HTMLDivElement>) {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    el.style.setProperty('--mx', `${px.toFixed(1)}%`);
    el.style.setProperty('--my', `${py.toFixed(1)}%`);
    el.style.setProperty('--spot-opacity', '1');
    if (!reducedMotion && !inputFocused) { cardTiltX.set(((py - 50) / 50) * -2.2); cardTiltY.set(((px - 50) / 50) * 2.6); }
  }

  async function handlePhoneSubmit(e: FormEvent) {
    e.preventDefault(); setError(null); setNotice(null); setBusy(true);
    try {
      if (!otpSent) {
        const message = await sendPhoneOtp(phone);
        setOtpSent(true); setNotice(message); playSound(soundEnabled, 'success');
      } else {
        const session = await verifyPhoneOtp(phone, otp);
        triggerSuccessHandoff(session);
      }
    } catch (err) { raiseError(String(err)); } finally { setBusy(false); }
  }

  async function handleEmailSubmit(e: FormEvent) {
    e.preventDefault(); setError(null); setNotice(null); setBusy(true);
    try {
      if (forgotMode) {
        const message = await requestPasswordReset(email);
        setNotice(message); playSound(soundEnabled, 'success');
      } else {
        const session = await loginWithEmail(email, password);
        triggerSuccessHandoff(session);
      }
    } catch (err) { raiseError(String(err)); } finally { setBusy(false); }
  }

  async function handleNewtonSso() {
    setError(null); setNotice(null); playSound(soundEnabled, 'tab');
    try { await openNewtonSsoWindow(); } catch (err) { raiseError(String(err)); }
  }

  async function handleCookieImportSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const session = await loginWithCookiesFile(cookiePath);
      triggerSuccessHandoff(session);
    } catch (err) {
      raiseError(String(err));
    } finally {
      setBusy(false);
    }
  }

  const cardHeading = mode === 'phone' ? (otpSent ? 'Enter 4-digit code' : 'Welcome back') : forgotMode ? 'Reset password' : 'Sign in with email';
  const cardSub = mode === 'phone'
    ? otpSent ? `Sent to +91 ${phoneDigits || phone.trim()}` : 'Enter your Newton number for a 4-digit code.'
    : forgotMode ? 'We’ll email a reset link right to your inbox.' : 'Continue with your Newton email and password.';

  return (
    <main className="login-shell" data-theme={theme}>
      {/* Floating Garden / Abyss switcher directly over open sky */}
      <div className="realm-switcher" role="group" aria-label="Switch world theme">
        <motion.span className="realm-switcher__pill" aria-hidden="true" initial={false} animate={{ x: theme === 'moonlit' ? '100%' : '0%' }} transition={FLUID_SPRING} />
        <button type="button" className={`realm-switcher__btn ${theme === 'dawn' ? 'is-active' : ''}`} aria-pressed={theme === 'dawn'} aria-label="Garden (Light theme)" onClick={(e) => handleSelectRealm('dawn', e)}>
          <RealmSunIcon size={13} />
          <span className="realm-switcher__label">Garden</span>
        </button>
        <button type="button" className={`realm-switcher__btn ${theme === 'moonlit' ? 'is-active' : ''}`} aria-pressed={theme === 'moonlit'} aria-label="Abyss (Dark theme)" onClick={(e) => handleSelectRealm('moonlit', e)}>
          <RealmMoonIcon size={12} />
          <span className="realm-switcher__label">Abyss</span>
        </button>
      </div>

      {/* Full-bleed sky & ambient particle atmospheres */}
      <AnimatePresence mode="sync" initial={false}>
        {theme === 'dawn' ? (
          <motion.div key="garden-atmo" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }} style={{ position: 'absolute', inset: 0, zIndex: 0, pointerEvents: 'none' }}>
            <GardenAtmosphere pointerRef={pointerRef} reducedMotion={reducedMotion} />
          </motion.div>
        ) : (
          <motion.div key="midnight-atmo" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }} style={{ position: 'absolute', inset: 0, zIndex: 0, pointerEvents: 'none' }}>
            <MidnightAtmosphere pointerRef={pointerRef} reducedMotion={reducedMotion} />
          </motion.div>
        )}
      </AnimatePresence>

      <div className="login-layout">
        <section className="login-stage-left">
          <TohuPassCard
            mode={mode} otpSent={otpSent} forgotMode={forgotMode} mood={guardianMood}
            phoneDigits={phoneDigits} otpLength={otp.length} email={email}
            passwordScore={passwordSignal.score} typingRatio={typingRatio}
            pulseKey={pulseKey} spinCount={spinCount} soundEnabled={soundEnabled}
            reducedMotion={reducedMotion} onSpinStar={handleSpinStar} onToggleSound={handleToggleSound}
          />
        </section>

        <div className="login-crest-row">
          <div className="login-crest-brand"><span className="login-crest-line" /><span>Tohu for macOS</span></div>
          <button type="button" className="login-sound-toggle" data-active={soundEnabled ? 'true' : 'false'} onClick={handleToggleSound} aria-pressed={soundEnabled} title="Toggle crystalline interaction chimes">
            {soundEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
            <span>{soundEnabled ? 'Chimes on' : 'Sound'}</span>
          </button>
        </div>

        <section className="login-stage-right">
          <motion.div className="login-card-tilt" style={reducedMotion ? undefined : { rotateX: cardTiltX, rotateY: cardTiltY }} initial={{ opacity: 0, y: 18, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={FLUID_SPRING}>
            <motion.div
              ref={cardRef}
              className="login-card"
              onMouseMove={handleCardPointerMove}
              onMouseLeave={() => { cardRef.current?.style.setProperty('--spot-opacity', '0.68'); cardTiltX.set(0); cardTiltY.set(0); }}
              onFocusCapture={() => setInputFocused(true)}
              onBlurCapture={() => setInputFocused(false)}
              animate={cardControls}
            >
              <AnimatePresence>
                {celebrating && (
                  <motion.div className="login-card-bloom" initial={{ opacity: 0, scale: 0.45 }} animate={{ opacity: 1, scale: 1.5 }} exit={{ opacity: 0 }} transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }} aria-hidden="true" />
                )}
              </AnimatePresence>

              <div className="login-mobile-star">
                <GuardianStar compact mood={guardianMood} typingRatio={typingRatio} pulseKey={pulseKey} spinCount={spinCount} onTap={handleSpinStar} />
              </div>

              <div className="login-card-head">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div key={`${mode}-${otpSent}-${forgotMode}`} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -5 }} transition={TAUT_SPRING}>
                    <h2 className="login-card-title">{cardHeading}</h2>
                    <p className="login-card-subtitle">{cardSub}</p>
                  </motion.div>
                </AnimatePresence>
              </div>

              <div className="auth-tabs" role="tablist" aria-label="Sign in method">
                <motion.span className="auth-tab-indicator" aria-hidden="true" initial={false} animate={{ x: mode === 'email' ? '100%' : '0%' }} transition={FLUID_SPRING} />
                <button type="button" role="tab" aria-selected={mode === 'phone'} className="auth-tab" onClick={() => switchMode('phone')}>Phone OTP</button>
                <button type="button" role="tab" aria-selected={mode === 'email'} className="auth-tab" onClick={() => switchMode('email')}>Email</button>
              </div>

              <AnimatePresence mode="wait" initial={false}>
                {mode === 'phone' ? (
                  <motion.form key="phone-form" className="field-stack" onSubmit={handlePhoneSubmit} initial={{ opacity: 0, x: -16 * modeDir }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 * modeDir }} transition={TACTILE_SPRING}>
                    <div className="field-group">
                      <label className="field-label" htmlFor="phone-input">
                        <span>Mobile number</span>
                        {otpSent && <span className="phone-locked-chip">OTP sent</span>}
                      </label>
                      <div className="field-row">
                        <span className="phone-prefix">+91</span>
                        <div className="input-shell">
                          <input
                            id="phone-input" type="tel" inputMode="numeric" autoComplete="tel-national"
                            maxLength={10} pattern="[0-9]{10}"
                            className="text-input" placeholder="10-digit number" value={phone}
                            onChange={(e) => {
                              const prevLen = phone.length;
                              const nextDigits = e.target.value.replace(/\D/g, '').slice(0, 10);
                              setPhone(nextDigits);
                              if (nextDigits.length !== prevLen) {
                                playSound(soundEnabled, nextDigits.length > prevLen ? 'digit' : 'backspace', Math.max(0, nextDigits.length - 1));
                                setPulseKey((k) => k + 1);
                              }
                            }}
                            disabled={busy || otpSent} required
                          />
                          <div className="input-progress-track" aria-hidden="true">
                            <motion.div className="input-progress-fill" initial={false} animate={{ scaleX: phoneDigits.length / 10 }} transition={TAUT_SPRING} />
                          </div>
                        </div>
                      </div>
                      {!otpSent && (
                        <div className="field-hint-row">
                          <span className={phoneDigits.length === 10 ? 'field-hint-ready' : ''}>
                            {phoneDigits.length === 10 ? 'Ready to send code' : phoneDigits.length > 0 ? `${10 - phoneDigits.length} more digit${10 - phoneDigits.length === 1 ? '' : 's'}` : 'Indian mobile numbers supported'}
                          </span>
                          <span style={{ fontVariantNumeric: 'tabular-nums' }}>{phoneDigits.length}/10</span>
                        </div>
                      )}
                    </div>

                    <AnimatePresence initial={false}>
                      {otpSent && (
                        <motion.div key="otp-block" className="field-group" initial={{ opacity: 0, y: 10, height: 0 }} animate={{ opacity: 1, y: 0, height: 'auto' }} exit={{ opacity: 0, y: -8, height: 0 }} transition={FLUID_SPRING} style={{ overflow: 'hidden' }}>
                          <label className="field-label" htmlFor="otp-input">4-digit code</label>
                          <OtpTumbler
                            id="otp-input" value={otp} disabled={busy} onChange={setOtp}
                            onDigitPulse={(added, idx) => { playSound(soundEnabled, added ? 'digit' : 'backspace', idx); setPulseKey((k) => k + 1); }}
                          />
                          <div className="link-row">
                            <button type="button" className="text-link" onClick={() => { setOtpSent(false); setOtp(''); setError(null); setNotice(null); playSound(soundEnabled, 'backspace'); }}>Change number</button>
                            <button type="button" className="text-link" disabled={busy} onClick={async () => {
                              setError(null); setNotice(null); setBusy(true);
                              try { const msg = await sendPhoneOtp(phone); setNotice(msg); playSound(soundEnabled, 'success'); }
                              catch (err) { raiseError(String(err)); } finally { setBusy(false); }
                            }}>Resend OTP</button>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <MagneticButton disabled={busy} reducedMotion={reducedMotion}>
                      {busy ? <Loader2 size={16} className="spin" /> : null}
                      <span>{otpSent ? 'Verify and continue' : 'Send OTP'}</span>
                      {!busy ? <ArrowRight size={16} /> : null}
                    </MagneticButton>
                  </motion.form>
                ) : (
                  <motion.form key="email-form" className="field-stack" onSubmit={handleEmailSubmit} initial={{ opacity: 0, x: 16 * modeDir }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 * modeDir }} transition={TACTILE_SPRING}>
                    <div className="field-group">
                      <label className="field-label" htmlFor="email-input">Email address</label>
                      <div className="input-shell">
                        <input
                          id="email-input" type="email" autoComplete="email" className="text-input"
                          placeholder="you@example.com" value={email}
                          onChange={(e) => {
                            const prevLen = email.length;
                            const nextVal = e.target.value;
                            setEmail(nextVal);
                            if (nextVal.length !== prevLen) {
                              playSound(soundEnabled, nextVal.length > prevLen ? 'digit' : 'backspace', Math.max(0, nextVal.length - 1));
                              if (nextVal.length > prevLen) setPulseKey((k) => k + 1);
                            }
                          }}
                          disabled={busy} required
                        />
                        <div className="input-progress-track" aria-hidden="true">
                          <motion.div className="input-progress-fill" initial={false} animate={{ scaleX: emailLooksValid ? 1 : Math.min(0.65, email.length / 26) }} transition={TAUT_SPRING} />
                        </div>
                      </div>
                    </div>

                    <AnimatePresence mode="wait" initial={false}>
                      {!forgotMode ? (
                        <motion.div key="pwd-block" className="field-group" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={TACTILE_SPRING}>
                          <div className="link-row">
                            <label className="field-label" htmlFor="password-input">Password</label>
                            <button type="button" className="text-link" onClick={() => { setForgotMode(true); setPasswordFocused(false); setError(null); setNotice(null); playSound(soundEnabled, 'tab'); }}>Forgot password?</button>
                          </div>
                          <div className="input-shell">
                            <input
                              id="password-input" type={showPassword ? 'text' : 'password'} autoComplete="current-password"
                              className="text-input has-trailing" placeholder="Enter password" value={password}
                              onFocus={() => setPasswordFocused(true)} onBlur={() => setPasswordFocused(false)}
                              onChange={(e) => {
                                const prevLen = password.length;
                                const nextVal = e.target.value;
                                setPassword(nextVal);
                                if (nextVal.length !== prevLen) {
                                  playSound(soundEnabled, nextVal.length > prevLen ? 'digit' : 'backspace', Math.max(0, nextVal.length - 1));
                                  if (nextVal.length > prevLen) setPulseKey((k) => k + 1);
                                }
                              }}
                              disabled={busy} required
                            />
                            <button type="button" className="input-trailing-btn" onClick={() => { setShowPassword((p) => !p); playSound(soundEnabled, 'peek'); }} aria-label={showPassword ? 'Hide password' : 'Show password'} title={showPassword ? 'Hide password' : 'Show password'}>
                              <AnimatePresence mode="wait" initial={false}>
                                <motion.span key={showPassword ? 'open' : 'shut'} initial={{ opacity: 0, scale: 0.72, rotate: -14 }} animate={{ opacity: 1, scale: 1, rotate: 0 }} exit={{ opacity: 0, scale: 0.72, rotate: 14 }} transition={{ duration: 0.14 }} style={{ display: 'inline-flex' }}>
                                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                </motion.span>
                              </AnimatePresence>
                            </button>
                          </div>
                          {password.length > 0 && (
                            <div className="field-hint-row">
                              <span>Signal · {passwordSignal.label}</span>
                              <span className="strength-pips" aria-hidden="true">
                                {[1, 2, 3, 4].map((level) => (
                                  <span key={level} className="strength-pip" data-on={passwordSignal.score >= level ? 'true' : 'false'} data-tier={passwordSignal.score >= 3 ? 'high' : 'low'} />
                                ))}
                              </span>
                            </div>
                          )}
                        </motion.div>
                      ) : (
                        <motion.div key="forgot-back" className="link-row" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={TACTILE_SPRING}>
                          <button type="button" className="text-link" onClick={() => { setForgotMode(false); setError(null); setNotice(null); playSound(soundEnabled, 'tab'); }}>Back to password sign in</button>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <MagneticButton disabled={busy} reducedMotion={reducedMotion}>
                      {busy ? <Loader2 size={16} className="spin" /> : null}
                      <span>{forgotMode ? 'Send reset email' : 'Sign in'}</span>
                      {!busy ? <ArrowRight size={16} /> : null}
                    </MagneticButton>
                  </motion.form>
                )}
              </AnimatePresence>

              <AnimatePresence initial={false}>
                {error && (
                  <motion.div key={`err-banner-${errorSeq}`} className="feedback-banner error" role="alert" initial={{ opacity: 0, y: 6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4, scale: 0.98 }} transition={TACTILE_SPRING}>
                    <AlertCircle size={16} /><span>{error}</span>
                  </motion.div>
                )}
                {notice && (
                  <motion.div key="notice-banner" className="feedback-banner success" role="status" initial={{ opacity: 0, y: 6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4, scale: 0.98 }} transition={TACTILE_SPRING}>
                    <CheckCircle2 size={16} /><span>{notice}</span>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="divider-row"><span className="divider-line" /><span>or</span><span className="divider-line" /></div>

              <button type="button" className="btn-secondary" onClick={handleNewtonSso} disabled={busy}>
                <span className="sso-badge" aria-hidden="true"><ExternalLink size={13} /></span>
                <span>Login with Newton</span>
              </button>

              <div className="cookie-import-block">
                <button
                  type="button"
                  className="cookie-import-toggle"
                  aria-expanded={cookieOpen}
                  disabled={busy}
                  onClick={() => {
                    setCookieOpen((prev) => !prev);
                    setError(null);
                    setNotice(null);
                    playSound(soundEnabled, 'tab');
                  }}
                >
                  <Cookie size={13} />
                  <span>{cookieOpen ? 'Hide cookies.txt import' : 'Import cookies.txt'}</span>
                </button>

                <AnimatePresence initial={false}>
                  {cookieOpen && (
                    <motion.form
                      key="cookie-form"
                      className="cookie-import-form"
                      onSubmit={handleCookieImportSubmit}
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={FLUID_SPRING}
                    >
                      <div className="cookie-import-inner">
                        <div className="cookie-import-row">
                          <div className="input-shell">
                            <input
                              type="text"
                              className="text-input cookie-path-input"
                              placeholder="/Users/you/Downloads/cookies.txt"
                              aria-label="Path to cookies.txt"
                              value={cookiePath}
                              onChange={(e) => setCookiePath(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  setCookieOpen(false);
                                }
                              }}
                              disabled={busy}
                              autoFocus
                              required
                            />
                            <div className="input-progress-track" aria-hidden="true">
                              <motion.div
                                className="input-progress-fill"
                                initial={false}
                                animate={{ scaleX: cookiePath.trim().length > 0 ? 1 : 0 }}
                                transition={TAUT_SPRING}
                              />
                            </div>
                          </div>
                          <button
                            type="submit"
                            className="cookie-import-submit"
                            disabled={busy || !cookiePath.trim()}
                          >
                            {busy ? <Loader2 size={14} className="spin" /> : <span>Import</span>}
                          </button>
                        </div>
                      </div>
                    </motion.form>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          </motion.div>
        </section>
      </div>
    </main>
  );
}
