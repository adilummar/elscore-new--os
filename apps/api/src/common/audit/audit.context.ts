import { AsyncLocalStorage } from 'async_hooks';

export interface AuditContextState {
  realActorId?: string;
  isGodView?: boolean;
  /** The one role a person with several chose to work in, for this request. Only that role's permissions count for them. */
  activeRole?: { userId: string; role: string };
}

export const AuditContext = new AsyncLocalStorage<AuditContextState>();
