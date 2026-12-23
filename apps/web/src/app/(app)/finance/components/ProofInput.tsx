'use client';

import * as React from 'react';
import { Paperclip, X } from 'lucide-react';

import { inputClass } from './FormBits';

const UPLOADED = /^\/finance\/documents\/[0-9a-f-]{36}$/i;

/**
 * Proof is either a link or an uploaded file. An upload is stored privately by the API and the
 * field's value becomes its reference (/finance/documents/<id>), which is saved like a link.
 */
export function ProofInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [name, setName] = React.useState<string | null>(null);
  const uploaded = UPLOADED.test(value);

  async function upload(file: File) {
    if (file.size > 5 * 1024 * 1024) return setError('The file is larger than 5 MB');
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.append('file', file);
      const res = await fetch('/web-api/finance/documents', { method: 'POST', body });
      const data = (await res.json().catch(() => null)) as { reference?: string; fileName?: string; message?: string | string[] } | null;
      if (!res.ok || !data?.reference) {
        const message = Array.isArray(data?.message) ? data?.message[0] : data?.message;
        return setError(message ?? 'The file could not be uploaded. Try again.');
      }
      setName(data.fileName ?? file.name);
      onChange(data.reference);
    } catch {
      setError('The file could not be uploaded. Try again.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <div className="space-y-1.5">
      {uploaded ? (
        <div className="flex h-10 items-center justify-between gap-2 rounded-md border border-slate-300 bg-slate-50 px-3 text-sm">
          <a href={`/web-api${value}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 items-center gap-1.5 font-medium text-brand-700 hover:underline">
            <Paperclip className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{name ?? 'Attached file'}</span>
          </a>
          <button type="button" aria-label="Remove the attached file" onClick={() => { onChange(''); setName(null); }} className="text-slate-400 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div className="flex gap-2">
          <input className={inputClass} value={value} onChange={(e) => onChange(e.target.value)} placeholder="https:// link, or attach a file" />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Paperclip className="h-4 w-4" aria-hidden="true" />
            {busy ? 'Uploading…' : 'Attach file'}
          </button>
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="application/pdf,image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void upload(file);
        }}
      />
      {error && <p role="alert" className="text-xs text-accent-red">{error}</p>}
    </div>
  );
}
