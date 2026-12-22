import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig } from 'framer-motion';
import { WindowBar } from './components/WindowBar';
import { ThemeTransition, type TransitionOrigin } from './components/ThemeTransition';
import { LoginScreen } from './screens/LoginScreen';
import { HomeScreen } from './screens/HomeScreen';
import { HomeDetailScreen } from './screens/HomeDetailScreen';
import { LiveClassesScreen } from './screens/LiveClassesScreen';
import { AcademicsScreen } from './screens/AcademicsScreen';
import { ActivityScreen } from './screens/ActivityScreen';
import { VoidScreen } from './screens/VoidScreen';
import { PortalAtmosphere } from './components/portal/PortalAtmosphere';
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
  fetchDegreeBatches,
  verifyStoredSession,
  warmRecaptchaWorker,
} from './services/bridge';
import type {
  HomeSectionId,
  PortalTab,
  TimetableClassItem,
} from './data/portalData';

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [session, setSession] = useState<AuthSession | null>(readStoredSession);
  const [activeTab, setActiveTab] = useState<PortalTab>('home');
  const [homeSection, setHomeSection] = useState<HomeSectionId | null>(null);
  const [liveContext, setLiveContext] = useState<{
    classItem: TimetableClassItem | null;
    date: Date;
  } | null>(null);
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

  const handleSelectTab = useCallback((tab: PortalTab) => {
    setActiveTab(tab);
    setHomeSection(null);
    setLiveContext(null);
  }, []);

  const handleJoinClass = useCallback(
    (classItem: TimetableClassItem, date: Date) => {
      setLiveContext({ classItem, date });
      setActiveTab('home');
      setHomeSection('live');
    },
    []
  );

  const handleSignOut = useCallback(() => {
    clearStoredSession();
    clearSelectedBatchHash();
    setSession(null);
    setActiveTab('home');
    setHomeSection(null);
    setLiveContext(null);
    setBatches([]);
    setSelectedBatchHashState(null);
    setBatchError(null);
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
    setActiveTab('home');
    setHomeSection(null);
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
          activeTab={activeTab}
          homeSection={homeSection}
          onSelectTab={handleSelectTab}
          session={session}
          theme={theme}
          batches={batches}
          selectedBatchHash={selectedBatchHash}
          loadingBatches={loadingBatches}
          onSelectBatch={handleSelectBatch}
          onSelectTheme={beginThemeTransition}
          onSignOut={handleSignOut}
        />

        {session ? (
          <AnimatePresence mode="wait">
            {activeTab === 'home' && homeSection === null && (
              <HomeScreen
                key="home"
                session={session}
                activeBatch={activeBatch}
                batchError={batchError}
                onOpenSection={setHomeSection}
                onJoinClass={handleJoinClass}
              />
            )}
            {activeTab === 'home' && homeSection === 'live' && (
              <LiveClassesScreen
                key="home-live"
                date={liveContext?.date ?? new Date()}
                focusedClass={liveContext?.classItem ?? null}
                onBack={() => {
                  setHomeSection(null);
                  setLiveContext(null);
                }}
              />
            )}
            {activeTab === 'home' &&
              homeSection !== null &&
              homeSection !== 'live' && (
                <HomeDetailScreen
                  key={`home-${homeSection}`}
                  section={homeSection}
                  onBack={() => setHomeSection(null)}
                />
              )}
            {activeTab === 'academics' && (
              <AcademicsScreen key="academics" activeBatch={activeBatch} />
            )}
            {activeTab === 'activity' && (
              <ActivityScreen key="activity" activeBatch={activeBatch} />
            )}
            {activeTab === 'void' && <VoidScreen key="void" />}
          </AnimatePresence>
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
