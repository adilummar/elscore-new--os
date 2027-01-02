"use client";

import * as React from 'react';
import { X } from 'lucide-react';

import { Button } from '@/components/ui/Button';

/**
 * A native dialog: focus stays inside it and Escape closes it. Nothing in it is drawn until it is opened.
 * With `guard`, closing after something was typed asks first. Raise `savedKey` after a save, so that what is saved is not asked about.
 */
export function PopUp({ id, title, open, onClose, guard = false, savedKey, wide = false, children }: { id: string; title: string; open: boolean; onClose: () => void; guard?: boolean; savedKey?: number; wide?: boolean; children: React.ReactNode }) {
  const ref = React.useRef<HTMLDialogElement>(null);
  const typed = React.useRef(false);
  const [asking, setAsking] = React.useState(false);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) { if (typeof el.showModal === 'function') el.showModal(); else el.setAttribute('open', ''); }
    if (!open && el.open) el.close();
  }, [open]);
  React.useEffect(() => { typed.current = false; setAsking(false); }, [open, savedKey]);
  const mustAsk = () => guard && typed.current;
  /** The browser reports a close a little late. When the next pop-up is already open by then, that report is not about it. */
  const closed = () => { if (!ref.current?.open) onClose(); };
  const tryClose = () => { if (mustAsk()) setAsking(true); else onClose(); };
  return (
    <dialog ref={ref} onClose={closed} onCancel={(e) => { if (mustAsk()) { e.preventDefault(); setAsking(true); } }} aria-labelledby={`${id}-title`} className={`m-auto max-h-[85vh] w-[calc(100%-2rem)] ${wide ? 'max-w-2xl' : 'max-w-xl'} overflow-y-auto rounded-lg p-0 shadow-xl backdrop:bg-slate-900/50`} data-testid={`${id}-dialog`}>
      {open && (
        <div className="space-y-3 p-5" onChange={() => { typed.current = true; }}>
          <div className="flex items-center justify-between gap-2">
            <h2 id={`${id}-title`} className="text-lg font-semibold text-slate-900">{title}</h2>
            <Button type="button" size="sm" variant="ghost" aria-label="Close" onClick={tryClose}><X className="h-4 w-4" aria-hidden="true" /></Button>
          </div>
          {asking && (
            <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <span className="mr-auto">Not saved yet.</span>
              <Button type="button" size="sm" variant="outline" onClick={() => setAsking(false)}>Keep writing</Button>
              <Button type="button" size="sm" variant="ghost" onClick={onClose}>Close without saving</Button>
            </div>
          )}
          {children}
        </div>
      )}
    </dialog>
  );
}
