'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import type { StudentOption } from '@/lib/finance/money-in';
import type { Currency } from '@/lib/finance/types';

import { createUnbilledAction, searchUnbilledStudentsAction } from '../actions';
import { Field, FormError, inputClass, normaliseAmount } from './FormBits';

export function CreateUnbilledForm() {
  const router = useRouter();
  const [student, setStudent] = React.useState<StudentOption | null>(null);
  const [query, setQuery] = React.useState('');
  const [results, setResults] = React.useState<StudentOption[]>([]);
  const [searching, setSearching] = React.useState(false);
  const [amount, setAmount] = React.useState('');
  const [currency, setCurrency] = React.useState<Currency>('AED');
  const [department, setDepartment] = React.useState<'SALES' | 'ACADEMICS'>('ACADEMICS');
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});

  React.useEffect(() => {
    if (student || query.trim().length < 2) {
      setResults([]);
      return;
    }
    let current = true;
    setSearching(true);
    const t = setTimeout(async () => {
      const res = await searchUnbilledStudentsAction(query.trim());
      if (!current) return;
      setSearching(false);
      setResults(res.ok ? res.data : []);
    }, 250);
    return () => {
      current = false;
      clearTimeout(t);
    };
  }, [query, student]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    const normalised = normaliseAmount(amount);
    if (!student) errors.student = 'Choose a student';
    if (!normalised) errors.amount = 'Enter an amount like 450.00';
    if (!reason.trim()) errors.reason = 'Say why this is owed';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !student || !normalised) return;

    setBusy(true);
    setError(null);
    const result = await createUnbilledAction({ studentId: student.id, amount: normalised, currency, reason: reason.trim(), responsibleDepartment: department });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    router.push(`/finance/receivables/unbilled/${result.data.id}`);
  }

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      {student ? (
        <div className="flex items-center justify-between rounded-md border border-slate-200 bg-surface px-4 py-3">
          <div>
            <p className="text-sm font-medium text-slate-900">{student.name} ({student.businessId})</p>
            {student.parentName && <p className="text-xs text-slate-500">Parent: {student.parentName}</p>}
          </div>
          <button type="button" aria-label="Choose a different student" onClick={() => { setStudent(null); setQuery(''); }} className="text-slate-400 hover:text-slate-600">
            <X className="h-5 w-5" />
          </button>
        </div>
      ) : (
        <Field label="Student" error={fieldErrors.student} hint="Type at least two letters of the student or parent name.">
          <input className={inputClass} value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" autoFocus />
        </Field>
      )}
      {!student && (results.length > 0 || searching) && (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-md border border-slate-200 bg-surface">
          {searching && results.length === 0 && <li className="px-4 py-2.5 text-sm text-slate-500">Searching…</li>}
          {results.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => setStudent(s)} className="flex w-full flex-col items-start px-4 py-2.5 text-left hover:bg-slate-50">
                <span className="text-sm font-medium text-slate-900">{s.name} ({s.businessId})</span>
                {s.parentName && <span className="text-xs text-slate-500">Parent: {s.parentName}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Amount owed" error={fieldErrors.amount}>
          <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
        </Field>
        <Field label="Currency">
          <select className={inputClass} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
            <option value="AED">AED</option>
            <option value="INR">INR</option>
          </select>
        </Field>
        <Field label="Responsible department">
          <select className={inputClass} value={department} onChange={(e) => setDepartment(e.target.value as typeof department)}>
            <option value="ACADEMICS">Academics</option>
            <option value="SALES">Sales</option>
          </select>
        </Field>
      </div>

      <Field label="Why is it owed?" error={fieldErrors.reason} hint="For example extra classes taken, or a fee agreed but not billed.">
        <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>

      <FormError message={error} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => router.back()}>Cancel</Button>
        <Button type="submit" isLoading={busy}>Save</Button>
      </div>
    </form>
  );
}
