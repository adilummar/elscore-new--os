import * as React from 'react';

import { PANEL, StatusChip } from './mentoring-ui';
import { MAX_MARKS, PaidBalance, balanceAdvice, balanceHeadline, balanceMarks, balanceStatus, waitingText } from './paid-balance-view';

const MARK = { used: 'bg-brand-600', left: 'bg-white ring-1 ring-inset ring-slate-400', extra: 'bg-red-600' } as const;
const MARK_LABEL = { used: 'Used', left: 'Left', extra: 'Held without payment' } as const;
const EDGE = { success: 'border-l-emerald-500', warning: 'border-l-amber-500', danger: 'border-l-red-600', neutral: 'border-l-slate-300', info: 'border-l-sky-500' } as const;

/** The paid class balance at the top of the Payment tab: one mark for each class the parent paid for. */
export function PaidBalanceCard({ balance }: { balance: PaidBalance }) {
  const status = balanceStatus(balance);
  const marks = balanceMarks(balance);
  const advice = balanceAdvice(balance);
  const waiting = waitingText(balance);
  const kinds = (['used', 'left', 'extra'] as const).map((k) => ({ k, n: marks.filter((m) => m === k).length })).filter((x) => x.n > 0);
  return (
    <section aria-label="Paid classes" className={`${PANEL} space-y-3 border-l-4 p-5 ${EDGE[status.tone]}`} data-testid="paid-balance" data-state={balance.state}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">Paid classes</h2>
        <StatusChip tone={status.tone}>{status.label}</StatusChip>
      </div>
      <p className="text-lg font-medium leading-snug text-slate-900">{balanceHeadline(balance)}</p>
      {marks.length > 0 && (
        <>
          <div aria-hidden="true" className={marks.length <= MAX_MARKS ? 'flex flex-wrap gap-1.5' : 'flex h-3 overflow-hidden rounded-full'}>
            {marks.length <= MAX_MARKS
              ? marks.map((m, i) => <span key={i} className={`h-5 w-5 rounded ${MARK[m]}`} />)
              : kinds.map(({ k, n }) => <span key={k} className={`${MARK[k]}`} style={{ width: `${(n / marks.length) * 100}%` }} />)}
          </div>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-800">
            {kinds.map(({ k, n }) => <li key={k} className="inline-flex items-center gap-2"><span aria-hidden="true" className={`h-3 w-3 rounded-sm ${MARK[k]}`} />{MARK_LABEL[k]}: <span className="font-medium">{n}</span></li>)}
          </ul>
        </>
      )}
      {(advice || waiting) && <p className="text-sm text-slate-700">{[advice, waiting && `${waiting}.`].filter(Boolean).join(' ')}</p>}
    </section>
  );
}

/** The same balance as one line under the student's name, on every tab. Opens the Payment tab. */
export function PaidBalanceStrip({ balance, onOpen }: { balance: PaidBalance; onOpen: () => void }) {
  const status = balanceStatus(balance);
  const advice = balanceAdvice(balance);
  const tint = status.tone === 'danger' ? 'bg-red-50 hover:bg-red-100' : status.tone === 'warning' ? 'bg-amber-50 hover:bg-amber-100' : 'bg-white hover:bg-slate-50';
  return (
    <button type="button" onClick={onOpen} data-testid="paid-balance-strip" data-state={balance.state}
      className={`flex min-h-11 w-full flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 px-5 py-2.5 text-left text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 ${tint}`}>
      <StatusChip tone={status.tone}>{status.label}</StatusChip>
      <span className="font-medium text-slate-900">{balanceHeadline(balance)}</span>
      {advice && <span className="text-slate-700">{advice}</span>}
    </button>
  );
}
