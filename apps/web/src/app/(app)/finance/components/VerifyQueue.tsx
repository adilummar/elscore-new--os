'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ExternalLink } from 'lucide-react';

import { QuotationReasons } from '@/components/quotations/QuotationReasons';
import { Button } from '@/components/ui/Button';
import { formatDate, formatMoney, safeUrl } from '@/lib/finance/format';
import { RECEIVED_INTO_LABELS, type EnrolmentOutcome, type QueueItem } from '@/lib/finance/money-in';
import type { FinanceAccount } from '@/lib/finance/types';

import { reviewSubmissionAction, verifyPaymentAction } from '../actions';
import { Field, FormError, inputClass } from './FormBits';
import { plainWords } from '@/lib/plain-words';

/** One plain line about what verifying did, so Finance does not have to look it up. */
export function verifiedMessage(student: string, receipt: string, enrolment: EnrolmentOutcome): string {
  const done = `Payment verified for ${student}. Receipt ${receipt}.`;
  if (enrolment?.state === 'ENROLLED') return `${done} The student is enrolled and with Mentoring.`;
  if (enrolment?.state === 'NO_DEMO') return `${done} Not enrolled yet: this student has no completed demo. It happens automatically once one is completed.`;
  if (enrolment?.state === 'NO_SUBJECTS') return `${done} Not enrolled yet: the student has no subject. Sales has been told.`;
  return done;
}

export function VerifyQueue({ items, accounts, currentUserId }: { items: QueueItem[]; accounts: FinanceAccount[]; currentUserId: string }) {
  const [openId, setOpenId] = React.useState<string | null>(items[0]?.id ?? null);
  const [done, setDone] = React.useState<string | null>(null);
  const doneRef = React.useRef<HTMLParagraphElement>(null);
  // The payment just checked may be far down a long queue: bring the result into view.
  React.useEffect(() => {
    if (done) doneRef.current?.scrollIntoView({ block: 'center' });
  }, [done]);
  return (
    <>
    {done && <p ref={doneRef} role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{done}</p>}
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.id}>
          <ReviewCard
            item={item}
            accounts={accounts.filter((a) => a.currency === item.currency)}
            mine={item.submittedBy === currentUserId}
            open={openId === item.id}
            onToggle={() => setOpenId(openId === item.id ? null : item.id)}
            onDone={setDone}
          />
        </li>
      ))}
    </ul>
    </>
  );
}

function ReviewCard({
  item,
  accounts,
  mine,
  open,
  onToggle,
  onDone,
}: {
  item: QueueItem;
  accounts: FinanceAccount[];
  mine: boolean;
  open: boolean;
  onToggle: () => void;
  onDone: (message: string | null) => void;
}) {
  const router = useRouter();
  // The account the submitter chose is picked. Without one, accounts of the kind they named (bank or cash) come first.
  const ordered = item.receivedInto ? [...accounts.filter((a) => a.type === item.receivedInto), ...accounts.filter((a) => a.type !== item.receivedInto)] : accounts;
  const [accountId, setAccountId] = React.useState((accounts.find((a) => a.id === item.paidIntoAccount?.id) ?? ordered[0])?.id ?? '');
  const picked = accounts.find((a) => a.id === accountId);
  const [confirmChange, setConfirmChange] = React.useState(false);
  const [note, setNote] = React.useState('');
  const [mode, setMode] = React.useState<'verify' | 'return' | 'reject'>('verify');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const student = [item.invoice.student.firstName, item.invoice.student.lastName].filter(Boolean).join(' ');
  const proof = safeUrl(item.evidenceUrl);
  const exceeds = Number(item.amountReceived) > Number(item.invoice.outstanding);
  const alreadyPaid = Number(item.invoice.outstanding) <= 0;

  const verify = async () => {
    if (!accountId) return setError(`Add a ${item.currency} account first, so the money has somewhere to go`);
    if (item.billChanged && !confirmChange) return setError('Tick the box to confirm you re-checked the amount');
    setBusy(true);
    setError(null);
    const result = await verifyPaymentAction(item.id, { accountId, confirmBillChange: item.billChanged ? true : undefined });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    onDone(verifiedMessage(student, result.data.receipt.businessId, result.data.enrolment));
    router.refresh();
  };
  const review = async (action: 'return' | 'reject') => {
    if (!note.trim()) return setError('Write a short reason so the submitter knows what to do');
    setBusy(true);
    setError(null);
    const result = await reviewSubmissionAction(item.id, action, note.trim());
    setBusy(false);
    if (!result.ok) return setError(result.error);
    onDone(null);
    router.refresh();
  };

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-surface">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left hover:bg-slate-50">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-slate-900">{student} · {item.invoice.businessId}</p>
          <p className="truncate text-sm text-slate-500">{item.invoice.quotation && `${item.invoice.quotation.quotationNumber} · `}{plainWords(item.paymentMethod)} · paid {formatDate(item.paymentDate)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {item.billChanged && <AlertTriangle className="h-4 w-4 text-amber-600" aria-label="Bill was edited" />}
          <span className="text-sm font-semibold text-slate-900">{formatMoney(item.amountReceived, item.currency)}</span>
        </div>
      </button>

      {open && (
        <div className="space-y-5 border-t border-slate-100 px-4 py-4">
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            <Detail label="Bill total">{formatMoney(item.invoice.total, item.currency)}</Detail>
            <Detail label="Still owed before this payment">{formatMoney(item.invoice.outstanding, item.currency)}</Detail>
            <Detail label="Submitted by">{item.submittedByName} · {formatDate(item.submittedAt)}</Detail>
            <Detail label="Paid into (as submitted)">{item.paidIntoAccount?.name ?? (item.receivedInto ? RECEIVED_INTO_LABELS[item.receivedInto] : 'Not stated')}</Detail>
            <Detail label="Reference">{item.transactionReference || '—'}</Detail>
            <Detail label="Proof">
              {proof ? (
                <a href={proof} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline">
                  Open proof <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              ) : item.evidenceUrl ? (
                <span className="text-slate-600">{item.evidenceUrl}</span>
              ) : (
                '—'
              )}
            </Detail>
          </dl>
          <QuotationReasons quotation={item.invoice.quotation} />

          {item.samePayment.length > 0 && !alreadyPaid && (
            <div role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              This may be the same payment as {item.samePayment.join(', ')} on this bill. Check the bank or the proof. If it is the same money, reject this one.
            </div>
          )}
          {item.sameReference.length > 0 && (
            <div role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              The same reference was used for {item.sameReference.join(', ')}. That is fine if one transfer covers both. If not, reject this one.
            </div>
          )}
          {item.extraReceived && (
            <div role="status" className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
              The parent paid {formatMoney(item.extraReceived, item.currency)} more than the bill. Only {formatMoney(item.amountReceived, item.currency)} is recorded here. Refund the extra or use it for their next bill.
            </div>
          )}
          {item.billChanged && (
            <div role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              The bill was edited after this payment was submitted. Check the amount against the current bill.
            </div>
          )}
          {exceeds && (
            <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {alreadyPaid
                ? 'This bill is already paid in full. If this payment was sent twice, reject it. If the parent paid twice, refund it or use it for their next bill.'
                : 'This is more than what is still owed. Send it back so the submitter can correct the amount.'}
            </div>
          )}
          {mine && <p className="text-sm text-slate-500">You submitted this one, so someone else needs to verify it.</p>}

          {!mine && (
            <>
              <div className="flex gap-4 border-b border-slate-100 text-sm">
                {(['verify', 'return', 'reject'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setMode(m);
                      setError(null);
                    }}
                    className={`-mb-px border-b-2 px-1 pb-2 font-medium ${mode === m ? 'border-brand-500 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
                  >
                    {m === 'verify' ? 'Verify' : m === 'return' ? 'Send back' : 'Reject'}
                  </button>
                ))}
              </div>

              {mode === 'verify' ? (
                <div className="space-y-3">
                  <Field label="Money was received in" hint={accounts.length === 0 ? undefined : `Only ${item.currency} accounts are shown, to match the bill.`}>
                    {accounts.length === 0 ? (
                      <p className="text-sm text-slate-600">
                        There&apos;s no {item.currency} account yet. <Link href="/finance/accounts?new=1" className="font-medium text-brand-700 hover:underline">Add one</Link>.
                      </p>
                    ) : (
                      <select className={inputClass} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                        {ordered.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.type === 'CASH' ? 'cash' : 'bank'})</option>)}
                      </select>
                    )}
                  </Field>
                  {item.paidIntoAccount && picked && picked.id !== item.paidIntoAccount.id && (
                    <p role="status" className="text-sm text-amber-800">
                      The submitter said it was paid into {item.paidIntoAccount.name}. Check before verifying.
                    </p>
                  )}
                  {!item.paidIntoAccount && item.receivedInto && picked && picked.type !== item.receivedInto && (
                    <p role="status" className="text-sm text-amber-800">
                      The submitter said this was paid by {RECEIVED_INTO_LABELS[item.receivedInto].toLowerCase()}, but you picked a {picked.type === 'CASH' ? 'cash' : 'bank'} account. Check before verifying.
                    </p>
                  )}
                  {item.billChanged && (
                    <label className="flex items-start gap-2 text-sm text-slate-700">
                      <input type="checkbox" className="mt-0.5" checked={confirmChange} onChange={(e) => setConfirmChange(e.target.checked)} />
                      I checked the amount against the edited bill
                    </label>
                  )}
                  <FormError message={error} />
                  <Button isLoading={busy} blockedReason={accounts.length === 0 ? 'Add an account first.' : exceeds && 'This is more than the bill still owes.'} onClick={verify}>Verify payment</Button>
                </div>
              ) : (
                <div className="space-y-3">
                  <Field label={mode === 'return' ? 'What should they fix?' : 'Why is it rejected?'}>
                    <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
                  </Field>
                  {mode === 'reject' && item.invoice.quotation && Number(item.invoice.outstanding) === Number(item.invoice.total) && (
                    <p className="text-sm text-slate-600">Rejecting also cancels {item.invoice.businessId}, so the quotation can be sent again.</p>
                  )}
                  <FormError message={error} />
                  <Button variant={mode === 'reject' ? 'danger' : 'primary'} isLoading={busy} onClick={() => review(mode)}>
                    {mode === 'return' ? 'Send back' : 'Reject payment'}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-slate-900">{children}</dd>
    </div>
  );
}
