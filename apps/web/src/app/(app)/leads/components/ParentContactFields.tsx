"use client";

import * as React from 'react';
import { Plus, X } from 'lucide-react';

import { Input } from '@/components/ui/Input';
import { PhoneInput } from '@/components/ui/PhoneInput';
import { cleanPhone } from '@/lib/leads/parent-contact';

/**
 * The parent's other numbers. Only the main and WhatsApp numbers show at first (owner request 2026-12-28);
 * a number is added when needed, up to the two a lead can keep.
 */
export function ExtraPhones({ phone1, phone2, onChange }: { phone1: string; phone2: string; onChange: (phone1: string, phone2: string) => void }) {
  const saved = cleanPhone(phone2) ? 2 : cleanPhone(phone1) ? 1 : 0;
  const [added, setAdded] = React.useState(0);
  const count = Math.max(saved, added);

  const remove = (index: number) => {
    setAdded(count - 1);
    if (index === 0) onChange(phone2, '');
    else onChange(phone1, '');
  };

  return (
    <div className="space-y-3">
      {count > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[phone1, phone2].slice(0, count).map((phone, i) => (
            <div key={i} className="relative">
              <PhoneInput label={`Other Number ${i + 1}`} value={phone} onChange={v => (i === 0 ? onChange(v, phone2) : onChange(phone1, v))} />
              <button
                type="button"
                onClick={() => remove(i)}
                className="absolute top-0 right-0 p-0.5 rounded text-slate-400 hover:text-red-600"
                aria-label={`Remove other number ${i + 1}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
      {count < 2 && (
        <button type="button" onClick={() => setAdded(count + 1)} className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">
          <Plus className="w-4 h-4" /> Add another number
        </button>
      )}
    </div>
  );
}

export function ParentEmailField({ value, onChange, error }: { value: string; onChange: (value: string) => void; error?: string }) {
  const id = React.useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium">Email</label>
      <Input id={id} type="email" autoComplete="off" value={value} onChange={e => onChange(e.target.value)} placeholder="name@gmail.com" />
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  );
}
