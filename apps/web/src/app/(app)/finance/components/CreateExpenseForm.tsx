'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';
import { EXPENSE_CATEGORY_LABELS, EXPENSE_DEPARTMENT_LABELS } from '@/lib/finance/format';
import type { ExpenseDepartment } from '@/lib/finance/expenses';
import type { Currency } from '@/lib/finance/types';

import { createExpenseAction } from '../actions';
import { ProofInput } from './ProofInput';
import { DuplicateWarning, Field, FormError, inputClass, normaliseAmount, todayISO, useDuplicateCheck } from './FormBits';

export function CreateExpenseForm({ departments, submitting }: { departments: ExpenseDepartment[]; submitting: boolean }) {
  const router = useRouter();
  const [date, setDate] = React.useState(todayISO());
  const [department, setDepartment] = React.useState<ExpenseDepartment>(departments[0]);
  const [category, setCategory] = React.useState('OFFICE');
  const [description, setDescription] = React.useState('');
  const [payee, setPayee] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [currency, setCurrency] = React.useState<Currency>('AED');
  const [proof, setProof] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});

  const duplicate = useDuplicateCheck([date, category, description, payee, amount, currency, proof]);

  // Tutors are paid in INR, so choosing tutor payments picks it. It can still be changed.
  function pickCategory(value: string) {
    setCategory(value);
    if (value === 'TUTOR_PAYMENTS') setCurrency('INR');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    const normalised = normaliseAmount(amount);
    if (!description.trim()) errors.description = 'Say what it was for';
    if (!normalised) errors.amount = 'Enter an amount like 850.00';
    if (!date) errors.date = 'Pick a date';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !normalised) return;

    setBusy(true);
    setError(null);
    const result = await createExpenseAction({
      expenseDate: date,
      department,
      category,
      description: description.trim(),
      payeeName: payee.trim() || undefined,
      amount: normalised,
      currency,
      evidenceUrl: proof.trim() || undefined,
      confirmDuplicate: duplicate.confirmed || undefined,
    });
    setBusy(false);
    if (!result.ok) return duplicate.caught(result) ? undefined : setError(result.error);
    router.push(`/finance/money-out/${result.data.id}`);
  }

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <Field label="What was it for?" error={fieldErrors.description}>
        <input className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="November office rent" autoFocus />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Who is to be paid?" hint="Optional. A person or business.">
          <input className={inputClass} value={payee} onChange={(e) => setPayee(e.target.value)} />
        </Field>
        <Field label="Date it was incurred" error={fieldErrors.date}>
          <input type="date" className={inputClass} value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Amount, including tax" error={fieldErrors.amount}>
          <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
        </Field>
        <Field label="Currency">
          <select className={inputClass} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
            <option value="AED">AED</option>
            <option value="INR">INR</option>
          </select>
        </Field>
        <Field label="Category">
          <select className={inputClass} value={category} onChange={(e) => pickCategory(e.target.value)}>
            {Object.entries(EXPENSE_CATEGORY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field label="Department">
          <select className={inputClass} value={department} onChange={(e) => setDepartment(e.target.value as ExpenseDepartment)}>
            {departments.map((d) => <option key={d} value={d}>{EXPENSE_DEPARTMENT_LABELS[d]}</option>)}
          </select>
        </Field>
      </div>

      <Field label="Invoice or receipt" hint="Optional now, but Finance will want proof before verifying.">
        <ProofInput value={proof} onChange={setProof} />
      </Field>

      <DuplicateWarning check={duplicate} confirm="This is a different expense" />
      <FormError message={error} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => router.back()}>Cancel</Button>
        <Button type="submit" isLoading={busy} blockedReason={duplicate.blocked && 'Tick the box above first.'}>{submitting ? 'Send to Finance' : 'Record expense'}</Button>
      </div>
    </form>
  );
}
