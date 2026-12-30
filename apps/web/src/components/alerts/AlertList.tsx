"use client";

import * as React from 'react';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { hrefOf, isUnread, type Alert } from '@/lib/alerts/alerts';
import { fmtIstShortDateTime } from '@/lib/time';
import { cn } from '@/lib/utils';

/** The overdue tutor evaluation alert shows more than its message. */
export const EVAL_TYPE = 'TUTOR_EVALUATION_OVERDUE';

const dt = (v?: string | null) => (v ? fmtIstShortDateTime(v) : '-');

function duration(mins: number): string {
  if (mins < 1) return 'less than a minute';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h >= 24) { const d = Math.floor(h / 24); return `${d}d ${h % 24}h`; }
  return h ? `${h}h ${m}m` : `${m}m`;
}

function EvaluationBody({ c, createdAt }: { c: any; createdAt: string }) {
  return (
    <div className="space-y-1">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
        <AlertTriangle className={cn('w-4 h-4', c.evaluationStatus === 'OVERDUE' ? 'text-red-600' : 'text-slate-400')} aria-hidden />
        Overdue evaluation: {c.candidate.name ?? c.candidate.candidateId}
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-slate-600">
        <dt className="text-slate-500">Candidate ID</dt><dd>{c.candidate.candidateId}</dd>
        <dt className="text-slate-500">Demo</dt><dd>{dt(c.demoScheduledAt)}</dd>
        <dt className="text-slate-500">Completed</dt><dd>{dt(c.demoCompletedAt)}</dd>
        <dt className="text-slate-500">Manager</dt><dd className="break-all">{c.assignedManager}</dd>
        <dt className="text-slate-500">Status</dt>
        <dd className={c.evaluationStatus === 'OVERDUE' ? 'text-red-700 font-medium' : 'text-brand-700 font-medium'}>
          {c.evaluationStatus === 'OVERDUE' ? 'Evaluation pending' : `Evaluated ${dt(c.evaluatedAt)}`}
        </dd>
        <dt className="text-slate-500">{c.evaluationStatus === 'OVERDUE' ? 'Overdue by' : 'Was overdue by'}</dt><dd>{duration(c.overdueMinutes)}</dd>
        <dt className="text-slate-500">Notified</dt><dd>{dt(c.notifiedAt ?? createdAt)}</dd>
      </dl>
    </div>
  );
}

export function AlertList({ alerts, onOpen, evaluations = {} }: { alerts: Alert[]; onOpen: (a: Alert) => void; evaluations?: Record<string, any> }) {
  return (
    <ul className="divide-y divide-slate-100">
      {alerts.map((a) => {
        const href = hrefOf(a);
        const unread = isUnread(a);
        const c = a.type === EVAL_TYPE ? evaluations[a.id] : null;
        const body = c ? <EvaluationBody c={c} createdAt={a.createdAt} /> : (
          <>
            <p className={cn('text-sm break-words', unread ? 'font-medium text-slate-900' : 'text-slate-700')}>{a.message}</p>
            <p className="text-xs text-slate-500 mt-0.5">{dt(a.createdAt)}</p>
          </>
        );
        const cls = 'flex-1 min-w-0 block px-3 py-3 text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500';
        return (
          <li key={a.id} className="flex">
            <span className={cn('mt-[1.125rem] ml-3 h-2 w-2 rounded-full flex-shrink-0', unread ? 'bg-brand-600' : 'bg-transparent')} aria-label={unread ? 'Unread' : 'Read'} role="img" />
            {href
              ? <Link href={href} className={cls} onClick={() => onOpen(a)}>{body}</Link>
              : <button type="button" className={cls} onClick={() => onOpen(a)}>{body}</button>}
          </li>
        );
      })}
    </ul>
  );
}

export type AlertTab = 'todo' | 'updates';

export function AlertTabs({ tab, onChange, todoCount, idBase }: { tab: AlertTab; onChange: (t: AlertTab) => void; todoCount: number; idBase: string }) {
  const tabs: [AlertTab, string][] = [['todo', `To do (${todoCount})`], ['updates', 'Updates']];
  return (
    <div role="tablist" aria-label="Alerts" className="flex border-b border-slate-200 px-2"
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        const next = tab === 'todo' ? 'updates' : 'todo';
        onChange(next);
        document.getElementById(`${idBase}-${next}`)?.focus();
      }}>
      {tabs.map(([key, label]) => (
        <button key={key} id={`${idBase}-${key}`} type="button" role="tab" aria-selected={tab === key} aria-controls={`${idBase}-panel`} tabIndex={tab === key ? 0 : -1} onClick={() => onChange(key)}
          className={cn('min-h-[44px] px-3 text-sm font-medium border-b-2 -mb-px', tab === key ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-600 hover:text-slate-900')}>
          {label}
        </button>
      ))}
    </div>
  );
}

export const EMPTY_TEXT: Record<AlertTab, string> = { todo: 'Nothing to do right now.', updates: 'No updates yet.' };
