export interface Alert {
  id: string;
  type: string;
  message: string;
  action: string | null;
  entityType: string | null;
  entityId: string | null;
  readAt: string | null;
  createdAt: string;
  /** On an update: it asked for work that is done now. */
  done?: boolean;
}

export interface Inbox {
  todo: Alert[];
  updates: Alert[];
  more: boolean;
  unread: number;
}

export const POLL_MS = 30_000;
/** Sent on the window when the bell finds new alerts or marks them read, so the All alerts page shows the same. */
export const ALERTS_CHANGED = 'alerts-changed';
/** How many pop-ups show at once; the rest wait in the bell. */
export const MAX_POPUPS = 3;

/** The page an alert opens. */
export function hrefOf(a: Alert): string | null {
  return a.action || (a.entityType === 'TutorLead' && a.entityId ? `/tutor-hr/hiring/candidates/${a.entityId}` : null);
}

/** An unread dot is for something that still needs reading: never for work that is already done. */
export const isUnread = (a: Alert) => !a.readAt && !a.done;

/** The time of the newest alert, or null when there is none. ISO times sort as text. */
export function newestTime(inbox: Pick<Inbox, 'todo' | 'updates'>): string | null {
  return [...inbox.todo, ...inbox.updates].reduce<string | null>((latest, a) => (!latest || a.createdAt > latest ? a.createdAt : latest), null);
}

/** Alerts that came after `since` and still matter, newest first. */
export function arrivedSince(inbox: Pick<Inbox, 'todo' | 'updates'>, since: string): Alert[] {
  return [...inbox.todo, ...inbox.updates].filter((a) => a.createdAt > since && isUnread(a)).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}
