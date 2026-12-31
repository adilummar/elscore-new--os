import { plainError } from '@/lib/errors/plain-error';

import { tutorPortalApiAction } from './actions';

/**
 * Client-side wrapper over the tutor portal bridge. A refused request or a lost connection becomes an Error carrying a
 * plain sentence, so every screen can show it as it is.
 */
export async function tutorPortalApi(path: string, method: 'GET' | 'PUT' | 'POST' = 'GET', body?: unknown): Promise<any> {
  const result = await tutorPortalApiAction(path, method, body).catch((error: unknown) => ({ ok: false as const, message: plainError(error) }));
  if (!result.ok) throw new Error(plainError(result));
  return result.data;
}
