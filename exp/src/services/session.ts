export interface AuthSession {
  access_token: string;
  refresh_token?: string | null;
  uid?: string | null;
  name: string;
  email?: string | null;
  phone?: string | null;
  avatar?: string | null;
}

const SESSION_KEY = 'tohu_auth_session';

export function readStoredSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    return parsed?.access_token ? parsed : null;
  } catch {
    return null;
  }
}

export function saveStoredSession(session: AuthSession): void {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearStoredSession(): void {
  localStorage.removeItem(SESSION_KEY);
}
