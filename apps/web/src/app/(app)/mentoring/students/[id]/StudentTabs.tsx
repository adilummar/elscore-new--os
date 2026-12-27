"use client";

import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { MAIN_TABS, MORE_TABS, TabKey } from '../../student-hub-view';
import { ActionMenu } from '../../ActionMenu';

const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500';
const look = (on: boolean): string => `inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap border-b-2 px-3.5 text-sm transition-colors ${FOCUS} ${on ? 'border-brand-600 font-semibold text-brand-700' : 'border-transparent text-slate-700 hover:bg-slate-100 hover:text-slate-900'}`;
const Count = ({ n }: { n: number }) => (n > 0 ? <span className="rounded-full bg-amber-100 px-1.5 text-xs font-semibold text-amber-900"><span className="sr-only">, </span>{n}<span className="sr-only"> need attention</span></span> : null);

const inMore = (tab: TabKey): boolean => MORE_TABS.some(([k]) => k === tab);
/** The id of the control that names the open panel. */
export const tabLabelId = (tab: TabKey): string => (inMore(tab) ? 'tab-more' : `tab-${tab}`);

/**
 * The student's sections: the daily ones in a row, the rest under More, which stays in view and takes the name of the section open inside it.
 * On a narrow screen the row is swiped, and a faded edge shows there is more.
 */
export function StudentTabs({ value, onChange, countOf }: { value: TabKey; onChange: (k: TabKey) => void; countOf: (k: TabKey) => number }) {
  const row = React.useRef<HTMLDivElement>(null);
  const [edge, setEdge] = React.useState({ left: false, right: false });
  const measure = React.useCallback(() => {
    const el = row.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setEdge((e) => (e.left === left && e.right === right ? e : { left, right }));
  }, []);

  React.useEffect(() => {
    const el = row.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, [measure]);
  // Bring the open tab into view when it changes, moving only this row and never the page.
  React.useEffect(() => {
    const el = row.current;
    const on = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && on) el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
    measure();
  }, [value, measure]);

  const open = MORE_TABS.find(([k]) => k === value);
  // Beside another section's name the count would read as that section's own, so then it shows only what is waiting there.
  const waiting = open ? countOf(open[0]) : MORE_TABS.reduce((n, [k]) => n + countOf(k), 0);
  const mask = edge.left || edge.right ? `linear-gradient(to right, ${edge.left ? 'transparent' : '#000'}, #000 2rem, #000 calc(100% - 2rem), ${edge.right ? 'transparent' : '#000'})` : undefined;
  return (
    <div className="sticky top-0 z-10 -mx-1 bg-slate-50/95 px-1 backdrop-blur">
      <div className="flex border-b border-slate-200">
        <div ref={row} role="tablist" aria-label="Student workspace" onScroll={measure} style={{ maskImage: mask, WebkitMaskImage: mask }}
          className="relative flex min-w-0 gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {MAIN_TABS.map(([k, label]) => (
            <button key={k} type="button" role="tab" id={`tab-${k}`} aria-selected={value === k} aria-controls={`panel-${k}`} onClick={() => onChange(k)} className={look(value === k)}>
              {label}<Count n={countOf(k)} />
            </button>
          ))}
        </div>
        <ActionMenu id="tab-more" className={`${look(!!open)} shrink-0`} items={MORE_TABS.map(([k, label]) => ({ key: k, label: <>{label}<Count n={countOf(k)} /></>, checked: k === value }))} onSelect={(k) => onChange(k as TabKey)}>
          {open ? <><span className="sr-only">More sections, open: </span>{open[1]}</> : 'More'}<Count n={waiting} /><ChevronDown className="h-4 w-4" aria-hidden="true" />
        </ActionMenu>
      </div>
    </div>
  );
}
