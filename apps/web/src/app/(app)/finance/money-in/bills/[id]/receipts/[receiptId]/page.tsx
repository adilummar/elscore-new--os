import * as React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

import { financeApi } from '@/lib/finance/api';
import { formatDate, formatMoney } from '@/lib/finance/format';

import { PrintButton } from '../../../../../components/PrintButton';

export default async function ReceiptPage({ params }: { params: { id: string; receiptId: string } }) {
  let bill;
  try {
    bill = await financeApi.bill(params.id);
  } catch {
    notFound();
  }
  const collection = bill.collections.find((c) => c.receipts.some((r) => r.id === params.receiptId));
  const receipt = collection?.receipts.find((r) => r.id === params.receiptId);
  if (!collection || !receipt) notFound();

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div className="flex items-center justify-between print:hidden">
        <Link href={`/finance/money-in/bills/${bill.id}`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {bill.businessId}
        </Link>
        <PrintButton />
      </div>

      <article className="space-y-6 rounded-lg border border-slate-200 bg-surface p-8 print:border-0 print:p-0">
        <header className="flex items-start justify-between">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Payment receipt</h1>
            <p className="text-sm text-slate-500">El Score Academy</p>
          </div>
          <div className="text-right">
            <p className="text-sm font-medium text-slate-900">{receipt.businessId}</p>
            <p className="text-xs text-slate-500">{formatDate(receipt.generatedAt)}</p>
          </div>
        </header>

        {!receipt.isValid && <p className="rounded-md bg-red-50 px-3 py-2 text-sm font-medium text-red-800">This receipt is void. The payment was reversed.</p>}

        <div>
          <p className="text-sm text-slate-500">Amount received</p>
          <p className="text-3xl font-semibold text-slate-900">{formatMoney(collection.amount, collection.currency)}</p>
        </div>

        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
          <Row label="Student">{bill.student.name} ({bill.student.businessId})</Row>
          {bill.parentName && <Row label="Parent">{bill.parentName}</Row>}
          <Row label="For">{bill.productName}</Row>
          <Row label="Bill">{bill.businessId}</Row>
          <Row label="Paid on">{formatDate(collection.collectedAt)}</Row>
          <Row label="Still owed on this bill">{formatMoney(bill.outstanding, bill.currency)}</Row>
        </dl>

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
