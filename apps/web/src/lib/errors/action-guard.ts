/**
 * Next.js gives a screen `undefined`, not an error, when a save is answered by anything but its own reply: the sign-in
 * page after the session ended, or the web server's "bad gateway" page during an update. The screen then carried on as
 * if the save had worked. This turns those replies into an error, so the save is reported as failed.
 */
import { OFFLINE_MESSAGE, OUTDATED_PAGE_MESSAGE, SIGNED_OUT_MESSAGE, UNREACHABLE_MESSAGE } from './plain-error';

const ACTION_HEADER = 'Next-Action';
const ACTION_REPLY = 'text/x-component';

export function actionReplyProblem(response: Pick<Response, 'status' | 'redirected' | 'url' | 'headers'>): string | null {
  if ((response.headers.get('content-type') ?? '').startsWith(ACTION_REPLY) || response.headers.get('x-action-redirect')) return null;
  if (response.redirected && /\/login(\?|$)/.test(response.url)) return SIGNED_OUT_MESSAGE;
  if (response.status === 404) return OUTDATED_PAGE_MESSAGE;
  if (response.status >= 500) return UNREACHABLE_MESSAGE;
  return null;
}

export function guardActions(send: typeof fetch): typeof fetch {
  return async (input, init) => {
    const isAction = new Headers(init?.headers).has(ACTION_HEADER);
    if (!isAction) return send(input, init);
    let response: Response;
    try {
      response = await send(input, init);
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw error;
      console.error('[ACTION] no reply', error);
      throw new Error(OFFLINE_MESSAGE);
    }
    const problem = actionReplyProblem(response);
    if (problem) {
      console.error('[ACTION] unusable reply', response.status, response.url);
      throw new Error(problem);
    }
    return response;
  };
}
