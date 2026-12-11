'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { FinanceAccount } from '@/lib/finance/types';

import { recordEntryAction } from '../actions';
import { Field, FormError, inputClass, normaliseAmount, Segmented, todayISO } from './FormBits';
import { randomId } from '@/lib/random-id';

const CATEGORIES = [
  { value: 'BANK_FEE', label: 'Bank fee' },
  { value: 'INTEREST', label: 'Interest' },
  { value: 'CORRECTION', label: 'Correction' },
  { value: 'OTHER', label: 'Other' },
];

/** For bank or cash items no other part of Finance creates (fees, interest, corrections). */
export function RecordEntryButton({ account }: { account: FinanceAccount }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});

  const [direction, setDirection] = React.useState<'MONEY_IN' | 'MONEY_OUT'>('MONEY_OUT');
  const [amount, setAmount] = React.useState('');
  const [date, setDate] = React.useState(todayISO());
  const [category, setCategory] = React.useState('BANK_FEE');
  const [description, setDescription] = React.useState('');
  const [reference, setReference] = React.useState('');
  // One key per opened form: a double click or a retry after a timeout can never post twice.
  const key = React.useRef<string>('');
  React.useEffect(() => {
    if (open) key.current = randomId();
  }, [open]);

  const inactive = account.status !== 'ACTIVE';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    const normalised = normaliseAmount(amount);
    if (!normalised) errors.amount = 'Enter an amount like 150.00';
    if (!description.trim()) errors.description = 'Add a short description';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !normalised) return;

    setBusy(true);
    setError(null);
    const result = await recordEntryAction(account.id, {
      direction,
      amount: normalised,
      entryDate: date,
      description: description.trim(),
      category,
      bankReference: reference.trim() || undefined,
      idempotencyKey: key.current,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setOpen(false);
    setAmount('');
    setDescription('');
    setReference('');
    router.refresh();
  }

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} disabled={inactive} title={inactive ? 'Closed accounts cannot be used' : undefined}>
        Record item
      </Button>
      <Modal isOpen={open} onClose={() => setOpen(false)}>
        <form onSubmit={submit} className="space-y-5 p-1" noValidate>
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Record an item</h2>
            <p className="mt-1 text-sm text-slate-500">For things only the bank knows about, like fees or interest. Payments from parents go through Income.</p>
          </div>

          <Segmented
            label="Direction"
            value={direction}
            onChange={setDirection}
            options={[{ value: 'MONEY_OUT', label: 'Money out' }, { value: 'MONEY_IN', label: 'Money in' }]}
          />

          <div className="grid grid-cols-2 gap-4">
            <Field label={`Amount (${account.currency})`} error={fieldErrors.amount}>
              <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" autoFocus />
            </Field>
            <Field label="Date">
              <input type="date" className={inputClass} value={date} min={account.openingBalanceDate.slice(0, 10)} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
            </Field>
          </div>

          <Field label="What is it?">
            <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </select>
          </Field>

          <Field label="Description" error={fieldErrors.description}>
            <input className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Monthly account fee" />
          </Field>

          <Field label="Bank reference" hint="Optional. Helps match it to your statement.">
            <input className={inputClass} value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>

          <FormError message={error} />

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" isLoading={busy}>Save item</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
