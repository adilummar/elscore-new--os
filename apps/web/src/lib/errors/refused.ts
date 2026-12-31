/** What a page or a read does when the API refuses it, as opposed to when it breaks. */
import { notFound } from 'next/navigation';
import { errorStatus } from './plain-error';

/** Extra data the person's role may not read is left out quietly. Any other failure is thrown, so the screen can say so. */
export function emptyIfRefused<T>(error: unknown, empty: T): T {
  if (errorStatus(error) === 403) return empty;
  throw error;
}

/** Only a record that is not there (or not theirs) is "not found". A server that is down must not look like that. */
export function missingPage(error: unknown): never {
  const status = errorStatus(error);
  if (status === null || [400, 403, 404].includes(status)) notFound();
  throw error;
}
