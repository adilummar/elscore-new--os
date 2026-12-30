"use client";

import * as React from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import { hrefOf, MAX_POPUPS, type Alert } from '@/lib/alerts/alerts';

const SHOW_MS = 10_000;

/** New alerts in the corner. They leave by themselves, but not while someone is pointing at them or using them. */
export function AlertPopups({ alerts, onOpen, onClose, onCloseAll }: { alerts: Alert[]; onOpen: (a: Alert) => void; onClose: (id: string) => void; onCloseAll: () => void }) {
  const [held, setHeld] = React.useState(false);
  const newest = alerts[0]?.id;

  React.useEffect(() => {
    if (!newest || held) return;
    const t = setTimeout(onCloseAll, SHOW_MS);
    return () => clearTimeout(t);
  }, [newest, held, onCloseAll]);

  // Without this, closing the last one under the pointer would hold the next ones on screen.
  React.useEffect(() => { if (!newest) setHeld(false); }, [newest]);

  const extra = alerts.length - MAX_POPUPS;
  return (
    <div role="status" aria-live="polite" className="fixed bottom-4 left-4 right-4 sm:left-auto sm:w-96 z-[70] space-y-2 pointer-events-none"
      onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      {alerts.slice(0, MAX_POPUPS).map((a) => {
        const href = hrefOf(a);
        const text = <p className="text-sm font-medium text-slate-900 break-words">{a.message}</p>;
        return (
          <div key={a.id} className="pointer-events-auto flex items-start rounded-lg border border-slate-200 border-l-4 border-l-brand-600 bg-white shadow-xl">
            {href
              ? <Link href={href} onClick={() => onOpen(a)} className="flex-1 min-w-0 px-4 py-3 rounded-l-lg hover:bg-slate-50">{text}</Link>
              : <div className="flex-1 min-w-0 px-4 py-3">{text}</div>}
            <button type="button" onClick={() => onClose(a.id)} aria-label="Close alert" className="h-11 w-11 flex-shrink-0 inline-flex items-center justify-center text-slate-500 hover:text-slate-800">
              <X className="w-4 h-4" aria-hidden />
            </button>
          </div>
        );
      })}
      {extra > 0 && (
        <Link href="/alerts" onClick={onCloseAll} className="pointer-events-auto block rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-brand-700 shadow-xl hover:bg-slate-50">
          {extra} more
        </Link>
      )}
    </div>
  );
}
