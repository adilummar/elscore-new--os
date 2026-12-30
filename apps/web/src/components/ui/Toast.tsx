'use client';

import * as React from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

import { cn } from '@/lib/utils';
import { guardActions } from '@/lib/errors/action-guard';
import { NOTICE_EVENT, showError, type Notice } from '@/lib/errors/notify';

const SUCCESS_MS = 5000;
const MOST_AT_ONCE = 3;

type Shown = Notice & { id: number };

/**
 * The app's one place for short messages (see lib/errors/notify). It is also the safety net: a failure no screen
 * handled is shown here, so a button never fails without a word. Problems stay until the person closes them.
 */
export function Toaster() {
  const [notices, setNotices] = React.useState<Shown[]>([]);
  const nextId = React.useRef(1);
  const close = React.useCallback((id: number) => setNotices((all) => all.filter((n) => n.id !== id)), []);

  React.useEffect(() => {
    const original = window.fetch;
    const guarded = guardActions(original.bind(window));
    window.fetch = guarded;

    const onNotice = (event: Event) => {
      const notice = (event as CustomEvent<Notice>).detail;
      const id = nextId.current++;
      // The same message again replaces the old one instead of piling up.
      setNotices((all) => [...all.filter((n) => n.text !== notice.text), { ...notice, id }].slice(-MOST_AT_ONCE));
      if (notice.kind === 'success') window.setTimeout(() => close(id), SUCCESS_MS);
    };
    const onUnhandled = (event: PromiseRejectionEvent) => {
      if ((event.reason as { name?: string } | null)?.name === 'AbortError') return;
      showError(event.reason);
    };

    window.addEventListener(NOTICE_EVENT, onNotice);
    window.addEventListener('unhandledrejection', onUnhandled);
    return () => {
      if (window.fetch === guarded) window.fetch = original;
      window.removeEventListener(NOTICE_EVENT, onNotice);
      window.removeEventListener('unhandledrejection', onUnhandled);
    };
  }, [close]);

  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-3 z-[100] flex flex-col items-stretch gap-2 sm:left-auto sm:right-4 sm:bottom-4 sm:w-96">
      {notices.map((notice) => {
        const failed = notice.kind === 'error';
        const Icon = failed ? AlertCircle : CheckCircle2;
        return (
          <div
            key={notice.id}
            role={failed ? 'alert' : 'status'}
            className={cn(
              'pointer-events-auto flex items-start gap-2 rounded-md border bg-white py-2 pl-3 pr-1 text-sm shadow-lg',
              failed ? 'border-red-300 text-red-800' : 'border-green-300 text-green-800',
            )}
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="min-w-0 flex-1 break-words">{notice.text}</p>
            <button
              type="button"
              onClick={() => close(notice.id)}
              aria-label="Close message"
              className="-my-1 flex h-8 w-8 shrink-0 items-center justify-center rounded text-slate-500 hover:text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
