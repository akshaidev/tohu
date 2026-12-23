import { useCallback, useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { WindowBar, type NavTab } from './components/WindowBar';
import { PortalAtmosphere } from './components/PortalAtmosphere';
import { ThemeTransition, type TransitionOrigin } from './components/ThemeTransition';
import { LoginScreen } from './screens/LoginScreen';
import { HomeScreen } from './screens/HomeScreen';
import { AcademicsScreen } from './screens/AcademicsScreen';
import { CampusScreen } from './screens/CampusScreen';
import { OmenScreen } from './screens/OmenScreen';
import { applyTheme, readInitialTheme, type ThemeMode } from './configuration/theme';
import {
  clearStoredSession,
  readStoredSession,
  saveStoredSession,
  type AuthSession,
} from './services/session';
import {
  clearSelectedBatchHash,
  getActiveBatch,
  getSelectedBatchHash,
  setSelectedBatchHash,
  type DegreeBatch,
} from './services/semester';
import {
  clearNewtonSession,
  fetchDegreeBatches,
  verifyStoredSession,
  warmRecaptchaWorker,
} from './services/bridge';

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [session, setSession] = useState<AuthSession | null>(readStoredSession);
  const [themeTransition, setThemeTransition] = useState<{
    targetTheme: ThemeMode;
    origin: TransitionOrigin;
  } | null>(null);

  const [batches, setBatches] = useState<DegreeBatch[]>([]);
  const [selectedBatchHash, setSelectedBatchHashState] = useState<string | null>(null);
  const [loadingBatches, setLoadingBatches] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const handleSignOut = useCallback(() => {
    clearStoredSession();
    clearSelectedBatchHash();
    setSession(null);
    setActiveTab('home');
    setBatches([]);
    setSelectedBatchHashState(null);
    setBatchError(null);
    clearNewtonSession().catch(() => {});
    warmRecaptchaWorker().catch(() => {});
  }, []);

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
          handleSignOut();
        }
      });
  }, [handleSignOut]);

  useEffect(() => {
    if (!session) return;

    let cancelled = false;
    setLoadingBatches(true);
    setBatchError(null);

    fetchDegreeBatches(session.access_token)
      .then((all) => {
        if (cancelled) return;
        setBatches(all);
        const savedHash = getSelectedBatchHash();
        const persisted = savedHash ? all.find((b) => b.hash === savedHash) : null;
        const active = getActiveBatch(all);
        const chosen = persisted ?? active ?? all[0] ?? null;
        if (chosen) {
          setSelectedBatchHashState(chosen.hash);
          setSelectedBatchHash(chosen.hash);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (String(err) === 'UNAUTHORIZED') {
          handleSignOut();
          return;
        }
        setBatchError(String(err));
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingBatches(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [session, handleSignOut]);

  const beginThemeTransition = useCallback(
    (targetTheme: ThemeMode, origin?: TransitionOrigin) => {
      if (themeTransition || targetTheme === theme) return;
      const fallbackOrigin = {
        x: window.innerWidth - 48,
        y: 28,
      };
      setThemeTransition({
        targetTheme,
        origin: origin ?? fallbackOrigin,
      });
    },
    [theme, themeTransition]
  );

  const handleTransitionMidpoint = useCallback(() => {
    setThemeTransition((current) => {
      if (current) {
        setTheme(current.targetTheme);
      }
      return current;
    });
  }, []);

  const handleTransitionComplete = useCallback(() => {
    setThemeTransition(null);
  }, []);

  const handleAuthenticated = useCallback((nextSession: AuthSession) => {
    saveStoredSession(nextSession);
    setSession(nextSession);
  }, []);

  const handleSelectBatch = useCallback((batch: DegreeBatch) => {
    setSelectedBatchHashState(batch.hash);
    setSelectedBatchHash(batch.hash);
  }, []);

  const activeBatch = batches.find((b) => b.hash === selectedBatchHash) ?? null;

  return (
    <MotionConfig reducedMotion="user">
      <div className={session ? 'app-root portal-mode' : 'app-root'}>
        {session && <PortalAtmosphere theme={theme} />}
        <WindowBar
          session={session}
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          theme={theme}
          batches={batches}
          selectedBatchHash={selectedBatchHash}
          loadingBatches={loadingBatches}
          onSelectBatch={handleSelectBatch}
          onSelectTheme={beginThemeTransition}
          onSignOut={handleSignOut}
        />
        {session ? (
          activeTab === 'academics' ? (
            <AcademicsScreen session={session} activeBatch={activeBatch} />
          ) : activeTab === 'campus' ? (
            <CampusScreen session={session} activeBatch={activeBatch} />
          ) : activeTab === 'omen' ? (
            <OmenScreen session={session} activeBatch={activeBatch} />
          ) : (
            <HomeScreen
              session={session}
              activeBatch={activeBatch}
              batchError={batchError}
            />
          )
        ) : (
          <LoginScreen
            onAuthenticated={handleAuthenticated}
            onRequestTheme={beginThemeTransition}
          />
        )}
        {themeTransition && (
          <ThemeTransition
            targetTheme={themeTransition.targetTheme}
            origin={themeTransition.origin}
            onMidpoint={handleTransitionMidpoint}
            onComplete={handleTransitionComplete}
          />
        )}
      </div>
    </MotionConfig>
  );
}
