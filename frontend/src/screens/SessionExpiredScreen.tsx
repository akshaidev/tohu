import { AnimatePresence, motion } from 'framer-motion';
import { LogOut } from 'lucide-react';
import { FLUID_SPRING } from '../configuration/motion';
import type { ThemeMode } from '../configuration/theme';
import {
  GardenAtmosphere,
  MidnightAtmosphere,
  usePointerField,
  useReducedMotionPref,
} from './LoginScreen';

interface SessionExpiredScreenProps {
  theme: ThemeMode;
  onConfirm: () => void;
}

export function SessionExpiredScreen({ theme, onConfirm }: SessionExpiredScreenProps) {
  const pointerRef = usePointerField();
  const reducedMotion = useReducedMotionPref();

  return (
    <main className="login-shell session-expired-shell" data-theme={theme}>
      <AnimatePresence mode="sync" initial={false}>
        {theme === 'dawn' ? (
          <motion.div
            key="garden-atmo"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            style={{ position: 'absolute', inset: 0, zIndex: 0, pointerEvents: 'none' }}
          >
            <GardenAtmosphere pointerRef={pointerRef} reducedMotion={reducedMotion} />
          </motion.div>
        ) : (
          <motion.div
            key="midnight-atmo"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            style={{ position: 'absolute', inset: 0, zIndex: 0, pointerEvents: 'none' }}
          >
            <MidnightAtmosphere pointerRef={pointerRef} reducedMotion={reducedMotion} />
          </motion.div>
        )}
      </AnimatePresence>

      <motion.section
        className="session-expired-card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="session-expired-title"
        aria-describedby="session-expired-desc"
        initial={{ opacity: 0, y: 12, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={FLUID_SPRING}
      >
        <div className="session-expired-icon" aria-hidden="true">
          <LogOut size={20} strokeWidth={1.75} />
        </div>
        <h1 id="session-expired-title" className="session-expired-title">
          Session Expired
        </h1>
        <p id="session-expired-desc" className="session-expired-desc">
          Your login session has expired or was revoked by the server. Please sign in again.
        </p>
        <button
          type="button"
          className="session-expired-btn pressable"
          onClick={onConfirm}
        >
          Log Out &amp; Sign In Again
        </button>
      </motion.section>
    </main>
  );
}
