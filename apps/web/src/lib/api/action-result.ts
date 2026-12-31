import { plainError, SERVER_FAULT_MESSAGE } from '@/lib/errors/plain-error';

/**
 * Server Actions must not throw API errors to the browser: in a production build Next.js replaces the message
 * of anything thrown out of a Server Action with a generic "Server Components render" text, so a plain
 * validation message ("firstName should not be empty") never reaches the user. Actions return a result instead.
 */
export type ActionResult<T> = { ok: true; data: T } | { ok: false; message: string };

export const GENERIC_ACTION_ERROR = SERVER_FAULT_MESSAGE;

/**
 * Runs an action and turns any failure into a result with a plain sentence (see lib/errors/plain-error).
 * An error that did not come from the API is a fault in the app: its text stays in the server log.
 */
export async function toActionResult<T>(run: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await run() };
  } catch (error) {
    const known = typeof (error as { status?: unknown } | null)?.status === 'number' || (error as { message?: unknown } | null)?.message === 'UNAUTHORIZED';
    if (!known) console.error('[ACTION ERROR]', error);
    return { ok: false, message: known ? plainError(error) : GENERIC_ACTION_ERROR };
  }
}
