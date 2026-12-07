'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';

import { preparePayrollAction } from '../actions';
import { Field, FormError, inputClass } from './FormBits';

export function PreparePayrollForm({ defaultPeriod }: { defaultPeriod: string }) {
  const router = useRouter();
  const [period, setPeriod] = React.useState(defaultPeriod);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  return (
    <section aria-label="Prepare payroll" className="space-y-3 rounded-lg border border-slate-200 bg-surface p-5">
      <div>
        <h2 className="text-base font-medium text-slate-900">Prepare a month</h2>
        <p className="mt-1 text-sm text-slate-500">Builds a line for every active employee from their salary terms, and takes back any open salary advance.</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-48">
          <Field label="Month">
            <input type="month" className={inputClass} value={period} onChange={(e) => setPeriod(e.target.value)} />
          </Field>
        </div>
        <Button
          isLoading={busy}
          onClick={async () => {
            if (!period) return setError('Pick a month');
            setBusy(true);
            setError(null);
            const result = await preparePayrollAction(period);
            setBusy(false);
            if (!result.ok) return setError(result.error);
            router.push(`/finance/money-out/payroll/${result.data.id}`);
          }}
        >
          Prepare payroll
        </Button>
      </div>
      <FormError message={error} />
    </section>
  );
}
