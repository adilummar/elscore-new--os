import * as React from 'react';
import Link from 'next/link';

import { Card } from '@/components/ui/Card';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { DEPARTMENT_LABELS, formatDate, formatMoney, safeUrl } from '@/lib/finance/format';
import { RECEIVED_INTO_LABELS, VERIFICATION_FILTERS, type BillFilterOptions } from '@/lib/finance/money-in';
import { listRange } from '@/lib/finance/period';

import { ListFilters } from '../../components/ListFilters';
import { MoneyInTabs } from '../../components/MoneyInTabs';
import { VerificationChip } from '../../components/StatusChip';

const NO_OPTIONS: BillFilterOptions = { products: [], creators: [], submitters: [], verifiers: [] };

interface SearchParams {
  status?: string;
  search?: string;
  period?: string;
  from?: string;
  to?: string;
  submittedBy?: string;
  verifiedBy?: string;
  receivedInto?: string;
  department?: string;
  cursor?: string;
}

/** Every payment submitted against a bill, whatever happened to it, newest first. */
export default async function PaymentsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  if (!access.canReadPayments) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t see the payments list</h1>
        <p className="mt-2 text-sm text-slate-500">Each bill still shows its own payments. Ask a Finance Manager if you need the full list.</p>
      </div>
    );
  }

  const range = listRange(searchParams.period, searchParams.from, searchParams.to);
  const [page, queue, options] = await Promise.all([
    financeApi.payments({
      status: searchParams.status,
      search: searchParams.search,
      submittedBy: searchParams.submittedBy,
      verifiedBy: searchParams.verifiedBy,
      receivedInto: searchParams.receivedInto,
      department: searchParams.department,
      from: range.from,
      to: range.to,
      cursor: searchParams.cursor,
      limit: '25',
    }),
    access.canVerify ? financeApi.queue().catch(() => null) : Promise.resolve(null),
    financeApi.billFilterOptions().catch(() => NO_OPTIONS),
  ]);

  const filtered = ['status', 'search', 'period', 'submittedBy', 'verifiedBy', 'receivedInto', 'department'].some((k) => searchParams[k as keyof SearchParams]);
  const nextHref = (() => {
    if (!page.pagination.nextCursor) return null;
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...searchParams, cursor: page.pagination.nextCursor })) if (v) q.set(k, v);
    return `/finance/money-in/payments?${q.toString()}`;
  })();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Money in</h1>
        <p className="mt-1 text-sm text-slate-500">Bills and the payments against them.</p>
      </div>

      <MoneyInTabs active="payments" canReadPayments={access.canReadPayments} canVerify={access.canVerify} waiting={queue?.data.length ?? 0} />

      <ListFilters
        label="Payment filters"
        searchLabel="Search"
        searchPlaceholder="Payment, bill, student or reference"
        dateLabel="Submitted"
        selects={[
          { name: 'status', label: 'Verification', allLabel: 'All', options: VERIFICATION_FILTERS },
          { name: 'receivedInto', label: 'Paid into', allLabel: 'Bank or cash', options: Object.entries(RECEIVED_INTO_LABELS).map(([value, label]) => ({ value, label })) },
          { name: 'submittedBy', label: 'Submitted by', allLabel: 'Anyone', options: options.submitters.map((p) => ({ value: p.id, label: p.name })) },
          { name: 'verifiedBy', label: 'Verified by', allLabel: 'Anyone', options: options.verifiers.map((p) => ({ value: p.id, label: p.name })) },
          ...(access.canFilterDepartments ? [{ name: 'department', label: 'Department', allLabel: 'All departments', options: Object.entries(DEPARTMENT_LABELS).map(([value, label]) => ({ value, label })) }] : []),
        ]}
      />

      {page.data.length === 0 ? (
        <Card className="p-8 text-center">
          <h2 className="text-base font-medium text-slate-900">No payments here</h2>
          <p className="mt-2 text-sm text-slate-500">
            {filtered ? 'Nothing matches those filters. Try a longer date range or clear a filter.' : 'Payments appear here once Sales or Academics submit them against a bill.'}
          </p>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-surface">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-2.5">Submitted</th>
                <th scope="col" className="px-4 py-2.5">Bill and student</th>
                <th scope="col" className="px-4 py-2.5">How it was paid</th>
                <th scope="col" className="px-4 py-2.5 text-right">Amount</th>
                <th scope="col" className="px-4 py-2.5">Status</th>
                <th scope="col" className="px-4 py-2.5">Checked by</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {page.data.map((s) => {
                const student = [s.invoice.student.firstName, s.invoice.student.lastName].filter(Boolean).join(' ');
                const proof = safeUrl(s.evidenceUrl);
                return (
                  <tr key={s.id} className="align-top hover:bg-slate-50/60">
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                      {formatDate(s.submittedAt)}
                      <span className="block max-w-[160px] truncate text-xs text-slate-500" title={s.submittedByName}>by {s.submittedByName}</span>
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/finance/money-in/bills/${s.invoice.id}`} className="font-medium text-brand-700 hover:underline">{s.invoice.businessId}</Link>
                      <span className="block text-xs text-slate-500">{student} · {s.businessId}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {s.paymentMethod}
                      {s.receivedInto && <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700">{RECEIVED_INTO_LABELS[s.receivedInto]}</span>}
                      <span className="block text-xs text-slate-500">
                        Paid {formatDate(s.paymentDate)}
                        {s.transactionReference && ` · ${s.transactionReference}`}
                        {proof && (
                          <>
                            {' · '}
                            <a href={proof} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline">Proof</a>
                          </>
                        )}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-slate-900">{formatMoney(s.amountReceived, s.currency)}</td>
                    <td className="px-4 py-3"><VerificationChip status={s.verification} /></td>
                    <td className="px-4 py-3 text-slate-700">
                      {s.verifiedByName ? (
                        <>
                          <span className="block max-w-[180px] truncate" title={s.verifiedByName}>{s.verifiedByName}</span>
                          {s.verifiedAt && <span className="block text-xs text-slate-500">{formatDate(s.verifiedAt)}</span>}
                          {s.verificationNote && <span className="block max-w-[220px] text-xs text-slate-500">“{s.verificationNote}”</span>}
                        </>
                      ) : (
                        <span className="text-slate-500">Not yet</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {nextHref && (
        <div className="text-center">
          <Link href={nextHref} className="inline-flex h-10 items-center rounded-md border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">Next page</Link>
        </div>
      )}
    </div>
  );
}
