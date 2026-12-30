"use server";

import type { Inbox } from '@/lib/alerts/alerts';
import { fetchApi } from '@/lib/api/client';
import { plainError } from '@/lib/errors/plain-error';

export type NotificationActionResult<T> = { ok: true; data: T } | { ok: false; message: string };

async function run<T>(fn: () => Promise<T>): Promise<NotificationActionResult<T>> {
  try { return { ok: true, data: await fn() }; } catch (e: any) { return { ok: false, message: plainError(e) }; }
}

/** Work to do and updates. `before` asks for older updates. */
export const loadInbox = (before?: string) =>
  run(() => fetchApi<Inbox>(`/notifications/inbox?limit=30${before ? `&before=${encodeURIComponent(before)}` : ''}`));

export const markNotificationRead = (id: string) =>
  run(() => fetchApi<any>(`/notifications/${id}/read`, { method: 'POST' }));

export const markAllNotificationsRead = () =>
  run(() => fetchApi<any>('/notifications/read-all', { method: 'POST' }));

/** Candidate, demo, manager and overdue context for the caller's overdue-evaluation notifications. */
export const listOverdueEvaluationContext = () =>
  run(() => fetchApi<any[]>('/tutor-hr/hiring/notifications/overdue-evaluations'));
