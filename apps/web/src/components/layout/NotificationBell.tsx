"use client";

import * as React from 'react';
import Link from 'next/link';
import { Bell, CheckCheck } from 'lucide-react';
import { AlertList, AlertTabs, EMPTY_TEXT, EVAL_TYPE, type AlertTab } from '@/components/alerts/AlertList';
import { AlertPopups } from '@/components/alerts/AlertPopups';
import { useAuth, usePermissions } from '@/components/providers/AuthProvider';
import { ALERTS_CHANGED, arrivedSince, isUnread, newestTime, POLL_MS, type Alert, type Inbox } from '@/lib/alerts/alerts';
import { listOverdueEvaluationContext, loadInbox, markAllNotificationsRead, markNotificationRead } from '@/lib/api/notifications';
import { showError } from '@/lib/errors/notify';

const EMPTY: Inbox = { todo: [], updates: [], more: false, unread: 0 };

export function NotificationBell() {
  const { hasPermission } = usePermissions();
  const { user, isInGodView } = useAuth();
  const canSeeHiring = hasPermission('tutor_lead.read');
  const [open, setOpen] = React.useState(false);
  const [tab, setTab] = React.useState<AlertTab>('todo');
  const [inbox, setInbox] = React.useState<Inbox>(EMPTY);
  const [evaluations, setEvaluations] = React.useState<Record<string, any>>({});
  const [popups, setPopups] = React.useState<Alert[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const wrap = React.useRef<HTMLDivElement>(null);
  const seenKey = `alerts-seen:${user?.id ?? ''}`;

  const load = React.useCallback(async () => {
    // A server action cut off by a page change, sign-out or rebuild resolves to nothing (or rejects): skip this poll, the next one retries.
    const r = await loadInbox().catch(() => undefined);
    if (!r) return;
    if (!r.ok) { setError(r.message); setLoaded(true); return; }
    setInbox(r.data); setError(null); setLoaded(true);

    // Only what arrives while this tab is in use pops up: older alerts are in the bell. In God View they are someone else's.
    if (!isInGodView) {
      const newest = newestTime(r.data) ?? new Date(0).toISOString();
      const seen = sessionStorage.getItem(seenKey);
      if (!seen || newest > seen) sessionStorage.setItem(seenKey, newest);
      const fresh = seen ? arrivedSince(r.data, seen) : [];
      if (fresh.length) {
        setPopups((p) => [...fresh, ...p.filter((x) => !fresh.some((f) => f.id === x.id))]);
        window.dispatchEvent(new Event(ALERTS_CHANGED));
      }
    }

    if (canSeeHiring && r.data.updates.some((n) => n.type === EVAL_TYPE)) {
      const c = await listOverdueEvaluationContext().catch(() => undefined);
      if (c?.ok) setEvaluations(Object.fromEntries(c.data.filter((x) => x.notificationId).map((x) => [x.notificationId, x])));
    }
  }, [canSeeHiring, isInGodView, seenKey]);

  React.useEffect(() => {
    load();
    const poll = () => { if (!document.hidden) load(); };
    const t = setInterval(poll, POLL_MS);
    document.addEventListener('visibilitychange', poll);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', poll); };
  }, [load]);

  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const closeAllPopups = React.useCallback(() => setPopups([]), []);
  const closePopup = (id: string) => setPopups((p) => p.filter((x) => x.id !== id));

  const openAlert = async (a: Alert) => {
    setOpen(false);
    closePopup(a.id);
    // In God View the alerts belong to the person being viewed, so they stay unread for them.
    if (isInGodView || !isUnread(a)) return;
    const readAt = new Date().toISOString();
    const mark = (list: Alert[]) => list.map((x) => (x.id === a.id ? { ...x, readAt } : x));
    setInbox((i) => ({ ...i, todo: mark(i.todo), updates: mark(i.updates), unread: Math.max(0, i.unread - 1) }));
    const r = await markNotificationRead(a.id).catch(() => undefined);
    if (!r?.ok) load();
  };
  const readAll = async () => { await markAllNotificationsRead().catch((e) => showError(e, 'Could not mark them as read.')); load(); window.dispatchEvent(new Event(ALERTS_CHANGED)); };

  const { unread } = inbox;
  const shown = inbox[tab];
  return (
    <div className="relative" ref={wrap}>
      <button
        type="button"
        onClick={() => { if (!open) { setTab(inbox.todo.length ? 'todo' : 'updates'); load(); } setOpen(!open); }}
        aria-label={`Alerts${unread ? `, ${unread} unread` : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative h-11 w-11 inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors"
      >
        <Bell className="w-5 h-5" aria-hidden />
        {unread > 0 && (
          <span className="absolute top-1 right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold leading-[18px] text-center">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div role="dialog" aria-label="Alerts"
          className="fixed sm:absolute right-2 left-2 sm:left-auto top-16 sm:top-full sm:mt-2 sm:w-[26rem] max-h-[75vh] overflow-hidden flex flex-col rounded-lg border border-slate-200 bg-white shadow-xl z-50">
          <div className="flex items-center justify-between pl-4 pr-2 pt-1">
            <h2 className="text-sm font-semibold text-slate-900">Alerts</h2>
            {!isInGodView && (
              <button type="button" onClick={readAll} disabled={unread === 0} className="min-h-[44px] px-2 inline-flex items-center gap-1 text-xs font-medium text-brand-700 disabled:text-slate-400">
                <CheckCheck className="w-3.5 h-3.5" aria-hidden />Mark all read
              </button>
            )}
          </div>
          <AlertTabs tab={tab} onChange={setTab} todoCount={inbox.todo.length} idBase="bell" />
          <div id="bell-panel" role="tabpanel" aria-labelledby={`bell-${tab}`} className="overflow-y-auto">
            {error && <p role="alert" className="p-4 text-sm text-red-700">{error}</p>}
            {!error && !loaded && <p className="p-6 text-center text-sm text-slate-500">Loading...</p>}
            {!error && loaded && shown.length === 0 && <p className="p-6 text-center text-sm text-slate-500">{EMPTY_TEXT[tab]}</p>}
            <AlertList alerts={shown} onOpen={openAlert} evaluations={evaluations} />
          </div>
          <Link href="/alerts" onClick={() => setOpen(false)} className="min-h-[44px] flex items-center justify-center border-t border-slate-200 text-sm font-medium text-brand-700 hover:bg-slate-50">
            All alerts
          </Link>
        </div>
      )}

      <AlertPopups alerts={popups} onOpen={openAlert} onClose={closePopup} onCloseAll={closeAllPopups} />
    </div>
  );
}
