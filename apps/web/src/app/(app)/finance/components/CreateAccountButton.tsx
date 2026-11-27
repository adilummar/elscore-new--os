'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

import { createAccountAction } from '../actions';
import { Field, FormError, inputClass, normaliseAmount, Segmented, todayISO } from './FormBits';

export function CreateAccountButton({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(defaultOpen);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});

  const [type, setType] = React.useState<'BANK' | 'CASH'>('BANK');
  const [currency, setCurrency] = React.useState<'AED' | 'INR'>('AED');
  const [name, setName] = React.useState('');
  const [institution, setInstitution] = React.useState('');
  const [opening, setOpening] = React.useState('0');
  const [asOf, setAsOf] = React.useState(todayISO());

  const close = () => {
    setOpen(false);
    setError(null);
    setFieldErrors({});
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (!name.trim()) errors.name = 'Give the account a name';
    const amount = normaliseAmount(opening, { allowZero: true });
    if (!amount) errors.opening = 'Enter an amount like 1250.50';
    if (!asOf) errors.asOf = 'Pick a date';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !amount) return;

    setBusy(true);
    setError(null);
    const result = await createAccountAction({
      name: name.trim(),
      type,
      currency,
      institution: type === 'BANK' && institution.trim() ? institution.trim() : undefined,
      openingBalance: amount,
      openingBalanceDate: asOf,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    close();
    setName('');
    setInstitution('');
    setOpening('0');
    router.refresh();
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
        New account
      </Button>
      <Modal isOpen={open} onClose={close}>
        <form onSubmit={submit} className="space-y-5 p-1" noValidate>
          <div>
            <h2 className="text-lg font-semibold text-slate-900">New account</h2>
            <p className="mt-1 text-sm text-slate-500">Each account holds one currency.</p>
          </div>

          <div className="flex flex-wrap gap-4">
            <Segmented label="Account type" value={type} onChange={setType} options={[{ value: 'BANK', label: 'Bank' }, { value: 'CASH', label: 'Cash' }]} />
            <Segmented label="Currency" value={currency} onChange={setCurrency} options={[{ value: 'AED', label: 'AED' }, { value: 'INR', label: 'INR' }]} />
          </div>

          <Field label="Name" error={fieldErrors.name}>
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder={type === 'BANK' ? 'Emirates NBD current' : 'Office cash box'} autoFocus />
          </Field>

          {type === 'BANK' && (
            <Field label="Bank">
              <input className={inputClass} value={institution} onChange={(e) => setInstitution(e.target.value)} placeholder="Emirates NBD" />
            </Field>
          )}

          <div className="grid grid-cols-2 gap-4">
            <Field label="Balance today" hint="What the account holds now" error={fieldErrors.opening}>
              <input className={inputClass} inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} />
            </Field>
            <Field label="As of" error={fieldErrors.asOf}>
              <input type="date" className={inputClass} value={asOf} max={todayISO()} onChange={(e) => setAsOf(e.target.value)} />
            </Field>
          </div>

          <FormError message={error} />

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={close}>Cancel</Button>
            <Button type="submit" isLoading={busy}>Create account</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
