'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { FileText, Plus, Trash2, X } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { formatMoney } from '@/lib/finance/format';
import type { BillType, Department, StudentOption } from '@/lib/finance/money-in';
import type { OpenUnbilled } from '@/lib/finance/receivables';
import type { Currency } from '@/lib/finance/types';

import type { QuotationPrice } from '@/app/(app)/mentoring/payment-view';
import { fmtDate } from '@/lib/time';

import { createBillAction, openUnbilledAction, quotationPriceAction, searchStudentsAction } from '../actions';
import { DuplicateWarning, Field, FormError, fromCents, inputClass, toCents, useDuplicateCheck } from './FormBits';

interface Row {
  type: 'REGISTRATION_FEE' | 'TUITION' | 'OTHER';
  description: string;
  quantity: string;
  unitAmount: string;
}

const TYPE_LABELS: Record<Row['type'], string> = { REGISTRATION_FEE: 'Registration fee', TUITION: 'Tuition', OTHER: 'Other' };

const emptyRow = (type: Row['type'] = 'TUITION'): Row => ({ type, description: '', quantity: '1', unitAmount: '' });

/** Sales collects the registration fee once; Mentoring team (Academics) bills never carry it (owner decision 2026-12-14). */
const lineTypesFor = (department: Department): Row['type'][] =>
  department === 'ACADEMICS' ? ['TUITION', 'OTHER'] : ['REGISTRATION_FEE', 'TUITION', 'OTHER'];

/** One tuition line per subject at the quotation's monthly price (the offer when there is one). */
export function rowsFromQuotation(q: QuotationPrice): Row[] {
  return q.lines.map((l) => ({
    type: 'TUITION',
    description: `${l.subjectName}: ${l.monthlyHours} h a month${l.offerRate !== null ? ' (offer)' : ''}`,
    quantity: '1',
    unitAmount: (l.offerMonthly ?? l.normalMonthly).toFixed(2),
  }));
}

/** What the form starts with when opened from somewhere else, e.g. a student's extra hours. */
export interface BillFormStart {
  student?: StudentOption | null;
  billType?: BillType;
  hours?: string;
}

export function CreateBillForm({ departments, start }: { departments: Department[]; start?: BillFormStart }) {
  const router = useRouter();
  const extraStart = start?.billType === 'ADDITIONAL_HOURS';
  const [student, setStudent] = React.useState<StudentOption | null>(start?.student ?? null);
  const [query, setQuery] = React.useState('');
  const [results, setResults] = React.useState<StudentOption[]>([]);
  const [searching, setSearching] = React.useState(false);

  // Extra hours come from classes, so Academics bills them when this person can.
  const [department, setDepartment] = React.useState<Department>(extraStart && departments.includes('ACADEMICS') ? 'ACADEMICS' : departments[0]);
  const [billType, setBillType] = React.useState<BillType>(start?.billType ?? (departments[0] === 'ACADEMICS' ? 'RECURRING_TUITION' : 'NEW_SALE'));
  const [product, setProduct] = React.useState(extraStart ? 'Extra hours' : '');
  const [month, setMonth] = React.useState('');
  const [hours, setHours] = React.useState(start?.hours ?? '');
  const [currency, setCurrency] = React.useState<Currency>('AED');
  const [dueDate, setDueDate] = React.useState('');
  const [discount, setDiscount] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [rows, setRows] = React.useState<Row[]>(
    extraStart
      ? [{ type: 'TUITION', description: start?.hours ? `Extra hours taught (${start.hours}h)` : 'Extra hours taught', quantity: '1', unitAmount: '' }]
      : [emptyRow(departments[0] === 'ACADEMICS' ? 'TUITION' : 'REGISTRATION_FEE'), emptyRow()],
  );

  const duplicate = useDuplicateCheck([student?.id, billType, month, hours, currency, discount, rows]);

  // Amounts already recorded as owed: the bill must say whether it charges them, or they would be counted twice.
  const [unbilled, setUnbilled] = React.useState<OpenUnbilled[]>([]);
  const [covers, setCovers] = React.useState<Record<string, boolean>>({});
  const [unbilledFailed, setUnbilledFailed] = React.useState(false);
  React.useEffect(() => {
    setUnbilled([]);
    setCovers({});
    setUnbilledFailed(false);
    if (!student) return;
    let current = true;
    openUnbilledAction(student.id).then((res) => {
      if (!current) return;
      if (res.ok) setUnbilled(res.data);
      else setUnbilledFailed(true);
    });
    return () => {
      current = false;
    };
  }, [student]);
  const askable = unbilled.filter((u) => u.currency === currency);
  const otherCurrency = unbilled.filter((u) => u.currency !== currency);

  const [quote, setQuote] = React.useState<QuotationPrice | null>(null);
  const [quoteLoading, setQuoteLoading] = React.useState(false);

  // A Registration fee line cannot stay on an Academics bill: blank ones become Tuition.
  React.useEffect(() => {
    if (department !== 'ACADEMICS') return;
    setRows((rs) => rs.map((r) => (r.type === 'REGISTRATION_FEE' && !r.unitAmount.trim() && !r.description.trim() ? { ...r, type: 'TUITION' } : r)));
  }, [department]);

  // The Mentoring team bills from the quotation Sales sent to Finance.
  React.useEffect(() => {
    if (!student || department !== 'ACADEMICS') {
      setQuote(null);
      return;
    }
    let current = true;
    setQuoteLoading(true);
    quotationPriceAction(student.id).then((res) => {
      if (!current) return;
      setQuoteLoading(false);
      setQuote(res.ok ? res.data : null);
    });
    return () => {
      current = false;
    };
  }, [student, department]);

  const useQuotation = (q: QuotationPrice) => {
    setRows(rowsFromQuotation(q));
    setCurrency(q.currency === 'INR' ? 'INR' : 'AED');
    setHours(String(q.lines.reduce((sum, l) => sum + l.monthlyHours, 0)));
    if (billType === 'NEW_SALE') setBillType('RECURRING_TUITION');
    if (!product.trim()) setProduct('Monthly tuition');
  };

  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});

  // Student search: waits for a pause in typing, and ignores answers that arrive late.
  React.useEffect(() => {
    if (student || query.trim().length < 2) {
      setResults([]);
      return;
    }
    let current = true;
    setSearching(true);
    const t = setTimeout(async () => {
      const res = await searchStudentsAction(query.trim());
      if (!current) return;
      setSearching(false);
      setResults(res.ok ? res.data : []);
    }, 250);
    return () => {
      current = false;
      clearTimeout(t);
    };
  }, [query, student]);

  const lineCents = rows.map((r) => {
    const unit = toCents(r.unitAmount);
    const qty = Number(r.quantity);
    return unit !== null && Number.isInteger(qty) && qty > 0 ? unit * qty : null;
  });
  const subtotal = lineCents.reduce<number>((s, c) => s + (c ?? 0), 0);
  const discountCents = discount.trim() ? toCents(discount) : 0;
  const total = subtotal - (discountCents ?? 0);

  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (!student) errors.student = 'Choose a student';
    if (!product.trim()) errors.product = 'Say what the bill is for';
    if (!dueDate) errors.dueDate = 'Pick a due date';
    if (billType === 'RECURRING_TUITION') {
      if (!month) errors.month = 'Pick the billing month';
      if (!/^\d{1,6}(\.\d{1,2})?$/.test(hours.trim())) errors.hours = 'Enter the hours purchased';
    } else if (billType === 'ADDITIONAL_HOURS') {
      if (!/^\d{1,6}(\.\d{1,2})?$/.test(hours.trim()) || Number(hours) <= 0) errors.hours = 'Enter the extra hours this bill covers';
    } else if (hours.trim() && !/^\d{1,6}(\.\d{1,2})?$/.test(hours.trim())) {
      errors.hours = 'Enter hours as a number, like 24';
    }
    const usable = rows.map((r, i) => ({ r, cents: lineCents[i] })).filter(({ r }) => r.unitAmount.trim() || r.description.trim());
    if (usable.length === 0 || usable.some(({ r, cents }) => cents === null || cents <= 0 || !r.description.trim())) {
      errors.lines = 'Each line needs a description and an amount';
    }
    if (department === 'ACADEMICS' && rows.some((r) => r.type === 'REGISTRATION_FEE')) {
      errors.lines = 'Bills from the Mentoring team cannot include a registration fee. Sales collects it once with the first payment.';
    }
    if (discount.trim() && discountCents === null) errors.discount = 'Enter the discount like 100.00';
    if (askable.some((u) => covers[u.id] === undefined)) errors.unbilled = 'Answer Yes or No for each amount';
    if (total <= 0) errors.lines = errors.lines ?? 'The total must be more than zero';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !student) return;

    setBusy(true);
    setError(null);
    const result = await createBillAction({
      studentId: student.id,
      department,
      billType,
      billingMonth: billType === 'RECURRING_TUITION' ? month : undefined,
      productName: product.trim(),
      hoursPurchased: hours.trim() || undefined,
      currency,
      dueDate,
      discountAmount: discount.trim() ? fromCents(discountCents ?? 0) : undefined,
      notes: notes.trim() || undefined,
      lineItems: usable.map(({ r }) => ({ type: r.type, description: r.description.trim(), quantity: Number(r.quantity), unitAmount: fromCents(toCents(r.unitAmount) ?? 0) })),
      coversUnbilledIds: askable.filter((u) => covers[u.id]).map((u) => u.id),
      confirmDuplicate: duplicate.confirmed || undefined,
    });
    setBusy(false);
    if (!result.ok) return duplicate.caught(result) ? undefined : setError(result.error);
    router.push(`/finance/money-in/bills/${result.data.id}`);
  }

  return (
    <form onSubmit={submit} className="space-y-8" noValidate>
      <section className="space-y-3">
        <h2 className="text-base font-medium text-slate-900">Student</h2>
        {student ? (
          <div className="flex items-center justify-between rounded-md border border-slate-200 bg-surface px-4 py-3">
            <div>
              <p className="text-sm font-medium text-slate-900">{student.name} ({student.businessId})</p>
              <p className="text-xs text-slate-500">{[student.grade, student.parentName && `Parent: ${student.parentName}`].filter(Boolean).join(' · ')}</p>
            </div>
            <button type="button" aria-label="Choose a different student" onClick={() => { setStudent(null); setQuery(''); }} className="text-slate-400 hover:text-slate-600">
              <X className="h-5 w-5" />
            </button>
          </div>
        ) : (
          <Field label="Find a student" error={fieldErrors.student} hint="Type at least two letters of the student or parent name, or the student number.">
            <input className={inputClass} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ayaan" autoComplete="off" />
          </Field>
        )}
        {!student && (results.length > 0 || searching) && (
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-md border border-slate-200 bg-surface">
            {searching && results.length === 0 && <li className="px-4 py-2.5 text-sm text-slate-500">Searching…</li>}
            {results.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => setStudent(s)} className="flex w-full flex-col items-start px-4 py-2.5 text-left hover:bg-slate-50">
                  <span className="text-sm font-medium text-slate-900">{s.name} ({s.businessId})</span>
                  <span className="text-xs text-slate-500">{[s.grade, s.parentName && `Parent: ${s.parentName}`].filter(Boolean).join(' · ')}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {!student && !searching && query.trim().length >= 2 && results.length === 0 && (
          <p className="text-sm text-slate-500">No students found. You can only bill students of your own leads unless you lead the department.</p>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="text-base font-medium text-slate-900">What is it for</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {departments.length > 1 && (
            <Field label="Department">
              <select className={inputClass} value={department} onChange={(e) => setDepartment(e.target.value as Department)}>
                {departments.map((d) => <option key={d} value={d}>{d === 'SALES' ? 'Sales' : 'Academics'}</option>)}
              </select>
            </Field>
          )}
          <Field label="Type of bill">
            <select className={inputClass} value={billType} onChange={(e) => setBillType(e.target.value as typeof billType)}>
              <option value="NEW_SALE">New sale</option>
              <option value="RECURRING_TUITION">Monthly tuition</option>
              <option value="ADDITIONAL_HOURS">Extra hours (already taught)</option>
            </select>
          </Field>
          <Field label="Product or course" error={fieldErrors.product}>
            <input className={inputClass} value={product} onChange={(e) => setProduct(e.target.value)} placeholder="School tuition" />
          </Field>
          <Field label="Currency">
            <select className={inputClass} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
              <option value="AED">AED</option>
              <option value="INR">INR</option>
            </select>
          </Field>
          {billType === 'RECURRING_TUITION' && (
            <Field label="Billing month" error={fieldErrors.month}>
              <input type="month" className={inputClass} value={month} onChange={(e) => setMonth(e.target.value)} />
            </Field>
          )}
          <Field
            label={billType === 'ADDITIONAL_HOURS' ? 'Extra hours covered' : 'Hours purchased'}
            error={fieldErrors.hours}
            hint={billType === 'RECURRING_TUITION' ? undefined : billType === 'ADDITIONAL_HOURS' ? 'Hours taught beyond what was bought.' : 'Optional. For a package of hours.'}
          >
            <input className={inputClass} inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} placeholder={billType === 'RECURRING_TUITION' ? '8' : '24'} />
          </Field>
          <Field label="Due date" error={fieldErrors.dueDate}>
            <input type="date" className={inputClass} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
        </div>
      </section>

      {department === 'ACADEMICS' && student && (
        <QuotationPriceBox quote={quote} loading={quoteLoading} onUse={useQuotation} />
      )}

      <section className="space-y-3">
        <h2 className="text-base font-medium text-slate-900">Amounts</h2>
        <ul className="space-y-3">
          {rows.map((r, i) => (
            <li key={i} className="grid grid-cols-12 items-start gap-2">
              <select aria-label="Line type" className={`${inputClass} col-span-12 sm:col-span-3`} value={r.type} onChange={(e) => setRow(i, { type: e.target.value as Row['type'] })}>
                {lineTypesFor(department).concat(r.type === 'REGISTRATION_FEE' && department === 'ACADEMICS' ? ['REGISTRATION_FEE'] : []).map((v) => <option key={v} value={v}>{TYPE_LABELS[v]}</option>)}
              </select>
              <input aria-label="Description" className={`${inputClass} col-span-12 sm:col-span-4`} placeholder="Description" value={r.description} onChange={(e) => setRow(i, { description: e.target.value })} />
              <input aria-label="Quantity" className={`${inputClass} col-span-3 sm:col-span-1`} inputMode="numeric" value={r.quantity} onChange={(e) => setRow(i, { quantity: e.target.value })} />
              <input aria-label="Amount each" className={`${inputClass} col-span-7 sm:col-span-3`} inputMode="decimal" placeholder="0.00" value={r.unitAmount} onChange={(e) => setRow(i, { unitAmount: e.target.value })} />
              <button
                type="button"
                aria-label="Remove line"
                disabled={rows.length === 1}
                onClick={() => setRows((rs) => rs.filter((_, idx) => idx !== i))}
                className="col-span-2 flex h-10 items-center justify-center text-slate-400 hover:text-red-600 disabled:opacity-30 sm:col-span-1"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
        {fieldErrors.lines && <p className="text-xs text-accent-red">{fieldErrors.lines}</p>}
        {department === 'ACADEMICS' && <p className="text-xs text-slate-500">No registration fee on Mentoring team bills: Sales collects it once with the first payment.</p>}
        <Button type="button" variant="ghost" size="sm" onClick={() => setRows((rs) => [...rs, emptyRow('OTHER')])}>
          <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
          Add a line
        </Button>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Discount" hint="Optional" error={fieldErrors.discount}>
            <input className={inputClass} inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0.00" />
          </Field>
          <div className="rounded-md bg-slate-50 px-4 py-3 text-sm">
            <p className="text-slate-500">Bill total</p>
            <p className="text-xl font-semibold text-slate-900">{formatMoney(fromCents(Math.max(total, 0)), currency)}</p>
          </div>
        </div>
      </section>

      {(unbilled.length > 0 || unbilledFailed) && (
        <section className="space-y-3 rounded-md border border-amber-200 bg-amber-50 px-4 py-3">
          <div>
            <h2 className="text-base font-medium text-slate-900">Does this bill include these amounts?</h2>
            <p className="text-sm text-slate-600">They are recorded as owed but not billed yet. Yes takes them off Receivables, so the money is not counted twice.</p>
          </div>
          {unbilledFailed && <p className="text-sm text-slate-700">Could not check for amounts not billed yet. Look in Receivables before you create this bill.</p>}
          {askable.map((u) => (
            <fieldset key={u.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-amber-200 pt-3 text-sm">
              <legend className="sr-only">{u.businessId}</legend>
              <div className="min-w-0">
                <p className="font-medium tabular-nums text-slate-900">{formatMoney(u.amount, u.currency)}</p>
                <p className="text-xs text-slate-600">{u.businessId} · {u.reason}</p>
              </div>
              <div className="flex gap-4">
                {[true, false].map((v) => (
                  <label key={String(v)} className="flex min-h-[40px] items-center gap-2 text-slate-900">
                    <input type="radio" name={`covers-${u.id}`} checked={covers[u.id] === v} onChange={() => setCovers((c) => ({ ...c, [u.id]: v }))} />
                    {v ? 'Yes' : 'No'}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          {otherCurrency.map((u) => (
            <p key={u.id} className="border-t border-amber-200 pt-3 text-sm text-slate-700">{formatMoney(u.amount, u.currency)} ({u.businessId}) is in {u.currency}. To include it, make this bill in {u.currency}.</p>
          ))}
          {fieldErrors.unbilled && <p className="text-xs text-accent-red">{fieldErrors.unbilled}</p>}
        </section>
      )}

      <section className="space-y-3">
        <Field label="Notes" hint="Optional. What was agreed, who approved a discount, anything Finance should know.">
          <textarea className={`${inputClass} h-auto min-h-[88px] py-2`} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </section>

      <DuplicateWarning check={duplicate} confirm="This bill is for something else" />
      <FormError message={error} />

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => router.back()}>Cancel</Button>
        <Button type="submit" isLoading={busy} blockedReason={duplicate.blocked && 'Tick the box above first.'}>Create bill</Button>
      </div>
    </form>
  );
}

/** The monthly price per the quotation Sales sent to Finance, with offers, for the Mentoring team to bill from. */
function QuotationPriceBox({ quote, loading, onUse }: { quote: QuotationPrice | null; loading: boolean; onUse: (q: QuotationPrice) => void }) {
  if (loading) return <div className="h-24 animate-pulse rounded-md bg-slate-100" aria-label="Loading the quotation price" />;
  if (!quote) {
    return (
      <p className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-600">
        No quotation for this student yet. Ask Sales to generate one and send it to Finance.
      </p>
    );
  }
  const m = (n: number) => formatMoney(n.toFixed(2), quote.currency === 'INR' ? 'INR' : 'AED');
  const hasOffer = quote.offerMonthly !== null;
  return (
    <section aria-labelledby="quote-price-heading" className="overflow-hidden rounded-md border border-emerald-200 bg-emerald-50/40">
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
        <div>
          <h2 id="quote-price-heading" className="flex items-center gap-1.5 text-base font-medium text-slate-900">
            <FileText className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            Monthly fee per the quotation
          </h2>
          <p className="text-xs text-slate-600">
            {quote.quotationNumber}
            {quote.sentToFinanceAt ? `, sent to Finance ${fmtDate(quote.sentToFinanceAt)}` : ', not sent to Finance yet'}. No registration fee.
          </p>
        </div>
        <Button type="button" size="sm" onClick={() => onUse(quote)}>Use these prices</Button>
      </div>
      <ul className="divide-y divide-emerald-100 border-t border-emerald-100 bg-surface text-sm">
        {quote.lines.map((l, i) => (
          <li key={`${l.subjectName}-${i}`} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2">
            <span className="font-medium text-slate-900">{l.subjectName} <span className="font-normal text-slate-500">· {l.monthlyHours} h a month</span></span>
            <span className="tabular-nums text-slate-700">
              {l.offerRate !== null ? (
                <><span className="font-medium text-emerald-700">{m(l.offerRate)}</span> <s className="text-xs text-slate-500">{m(l.normalRate)}</s></>
              ) : m(l.normalRate)}
              <span className="text-xs text-slate-500"> an hour</span>
              <span className="ml-3 font-semibold text-slate-900">{m(l.offerMonthly ?? l.normalMonthly)}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="flex items-baseline justify-between border-t border-emerald-100 px-4 py-2.5 text-sm">
        <span className="font-medium text-slate-700">Monthly fee{hasOffer ? ' with offer' : ''}</span>
        <span className="text-base font-semibold tabular-nums text-slate-900">
          {m(quote.offerMonthly ?? quote.normalMonthly)}
          {hasOffer && <s className="ml-2 text-xs font-normal text-slate-500">{m(quote.normalMonthly)}</s>}
        </span>
      </div>
    </section>
  );
}
