import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ShieldCheck } from 'lucide-react';
import { TACTILE_SPRING } from '../configuration/motion';

const ADMIN_STORAGE_KEY = 'tohu_admin_enabled';
const ADMIN_PASSCODE = 'DVA';

function readStoredAdmin(): boolean {
  try {
    return localStorage.getItem(ADMIN_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeStoredAdmin(enabled: boolean): void {
  try {
    if (enabled) {
      localStorage.setItem(ADMIN_STORAGE_KEY, 'true');
    } else {
      localStorage.removeItem(ADMIN_STORAGE_KEY);
    }
  } catch {}
}

interface AdminContextValue {
  isAdmin: boolean;
  disableAdmin: () => void;
}

const AdminContext = createContext<AdminContextValue>({
  isAdmin: false,
  disableAdmin: () => {},
});

export function useAdmin(): AdminContextValue {
  return useContext(AdminContext);
}

interface AdminProviderProps {
  active: boolean;
  signedIn: boolean;
  children: ReactNode;
}

export function AdminProvider({ active, signedIn, children }: AdminProviderProps) {
  const [isAdmin, setIsAdmin] = useState<boolean>(readStoredAdmin);
  const [promptOpen, setPromptOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const prevSignedInRef = useRef(signedIn);

  const disableAdmin = useCallback(() => {
    setIsAdmin(false);
    writeStoredAdmin(false);
  }, []);

  const closePrompt = useCallback(() => {
    setPromptOpen(false);
    setPassword('');
    setError(null);
  }, []);

  useEffect(() => {
    if (prevSignedInRef.current && !signedIn) {
      setIsAdmin(false);
      writeStoredAdmin(false);
      closePrompt();
    }
    prevSignedInRef.current = signedIn;
  }, [signedIn, closePrompt]);

  useEffect(() => {
    if (!active) {
      closePrompt();
    }
  }, [active, closePrompt]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (
        active &&
        !isAdmin &&
        event.metaKey &&
        event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey &&
        (event.code === 'KeyA' || event.key.toLowerCase() === 'a')
      ) {
        event.preventDefault();
        event.stopPropagation();
        setPassword('');
        setError(null);
        setPromptOpen(true);
        return;
      }

      if (promptOpen && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closePrompt();
      }
    }

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [active, isAdmin, promptOpen, closePrompt]);

  useEffect(() => {
    if (!promptOpen) return;
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [promptOpen]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password === ADMIN_PASSCODE) {
      setIsAdmin(true);
      writeStoredAdmin(true);
      closePrompt();
    } else {
      setError('Incorrect password');
      setPassword('');
      inputRef.current?.focus();
    }
  }

  return (
    <AdminContext.Provider value={{ isAdmin, disableAdmin }}>
      {children}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {promptOpen && (
              <motion.div
                className="admin-prompt-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                onMouseDown={(e) => {
                  if (e.target === e.currentTarget) closePrompt();
                }}
              >
                <motion.form
                  role="dialog"
                  aria-modal="true"
                  aria-label="Admin access"
                  className="admin-prompt-card"
                  onSubmit={handleSubmit}
                  initial={{ opacity: 0, y: 10, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.96 }}
                  transition={TACTILE_SPRING}
                >
                  <div className="admin-prompt-head">
                    <span className="admin-prompt-icon" aria-hidden="true">
                      <ShieldCheck size={16} />
                    </span>
                    <div>
                      <h2 className="admin-prompt-title">Admin Access</h2>
                      <p className="admin-prompt-sub">Enter the password to enable admin controls.</p>
                    </div>
                  </div>

                  <input
                    ref={inputRef}
                    type="password"
                    className={`admin-prompt-input${error ? ' is-error' : ''}`}
                    placeholder="Password"
                    aria-label="Admin password"
                    autoComplete="off"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError(null);
                    }}
                  />

                  {error && <span className="admin-prompt-error">{error}</span>}

                  <div className="admin-prompt-actions">
                    <button
                      type="button"
                      className="admin-prompt-btn is-ghost pressable"
                      onClick={closePrompt}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="admin-prompt-btn is-primary pressable"
                    >
                      Unlock
                    </button>
                  </div>
                </motion.form>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </AdminContext.Provider>
  );
}
