import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { AuthSession } from './session';
import type { DegreeBatch } from './semester';

export function warmRecaptchaWorker(): Promise<void> {
  return invoke<void>('warm_recaptcha');
}

export function clearNewtonSession(): Promise<void> {
  return invoke<void>('clear_newton_session');
}

export function sendPhoneOtp(phone: string): Promise<string> {
  return invoke<string>('send_phone_otp', { phone });
}

export function verifyPhoneOtp(phone: string, otp: string): Promise<AuthSession> {
  return invoke<AuthSession>('verify_phone_otp', { phone, otp });
}

export function loginWithEmail(email: string, password: string): Promise<AuthSession> {
  return invoke<AuthSession>('login_with_email', { email, password });
}

export function requestPasswordReset(email: string): Promise<string> {
  return invoke<string>('forgot_password', { email });
}

export function openNewtonSsoWindow(): Promise<void> {
  return invoke<void>('open_newton_login');
}

export function verifyStoredSession(
  accessToken: string,
  refreshToken?: string | null
): Promise<AuthSession> {
  return invoke<AuthSession>('verify_stored_session', {
    accessToken,
    refreshToken: refreshToken ?? null,
  });
}

export interface AcademicMetric {
  completed: number;
  total: number;
  pct: number;
  pending: number;
}

export interface BatchPerformanceMetrics {
  totalLectures: number;
  totalLecturesAttended: number;
  assignments: AcademicMetric;
  quizzes: AcademicMetric;
  contests: AcademicMetric;
}

export function fetchDegreeBatches(accessToken: string): Promise<DegreeBatch[]> {
  return invoke<DegreeBatch[]>('fetch_degree_batches', { accessToken });
}

export function fetchBatchPerformance(
  accessToken: string,
  batchHash: string
): Promise<BatchPerformanceMetrics> {
  return invoke<BatchPerformanceMetrics>('fetch_batch_performance', {
    accessToken,
    batchHash,
  });
}

export async function subscribeSsoEvents(
  onSuccess: (session: AuthSession) => void,
  onError: (message: string) => void
): Promise<() => void> {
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
