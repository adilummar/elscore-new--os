import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

import { QuotationReasons } from '@/components/quotations/QuotationReasons';
import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import { BILL_TYPE_LABELS, DEPARTMENT_LABELS, formatDate, formatMonth, formatMoney, safeUrl } from '@/lib/finance/format';
import { RECEIVED_INTO_LABELS, leftToSend, type Submission } from '@/lib/finance/money-in';

import { BillActions, ResubmitPaymentButton, ReverseCollectionButton } from '../../../components/BillActions';
import { BillHistory } from '../../../components/BillHistory';
import { RequestRefundButton } from '../../../components/RefundActions';
import { PaymentStatusChip } from '../../../components/StatusChip';
import { missingPage } from '@/lib/errors/refused';
import { plainWords } from '@/lib/plain-words';

const SUBMISSION_LABELS: Record<Submission['verification'], string> = {
  PENDING_VERIFICATION: 'Waiting for Finance',
  VERIFIED: 'Verified',
  RETURNED: 'Sent back',
  REJECTED: 'Rejected',
};

export default async function BillPage({ params }: { params: { id: string } }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  let bill;
  try {
    bill = await financeApi.bill(params.id);
  } catch (e) {
    missingPage(e);
  }

  const open = bill.submissions.filter((s) => s.verification !== 'VERIFIED');

  const returned = open.find((s) => s.verification === 'RETURNED' && s.submittedBy === user?.id);

  return (
    <div className="space-y-8">
      <div>
        <Link href="/finance/money-in" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Money in
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-semibold text-slate-900">{bill.businessId}</h1>
              <PaymentStatusChip status={bill.paymentStatus} />
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {bill.student.name} ({bill.student.businessId})
              {bill.parentName && ` · Parent: ${bill.parentName}`}
            </p>
            <p className="text-sm text-slate-500">
              {bill.quotation && `${bill.quotation.quotationNumber} · `}
              {bill.productName}
              {bill.billType && ` · ${BILL_TYPE_LABELS[bill.billType]}`}
              {bill.billingMonth && ` · ${formatMonth(bill.billingMonth)}`}
              {bill.hoursPurchased && ` · ${Number(bill.hoursPurchased)} hours`}
              {bill.sourceDepartment && ` · ${DEPARTMENT_LABELS[bill.sourceDepartment]}`}
            </p>
            <p className="text-sm text-slate-500">
              Bill date {formatDate(bill.createdAt)} · Created by {bill.creatorName}
            </p>
          </div>
          <a href={`/web-api/finance/bills/${bill.id}/pdf`} className="inline-flex h-10 items-center rounded-md border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">Download PDF</a>
          <BillActions bill={bill} can={{ submit: access.canSubmitPayment, edit: access.canEditBill, cancel: access.canCancelBill }} returned={returned} />
        </div>
      </div>

      {bill.paymentStatus === 'CANCELLED' && bill.cancelReason && (
        <p role="status" className="rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
          Cancelled: {bill.cancelReason}
        </p>
      )}

      {bill.notes && (
        <section aria-label="Notes" className="rounded-lg border border-slate-200 bg-surface px-4 py-3">
          <h2 className="text-xs font-medium uppercase tracking-wide text-slate-500">Notes</h2>
          <p className="mt-1 whitespace-pre-line text-sm text-slate-800">{bill.notes}</p>
        </section>
      )}

      <QuotationReasons quotation={bill.quotation} className="rounded-lg border border-slate-200 bg-surface px-4 py-3" />

      <div className="grid gap-4 sm:grid-cols-3">
        <Tile label="Bill total" value={formatMoney(bill.total, bill.currency)} />
        <Tile label="Paid and verified" value={formatMoney(bill.amountPaid, bill.currency)} />
        <Tile label="Still owed" value={formatMoney(bill.outstanding, bill.currency)} hint={bill.dueDate ? `Due ${formatDate(bill.dueDate)}` : undefined} />
      </div>

      <section aria-label="What it covers" className="space-y-3">
        <h2 className="text-base font-medium text-slate-900">What it covers</h2>
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-surface">
          <table className="w-full text-sm">
            <tbody className="divide-y divide-slate-100">
              {bill.lineItems.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2.5 text-slate-900">{l.description}{l.quantity > 1 && <span className="text-slate-500"> × {l.quantity}</span>}</td>
                  <td className="px-4 py-2.5 text-right text-slate-900">{formatMoney(l.totalAmount, bill.currency)}</td>
                </tr>
              ))}
              {Number(bill.discountAmount) > 0 && (
                <tr>
                  <td className="px-4 py-2.5 text-slate-600">Discount</td>
                  <td className="px-4 py-2.5 text-right text-slate-600">−{formatMoney(bill.discountAmount, bill.currency)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-label="Payments" className="space-y-3">
        <h2 className="text-base font-medium text-slate-900">Payments</h2>
        {bill.collections.length === 0 && open.length === 0 && <p className="text-sm text-slate-500">No payments yet.</p>}

        <ul className="space-y-2">
          {bill.collections.map((c) => {
            const receipt = c.receipts.find((r) => r.isValid) ?? c.receipts[0];
            const reversed = c.status === 'REVERSED';
            return (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-surface px-4 py-3">
                <div>
                  <p className={reversed ? 'text-sm font-medium text-slate-400 line-through' : 'text-sm font-medium text-slate-900'}>
                    {formatMoney(c.amount, c.currency)} received {formatDate(c.collectedAt)}
                  </p>
                  <p className="text-xs text-slate-500">
                    {c.businessId} · into {c.account.name}
                    {reversed && ' · Reversed'}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {receipt && !reversed && (
                    <Link href={`/finance/money-in/bills/${bill.id}/receipts/${receipt.id}`} className="text-sm font-medium text-brand-700 hover:underline">
                      Receipt {receipt.businessId}
                    </Link>
                  )}
                  {access.canRequestRefund && !reversed && <RequestRefundButton collectionId={c.id} label={c.businessId} amount={c.amount} currency={c.currency} />}
                  {access.canReverseCollection && !reversed && <ReverseCollectionButton billId={bill.id} collectionId={c.id} label={c.businessId} />}
                </div>
              </li>
            );
          })}

          {open.map((s) => {
            const proof = safeUrl(s.evidenceUrl);
            return (
              <li key={s.id} className="rounded-lg border border-dashed border-slate-300 bg-surface px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-slate-900">
                    {formatMoney(s.amountReceived, s.currency)} · {plainWords(s.paymentMethod)}
                    {(s.paidIntoAccount || s.receivedInto) && ` · paid into ${s.paidIntoAccount?.name ?? RECEIVED_INTO_LABELS[s.receivedInto!].toLowerCase()}`} · {formatDate(s.paymentDate)}
                  </p>
                  <span className="text-xs font-semibold text-slate-600">{SUBMISSION_LABELS[s.verification]}</span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  {s.businessId}
                  {s.transactionReference && ` · ${s.transactionReference}`}
                  {proof && (
                    <>
                      {' · '}
                      <a href={proof} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline">Proof</a>
                    </>
                  )}
                </p>
                {s.extraReceived && <p className="mt-1 text-sm text-slate-700">The parent paid {formatMoney(s.extraReceived, s.currency)} more than the bill.</p>}
                {s.verificationNote && <p className="mt-1 text-sm text-slate-700">Finance: {s.verificationNote}</p>}
                {s.verification === 'RETURNED' && bill.paymentStatus !== 'CANCELLED' && (
                  <div className="mt-2">
                    {Number(leftToSend(bill)) === 0 ? (
                      <p className="text-xs text-slate-500">No need to send this again: the bill is paid, or another payment for it is already waiting for Finance.</p>
                    ) : access.canSubmitPayment && s.submittedBy === user?.id ? (
                      <ResubmitPaymentButton bill={bill} submission={s} />
                    ) : (
                      <p className="text-xs text-slate-500">Waiting for the person who submitted it to correct it.</p>
                    )}
                  </div>
                )}
                {s.billChanged && s.verification === 'PENDING_VERIFICATION' && <p className="mt-1 text-xs text-amber-700">Bill was edited after this was submitted</p>}
              </li>
            );
          })}
        </ul>
      </section>

      <BillHistory events={bill.history} currency={bill.currency} />
    </div>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-surface p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-semibold text-slate-900">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
