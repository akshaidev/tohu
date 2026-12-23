export function isUnauthorizedError(err: unknown): boolean {
  return String(err ?? '').trim() === 'UNAUTHORIZED';
}

export function formatDisplayError(err: unknown): string {
  const raw = String(err ?? '').trim();
  if (!raw || isUnauthorizedError(raw)) {
    return 'Network error';
  }
  if (
    /network error|error sending request|failed to fetch|timed out|task join error/i.test(
      raw
    ) ||
    /https?:\/\//i.test(raw)
  ) {
    return 'Network error';
  }
  return raw;
}
