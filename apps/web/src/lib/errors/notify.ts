/** Short messages at the bottom of the screen, for actions that have no form of their own to show them in. */
import { errorStatus, plainError } from './plain-error';

export type NoticeKind = 'error' | 'success';
export interface Notice { kind: NoticeKind; text: string }

export const NOTICE_EVENT = 'elscore:notice';

function send(notice: Notice): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<Notice>(NOTICE_EVENT, { detail: notice }));
}

/** Something failed. `fallback` says what did not work, for errors that cannot say it themselves. */
export function showError(error: unknown, fallback?: string): void {
  console.error(fallback ?? 'Action failed', error);
  send({ kind: 'error', text: plainError(error, fallback) });
}

/** A list or count did not load. Extra data the person's role may not see is left out without a message. */
export function showLoadError(error: unknown, fallback: string): void {
  if (errorStatus(error) === 403) console.warn(fallback, error);
  else showError(error, fallback);
}

/** The person has to do something first, such as fill in a field. */
export function showProblem(text: string): void {
  send({ kind: 'error', text });
}

export function showSuccess(text: string): void {
  send({ kind: 'success', text });
}
