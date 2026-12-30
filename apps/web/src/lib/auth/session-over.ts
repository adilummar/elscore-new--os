/**
 * Whether a failed /auth/me means this sign-in no longer works. Only a refusal does. When the API is restarting,
 * unreachable or busy, the sign-in is still good, and clearing it would sign everyone out.
 */
export function isSessionOver(error: unknown): boolean {
  const e = error as { message?: string; status?: number } | null;
  return e?.message === 'UNAUTHORIZED' || e?.status === 401 || e?.status === 403 || e?.status === 404;
}
