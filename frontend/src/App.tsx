import { useCallback, useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { WindowBar } from './components/WindowBar';
import { LoginScreen } from './screens/LoginScreen';
import { HomeScreen } from './screens/HomeScreen';
import { applyTheme, readInitialTheme, type ThemeMode } from './configuration/theme';
import {
  clearStoredSession,
  readStoredSession,
  saveStoredSession,
  type AuthSession,
} from './services/session';
import { verifyStoredSession, warmRecaptchaWorker } from './services/bridge';

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [session, setSession] = useState<AuthSession | null>(readStoredSession);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const existing = readStoredSession();
    if (!existing) {
      warmRecaptchaWorker().catch(() => {});
      return;
    }

    verifyStoredSession(existing.access_token, existing.refresh_token)
      .then((fresh) => {
        saveStoredSession(fresh);
        setSession(fresh);
      })
      .catch((err) => {
        if (String(err) === 'UNAUTHORIZED') {
          clearStoredSession();
          setSession(null);
        }
      });
  }, []);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dawn' ? 'moonlit' : 'dawn'));
  }, []);

  const handleAuthenticated = useCallback((nextSession: AuthSession) => {
    saveStoredSession(nextSession);
    setSession(nextSession);
  }, []);

  const handleSignOut = useCallback(() => {
    clearStoredSession();
    setSession(null);
    warmRecaptchaWorker().catch(() => {});
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-root">
        <WindowBar theme={theme} onToggleTheme={handleToggleTheme} />
        {session ? (
          <HomeScreen session={session} onSignOut={handleSignOut} />
        ) : (
          <LoginScreen onAuthenticated={handleAuthenticated} />
        )}
      </div>
    </MotionConfig>
  );
}
