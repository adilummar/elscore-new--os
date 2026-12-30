"use client";

import * as React from 'react';
import { AlertList, AlertTabs, EMPTY_TEXT, type AlertTab } from '@/components/alerts/AlertList';
import { useAuth } from '@/components/providers/AuthProvider';
import { Button } from '@/components/ui/Button';
import { ALERTS_CHANGED, isUnread, type Alert, type Inbox } from '@/lib/alerts/alerts';
import { loadInbox, markNotificationRead } from '@/lib/api/notifications';

export function AlertsClient() {
  const { isInGodView } = useAuth();
  const [tab, setTab] = React.useState<AlertTab>('todo');
  const [inbox, setInbox] = React.useState<Inbox | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async (before?: string) => {
    setBusy(true);
    const r = await loadInbox(before).catch(() => undefined);
    setBusy(false);
    if (!r?.ok) { setError(r?.message ?? 'The alerts could not be loaded. Try again.'); return; }
    setError(null);
    setInbox((old) => (before && old ? { ...r.data, updates: [...old.updates, ...r.data.updates.filter((n) => !old.updates.some((o) => o.id === n.id))] } : r.data));
  }, []);
  React.useEffect(() => {
    const refresh = () => load();
    refresh();
    window.addEventListener(ALERTS_CHANGED, refresh);
    return () => window.removeEventListener(ALERTS_CHANGED, refresh);
  }, [load]);

  const open = async (a: Alert) => {
    if (isInGodView || !isUnread(a)) return;
    const readAt = new Date().toISOString();
    const mark = (list: Alert[]) => list.map((x) => (x.id === a.id ? { ...x, readAt } : x));
    setInbox((i) => i && { ...i, todo: mark(i.todo), updates: mark(i.updates) });
    await markNotificationRead(a.id).catch(() => undefined);
  };

  const shown = inbox?.[tab] ?? [];
  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Alerts</h1>
      <div className="rounded-lg border border-slate-200 bg-white shadow-sm overflow-hidden">
        <AlertTabs tab={tab} onChange={setTab} todoCount={inbox?.todo.length ?? 0} idBase="alerts" />
        <div id="alerts-panel" role="tabpanel" aria-labelledby={`alerts-${tab}`}>
          {error && (
            <div role="alert" className="p-4 flex flex-wrap items-center gap-3 text-sm text-red-700">
              {error}
              <Button variant="outline" onClick={() => load()}>Try again</Button>
            </div>
          )}
          {!error && !inbox && <p className="p-6 text-center text-sm text-slate-500">Loading...</p>}
          {inbox && shown.length === 0 && <p className="p-6 text-center text-sm text-slate-500">{EMPTY_TEXT[tab]}</p>}
          <AlertList alerts={shown} onOpen={open} />
          {tab === 'updates' && inbox?.more && (
            <div className="p-3 border-t border-slate-100 text-center">
              <Button variant="outline" disabled={busy} onClick={() => load(inbox.updates[inbox.updates.length - 1]?.createdAt)}>{busy ? 'Loading...' : 'Show older'}</Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
