import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { DEFAULT_SUBJECTS } from '../data/portalData';
import type { AuthSession } from './session';
import type { DegreeBatch } from './semester';

const MOCK_ADMIN_EMAIL = 'admin@admin.org';
const MOCK_ADMIN_PASSWORD = 'admin';
const MOCK_ACCESS_TOKEN = 'mock-admin-token';

const MOCK_ADMIN_SESSION: AuthSession = {
  access_token: MOCK_ACCESS_TOKEN,
  refresh_token: 'mock-admin-refresh-token',
  uid: 'mock-admin-uid',
  name: 'Aarav Sharma',
  email: MOCK_ADMIN_EMAIL,
  phone: null,
  avatar: null,
};

const MOCK_DEGREE_BATCHES: DegreeBatch[] = [
  {
    hash: 'batch-s1-cs-a',
    label: "S1 B'26-CS A",
    fullLabel: "Newton School of Technology'26 (CS) (SVYASA) – S1 B'26-CS A",
    isActive: true,
    isOngoing: true,
    subjects: DEFAULT_SUBJECTS.map((s) => ({
      hash: s.id,
      name: s.name,
      fullName: s.name,
    })),
  },
  {
    hash: 'batch-s1-cs-b',
    label: "S1 B'26-CS B",
    fullLabel: "Newton School of Technology'26 (CS) (SVYASA) – S1 B'26-CS B",
    isActive: false,
    isOngoing: true,
    subjects: [
      { hash: 'b-ap-robo', name: 'AP-Robo B', fullName: 'AP-Robo B' },
      { hash: 'b-ap-robo-lab', name: 'AP-Robo Lab B 1', fullName: 'AP-Robo Lab B 1' },
      { hash: 'b-english', name: 'English B', fullName: 'English B' },
      { hash: 'b-maths-1', name: 'Maths 1 - B', fullName: 'Maths 1 - B' },
      { hash: 'b-maths-1-lab', name: 'Maths 1 Lab B 1', fullName: 'Maths 1 Lab B 1' },
      { hash: 'b-psp', name: 'PSP B', fullName: 'PSP B' },
      { hash: 'b-psp-lab', name: 'PSP Lab B 1', fullName: 'PSP Lab B 1' },
      { hash: 'b-snai', name: 'SnAI B', fullName: 'SnAI B' },
      { hash: 'b-snai-lab', name: 'SnAI Lab B 1', fullName: 'SnAI Lab B 1' },
      { hash: 'b-yoga', name: 'YOGA B 1', fullName: 'YOGA B 1' },
    ],
  },
  {
    hash: 'batch-s0-foundation',
    label: 'Foundation S0',
    fullLabel: "Newton School of Technology'26 (CS) (SVYASA) – Foundation S0",
    isActive: false,
    isOngoing: false,
    subjects: [
      { hash: 'f-bridge-math', name: 'Bridge Maths', fullName: 'Bridge Maths' },
      { hash: 'f-intro-cs', name: 'Intro to Computing', fullName: 'Intro to Computing' },
      { hash: 'f-comm', name: 'Communication Lab', fullName: 'Communication Lab' },
    ],
  },
];

function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__)
  );
}

function isMockCredentials(email: string, password: string): boolean {
  return email.trim().toLowerCase() === MOCK_ADMIN_EMAIL && password === MOCK_ADMIN_PASSWORD;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function warmRecaptchaWorker(): Promise<void> {
  if (!isTauriRuntime()) {
    return Promise.resolve();
  }
  return invoke<void>('warm_recaptcha');
}

export function sendPhoneOtp(phone: string): Promise<string> {
  if (!isTauriRuntime()) {
    return Promise.reject(
      'Backend unavailable in browser preview. Switch to Email and sign in with admin@admin.org / admin.'
    );
  }
  return invoke<string>('send_phone_otp', { phone });
}

export function verifyPhoneOtp(phone: string, otp: string): Promise<AuthSession> {
  if (!isTauriRuntime()) {
    return Promise.reject(
      'Backend unavailable in browser preview. Switch to Email and sign in with admin@admin.org / admin.'
    );
  }
  return invoke<AuthSession>('verify_phone_otp', { phone, otp });
}

export async function loginWithEmail(email: string, password: string): Promise<AuthSession> {
  if (isMockCredentials(email, password)) {
    await delay(280);
    return { ...MOCK_ADMIN_SESSION };
  }
  if (!isTauriRuntime()) {
    await delay(180);
    throw 'Invalid credentials. In local mock mode, use admin@admin.org / admin.';
  }
  return invoke<AuthSession>('login_with_email', { email, password });
}

export function requestPasswordReset(email: string): Promise<string> {
  if (!isTauriRuntime()) {
    return Promise.resolve(
      `Password reset is simulated in local mock mode for ${email.trim() || MOCK_ADMIN_EMAIL}. Use password "admin".`
    );
  }
  return invoke<string>('forgot_password', { email });
}

export function openNewtonSsoWindow(): Promise<void> {
  if (!isTauriRuntime()) {
    return Promise.reject(
      'Newton SSO requires the Tauri desktop backend. Switch to Email and sign in with admin@admin.org / admin.'
    );
  }
  return invoke<void>('open_newton_login');
}

export async function verifyStoredSession(
  accessToken: string,
  refreshToken?: string | null
): Promise<AuthSession> {
  if (accessToken === MOCK_ACCESS_TOKEN || !isTauriRuntime()) {
    return {
      ...MOCK_ADMIN_SESSION,
      access_token: accessToken || MOCK_ACCESS_TOKEN,
      refresh_token: refreshToken ?? MOCK_ADMIN_SESSION.refresh_token,
    };
  }
  return invoke<AuthSession>('verify_stored_session', {
    accessToken,
    refreshToken: refreshToken ?? null,
  });
}

export async function fetchDegreeBatches(accessToken: string): Promise<DegreeBatch[]> {
  if (accessToken === MOCK_ACCESS_TOKEN || !isTauriRuntime()) {
    await delay(120);
    return MOCK_DEGREE_BATCHES;
  }
  return invoke<DegreeBatch[]>('fetch_degree_batches', { accessToken });
}

export async function subscribeSsoEvents(
  onSuccess: (session: AuthSession) => void,
  onError: (message: string) => void
): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  const unlistenSuccess: UnlistenFn = await listen<AuthSession>('tohu:sso-success', (event) => {
    onSuccess(event.payload);
  });
  const unlistenError: UnlistenFn = await listen<string>('tohu:sso-error', (event) => {
    onError(event.payload);
  });
  return () => {
    unlistenSuccess();
    unlistenError();
  };
}
