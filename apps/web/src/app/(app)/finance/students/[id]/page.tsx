import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, FilePlus2 } from 'lucide-react';

import { ClassStatement } from '@/components/finance/ClassStatement';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { BILL_TYPE_LABELS, formatDate, formatMonth, formatMoney, hoursLabel } from '@/lib/finance/format';
import { ENROLLMENT_LABELS } from '@/lib/finance/receivables';
import { cn } from '@/lib/utils';

import { PaymentStatusChip } from '../../components/StatusChip';
import { RecordExceptionButton } from '../../components/StudentAccountActions';
import { AdditionalBillChip, HoursChip } from '../../components/StudentBits';
import { missingPage } from '@/lib/errors/refused';

export default async function StudentAccountPage({ params }: { params: { id: string } }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  let account;
  try {
    account = await financeApi.studentAccount(params.id);
  } catch (e) {
    missingPage(e);
  }
  const { student, hours } = account;

  const purchased = Number(hours.purchased);
  const consumed = Number(hours.consumed);
  const barPercent = purchased > 0 ? Math.min(100, Math.round((consumed / purchased) * 100)) : consumed > 0 ? 100 : 0;
  const over = hours.state === 'NEGATIVE';

  return (
    <div className="space-y-8">
      <div>
        <Link href="/finance/students" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Students
        </Link>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold text-slate-900">{student.name}</h1>
          <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 ring-1 ring-inset ring-slate-200">
            {ENROLLMENT_LABELS[student.enrollmentState]}
          </span>
        </div>
        <p className="mt-1 text-sm text-slate-500">
          {student.businessId}
          {student.grade && ` · ${student.grade}`}
          {student.parentName && ` · Parent: ${student.parentName}`}
        </p>
      </div>

      <section aria-label="Hours" className="space-y-3 rounded-lg border border-slate-200 bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-medium text-slate-900">Hours</h2>
          <div className="flex flex-wrap items-center gap-2">
            <HoursChip hours={hours} />
            <AdditionalBillChip status={hours.additionalBill} />
          </div>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${consumed} of ${purchased} hours used`}>
          <div className={cn('h-full rounded-full', over ? 'bg-red-500' : hours.state === 'ZERO' ? 'bg-amber-500' : 'bg-brand-500')} style={{ width: `${barPercent}%` }} />
        </div>
        <dl className="grid grid-cols-3 gap-4 text-sm">
          <Stat label="Bought" value={`${purchased}h`} />
          <Stat label="Used (verified classes)" value={`${consumed}h`} />
          <Stat label={over ? 'Over by' : 'Left'} value={`${Math.abs(Number(hours.remaining))}h`} />
        </dl>

        {hours.additionalBill === 'BILL_MISSING' && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            <p>{hoursLabel(hours.uncovered)} {Number(hours.uncovered) === 1 ? "has" : "have"} been taught that no bill covers. Create a bill for {Number(hours.uncovered) === 1 ? "it" : "them"}, or mark {Number(hours.uncovered) === 1 ? "it" : "them"} as not chargeable.</p>
            <div className="flex flex-wrap gap-2">
              {access.canCreateBill && (
                <Link
                  href={`/finance/money-in/new?student=${student.id}&type=ADDITIONAL_HOURS&hours=${Number(hours.uncovered)}`}
                  className="inline-flex h-10 items-center gap-1.5 rounded-md bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700"
                >
                  <FilePlus2 className="h-4 w-4" aria-hidden="true" />
                  Bill the extra hours
                </Link>
              )}
              {access.canRecordException && <RecordExceptionButton studentId={student.id} uncovered={hours.uncovered} />}
            </div>
          </div>
        )}
        {hours.additionalBill === 'EXCEPTION_APPROVED' && (
          <p role="status" className="rounded-md bg-slate-50 px-4 py-3 text-sm text-slate-700">
            The extra {hoursLabel(hours.exceptionHours)} {Number(hours.exceptionHours) === 1 ? "was" : "were"} marked as not chargeable, so the parent is not billed for {Number(hours.exceptionHours) === 1 ? "it" : "them"}.
          </p>
        )}
        {hours.additionalBill === 'BILL_CREATED' && (
          <p role="status" className="rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            Hours taught beyond the original purchase are covered by an extra-hours bill.
          </p>
        )}
        {hours.state === 'ZERO' && <p className="text-sm text-amber-800">All purchased hours are used. A new bill is needed before more classes.</p>}
      </section>

      {account.totals.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-3">
          {account.totals.map((t) => (
            <React.Fragment key={t.currency}>
              <Tile label={`Billed (${t.currency})`} value={formatMoney(t.billed, t.currency)} />
              <Tile label={`Collected (${t.currency})`} value={formatMoney(t.paid, t.currency)} />
              <Tile label={`Owes (${t.currency})`} value={formatMoney(t.outstanding, t.currency)} tone={Number(t.outstanding) > 0 ? 'warn' : 'plain'} />
            </React.Fragment>
          ))}
        </div>
      )}

      {account.unbilled.length > 0 && (
        <section aria-label="Not billed yet" className="space-y-3">
          <h2 className="text-base font-medium text-slate-900">Owed but not billed yet</h2>
          <ul className="space-y-2">
            {account.unbilled.map((u) => (
              <li key={u.id}>
                <Link href={`/finance/receivables/unbilled/${u.id}`} className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm hover:border-amber-300">
                  <span className="text-slate-800">{u.reason}</span>
                  <span className="font-medium text-slate-900">{formatMoney(u.amount, u.currency)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Bills" className="space-y-3">
        <h2 className="text-base font-medium text-slate-900">Bills and payments</h2>
        {account.bills.length === 0 ? (
          <p className="text-sm text-slate-500">No bills yet.</p>
        ) : (
          <ul className="space-y-3">
            {account.bills.map((b) => (
              <li key={b.id} className="rounded-lg border border-slate-200 bg-surface px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <Link href={`/finance/money-in/bills/${b.id}`} className="text-sm font-medium text-brand-700 hover:underline">{b.businessId}</Link>
                    <span className="text-sm text-slate-600"> · {b.productName}{b.billingMonth && ` · ${formatMonth(b.billingMonth)}`}{b.hoursPurchased && ` · ${Number(b.hoursPurchased)}h`}</span>
                    <span className="block text-xs text-slate-500">
                      Billed {formatDate(b.billDate)}
                      {b.billType && ` · ${BILL_TYPE_LABELS[b.billType]}`}
                    </span>
                  </div>
                  <PaymentStatusChip status={b.paymentStatus} />
                </div>
                <p className="mt-1 text-sm text-slate-600">
                  {formatMoney(b.amountPaid, b.currency)} collected of {formatMoney(b.total, b.currency)}
                  {b.dueDate && ` · due ${formatDate(b.dueDate)}`}
                </p>
                {b.payments.length > 0 && (
                  <ul className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-xs text-slate-500">
                    {b.payments.map((p) => (
                      <li key={p.id} className={p.status === 'REVERSED' ? 'line-through' : undefined}>
                        {formatMoney(p.amount, b.currency)} on {formatDate(p.collectedAt)}
                        {p.receiptId && p.status === 'POSTED' && (
                          <>
                            {' · '}
                            <Link href={`/finance/money-in/bills/${b.id}/receipts/${p.receiptId}`} className="font-medium text-brand-700 hover:underline">{p.receiptNumber ?? 'Receipt'}</Link>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <ClassStatement studentId={student.id} />

      {account.exceptions.length > 0 && (
        <section aria-label="Exceptions" className="space-y-3">
          <h2 className="text-base font-medium text-slate-900">Hours marked not chargeable</h2>
          <ul className="space-y-2">
            {account.exceptions.map((e) => (
              <li key={e.id} className="rounded-lg border border-slate-200 bg-surface px-4 py-3 text-sm">
                <p className="font-medium text-slate-900">{hoursLabel(e.hours)}</p>
                <p className="text-slate-600">{e.reason}</p>
                <p className="text-xs text-slate-500">{formatDate(e.at)}{e.by && ` · ${e.by}`}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-lg font-semibold text-slate-900">{value}</dd>
    </div>
  );
}

function Tile({ label, value, tone = 'plain' }: { label: string; value: string; tone?: 'plain' | 'warn' }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-surface p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={cn('mt-1 text-xl font-semibold', tone === 'warn' ? 'text-red-700' : 'text-slate-900')}>{value}</p>
    </div>
  );
}
