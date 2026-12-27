"use client";

import * as React from 'react';

export interface MenuItem { key: string; label: React.ReactNode; danger?: boolean; /** Set on every item of a menu that picks one of several. */ checked?: boolean }

/** A button that opens a short list of choices. Arrow keys move, Enter picks, Escape closes and returns to the button. */
export function ActionMenu({ id, label, className, items, onSelect, children }: { id?: string; label?: string; className?: string; items: ReadonlyArray<MenuItem>; onSelect: (key: string) => void; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const root = React.useRef<HTMLDivElement>(null);
  const button = React.useRef<HTMLButtonElement>(null);
  const menuId = React.useId();
  const rows = () => Array.from(root.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []);

  React.useEffect(() => {
    if (!open) return undefined;
    const all = rows();
    (all.find((r) => r.getAttribute('aria-checked') === 'true') ?? all[0])?.focus();
    const onPress = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', onPress, true);
    return () => window.removeEventListener('pointerdown', onPress, true);
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); }
      return;
    }
    if (e.key === 'Tab') { setOpen(false); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); button.current?.focus(); return; }
    const all = rows();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to = e.key === 'ArrowDown' ? (at + 1) % all.length : e.key === 'ArrowUp' ? (at - 1 + all.length) % all.length : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : -1;
    if (to >= 0) { e.preventDefault(); all[to]?.focus(); }
  };

  return (
    <div ref={root} className="relative flex shrink-0" onKeyDown={onKeyDown}>
      <button ref={button} id={id} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={() => setOpen(!open)} className={className}>{children}</button>
      {open && (
        <div id={menuId} role="menu" aria-label={label ?? 'More'} className="absolute right-0 top-full z-30 mt-1 min-w-[12rem] rounded-lg bg-white py-1 shadow-modal ring-1 ring-slate-200">
          {items.map((i) => (
            <button key={i.key} type="button" tabIndex={-1} role={i.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={i.checked}
              onClick={() => { setOpen(false); button.current?.focus(); onSelect(i.key); }}
              className={`flex min-h-11 w-full items-center gap-2 whitespace-nowrap px-4 text-left text-sm focus:outline-none ${i.danger ? 'text-red-700 hover:bg-red-50 focus:bg-red-50' : `${i.checked ? 'font-semibold text-brand-700' : 'text-slate-800'} hover:bg-slate-100 focus:bg-slate-100`}`}>{i.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}
