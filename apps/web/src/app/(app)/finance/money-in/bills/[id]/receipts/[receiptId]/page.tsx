import * as React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

import { financeApi } from '@/lib/finance/api';
import { BILL_TYPE_LABELS, DEPARTMENT_LABELS, formatDate, formatMonth, formatMoney } from '@/lib/finance/format';
import { RECEIVED_INTO_LABELS } from '@/lib/finance/money-in';

import { PrintButton } from '../../../../../components/PrintButton';
import { ReceiptDownloadLink, ReceiptStatusChip } from '../../../../../components/ReceiptBits';
import { missingPage } from '@/lib/errors/refused';
import { plainWords } from '@/lib/plain-words';

export default async function ReceiptPage({ params }: { params: { id: string; receiptId: string } }) {
  let receipt;
  try {
    receipt = await financeApi.receipt(params.receiptId);
  } catch (e) {
    missingPage(e);
  }
  // The address names the bill too; a receipt reached through another bill's address does not exist.
  if (receipt.bill.id !== params.id) notFound();
  const { bill, payment } = receipt;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/finance/money-in/bills/${bill.id}`} className="inline-flex min-h-[44px] items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {bill.businessId}
        </Link>
        <div className="flex gap-2">
          <ReceiptDownloadLink id={receipt.id} label={receipt.businessId} />
          <PrintButton />
        </div>
      </div>

      <article className="space-y-6 rounded-lg border border-slate-200 bg-surface p-6 sm:p-8 print:border-0 print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Payment receipt</h1>
            <p className="text-sm text-slate-500">El Score Academy</p>
          </div>
          <div className="text-right">
            <p className="text-sm font-medium text-slate-900">{receipt.businessId}</p>
            <p className="text-xs text-slate-500">Issued {formatDate(receipt.generatedAt)}</p>
            <div className="mt-1.5"><ReceiptStatusChip status={receipt.status} /></div>
          </div>
        </header>

        {receipt.status === 'VOID' && (
          <p role="status" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
            This receipt is void. The payment was reversed.
          </p>
        )}

        <div>
          <p className="text-sm text-slate-500">Amount received</p>
          <p className="text-3xl font-semibold tabular-nums text-slate-900">{formatMoney(receipt.amount, receipt.currency)}</p>
        </div>

        <section aria-labelledby="rcpt-payment" className="space-y-3">
          <h2 id="rcpt-payment" className="text-xs font-medium uppercase tracking-wide text-slate-500">Payment</h2>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            <Row label="Payment date">{formatDate(payment.paymentDate)}</Row>
            <Row label="Payment method">
              {plainWords(payment.method)}
              {payment.receivedInto && ` · ${RECEIVED_INTO_LABELS[payment.receivedInto].toLowerCase()}`}
            </Row>
            <Row label="Transaction reference">{payment.transactionReference || 'None given'}</Row>
            <Row label="Verified on">
              {formatDate(payment.verifiedAt)}
              {payment.verifiedByName && <span className="text-slate-500"> by {payment.verifiedByName}</span>}
            </Row>
            <Row label="Received into">{receipt.collection.account.name}</Row>
            <Row label="Collection">{receipt.collection.businessId}</Row>
          </dl>
        </section>

        <section aria-labelledby="rcpt-bill" className="space-y-3 border-t border-slate-100 pt-5">
          <h2 id="rcpt-bill" className="text-xs font-medium uppercase tracking-wide text-slate-500">Bill</h2>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            <Row label="Bill number">
              <Link href={`/finance/money-in/bills/${bill.id}`} className="font-medium text-brand-700 hover:underline print:text-slate-900 print:no-underline">{bill.businessId}</Link>
            </Row>
            <Row label="Student">{receipt.student.name} ({receipt.student.businessId})</Row>
            {receipt.parentName && <Row label="Parent">{receipt.parentName}</Row>}
            <Row label="For">
              {bill.productName ?? 'Not set'}
              {bill.billingMonth && ` · ${formatMonth(bill.billingMonth)}`}
            </Row>
            {(bill.billType || bill.sourceDepartment) && (
              <Row label="Type">{[bill.billType ? BILL_TYPE_LABELS[bill.billType] : null, bill.sourceDepartment ? DEPARTMENT_LABELS[bill.sourceDepartment] : null].filter(Boolean).join(' · ')}</Row>
            )}
            <Row label="Still owed on this bill">
              <span className="tabular-nums">{formatMoney(bill.outstanding, receipt.currency)}</span>
              <span className="text-slate-500"> of {formatMoney(bill.total, receipt.currency)}</span>
            </Row>
          </dl>
        </section>

        <p className="border-t border-slate-100 pt-4 text-xs text-slate-500">Issued after Finance verified this payment.</p>
      </article>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-slate-900">{children}</dd>
    </div>
  );
}
