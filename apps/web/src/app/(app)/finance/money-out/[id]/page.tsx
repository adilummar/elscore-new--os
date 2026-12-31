import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { EXPENSE_CATEGORY_LABELS, EXPENSE_DEPARTMENT_LABELS, expenseSourceText, formatDate, formatMoney, safeUrl } from '@/lib/finance/format';

import { ExpenseActions, ReversePaymentButton } from '../../components/ExpenseActions';
import { ExpenseStatusChip } from '../../components/ExpenseBits';
import { emptyIfRefused, missingPage } from '@/lib/errors/refused';
import { plainWords } from '@/lib/plain-words';

export default async function ExpensePage({ params }: { params: { id: string } }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  let expense;
  try {
    expense = await financeApi.expense(params.id);
  } catch (e) {
    missingPage(e);
  }

  const accounts = access.canPayExpense && expense.verification === 'VERIFIED' ? await financeApi.accounts({ status: 'ACTIVE' }).catch((e) => emptyIfRefused(e, [])) : [];
  const proof = safeUrl(expense.evidenceUrl);
  const mine = expense.createdBy === user?.id;

  // Segregation of duties, shown up front so people are not surprised by an error later.
  const iRecorded = mine;
  const canVerify = access.canVerifyExpense && !iRecorded;
  const canApprove = access.canApproveExpense && !iRecorded && expense.verifiedBy !== user?.id;

  return (
    <div className="space-y-8">
      <div>
        <Link href="/finance/money-out" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Money out
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold text-slate-900">{expense.businessId}</h1>
              <ExpenseStatusChip expense={expense} />
            </div>
            <p className="mt-1 text-sm text-slate-700">{expense.description}</p>
            <p className="text-sm text-slate-500">
              {expense.payeeName ?? 'No payee'} · {EXPENSE_CATEGORY_LABELS[expense.category]} · {EXPENSE_DEPARTMENT_LABELS[expense.department]} · {formatDate(expense.expenseDate)}
            </p>
            <p className="text-xs text-slate-500">{expenseSourceText(expense)}</p>
          </div>
          <ExpenseActions
            expense={expense}
            accounts={accounts}
            can={{ verify: canVerify, approve: canApprove, pay: access.canPayExpense, cancel: access.canCancelExpense, edit: mine || access.canFinanceRecordExpense }}
          />
        </div>
      </div>

      {expense.verification === 'PENDING_VERIFICATION' && access.canVerifyExpense && iRecorded && (
        <p role="status" className="rounded-md bg-slate-50 px-4 py-3 text-sm text-slate-700">You recorded this one, so someone else needs to verify it.</p>
      )}
      {expense.verification === 'RETURNED' && expense.verificationNote && (
        <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Sent back: {expense.verificationNote}</p>
      )}
      {expense.verification === 'REJECTED' && (
        <p role="status" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">Rejected{expense.verificationNote ? `: ${expense.verificationNote}` : ''}</p>
      )}
      {expense.cancelledAt && expense.cancelReason && (
        <p role="status" className="rounded-md bg-slate-50 px-4 py-3 text-sm text-slate-700">Cancelled: {expense.cancelReason}</p>
      )}
      {expense.similar.length > 0 && (
        <div role="status" className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-medium">This may be entered twice. Check before you verify or pay it.</p>
          <ul className="mt-1 space-y-0.5">
            {expense.similar.map((s) => <li key={s.id}><Link href={`/finance/money-out/${s.id}`} className="underline">{s.label}</Link></li>)}
          </ul>
        </div>
      )}
      {expense.requiresApproval && (
        <p role="status" className="rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          This is a large expense. A manager who did not record or verify it has to approve it before it can be paid.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Tile label="Amount" value={formatMoney(expense.amount, expense.currency)} />
        <Tile label="Paid" value={formatMoney(expense.amountPaid, expense.currency)} />
        <Tile label="Still to pay" value={formatMoney(expense.remaining, expense.currency)} />
      </div>

      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-slate-500">Proof</dt>
          <dd className="mt-0.5 text-slate-900">
            {proof ? <a href={proof} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline">Open proof</a> : expense.evidenceUrl ?? 'None added'}
          </dd>
        </div>
      </dl>

      <section aria-label="Payments" className="space-y-3">
        <h2 className="text-base font-medium text-slate-900">Payments</h2>
        {expense.payments.length === 0 ? (
          <p className="text-sm text-slate-500">Nothing paid yet.</p>
        ) : (
          <ul className="space-y-2">
            {expense.payments.map((p) => {
              const reversed = p.status === 'REVERSED';
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-surface px-4 py-3">
                  <div>
                    <p className={reversed ? 'text-sm font-medium text-slate-400 line-through' : 'text-sm font-medium text-slate-900'}>
                      {formatMoney(p.amount, p.currency)} paid {formatDate(p.paidAt)}
                    </p>
                    <p className="text-xs text-slate-500">
                      {p.businessId} · from {p.accountName} · {plainWords(p.method)}
                      {p.reference && ` · ${p.reference}`}
                      {reversed && ` · Reversed${p.reverseReason ? `: ${p.reverseReason}` : ''}`}
                    </p>
                  </div>
                  {access.canReverseExpensePayment && !reversed && <ReversePaymentButton expenseId={expense.id} paymentId={p.id} label={p.businessId} />}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-surface p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-semibold text-slate-900">{value}</p>
    </div>
  );
}
