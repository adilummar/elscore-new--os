"use client";

import * as React from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { COUNTRIES } from '@/components/ui/PhoneInput';
import { Select } from '@/components/ui/Select';
import { batches, prepareRows, SOURCES, TEMPLATE, type PreparedRow } from '@/lib/leads/import/lead-rows';
import { FILE_PROBLEM, readTable } from '@/lib/leads/import/read-table';
import { checkImportPhonesAction, importLeadsAction, type ExistingLead } from '../actions';
import { AssignTo, type AssignChoice, type SalesPerson } from './AssignTo';
import { plainError } from '@/lib/errors/plain-error';

const MAX_BYTES = 5 * 1024 * 1024;
const digits = (s: string) => s.replace(/\D/g, '');

function downloadTemplate() {
  const url = URL.createObjectURL(new Blob(['\ufeff' + TEMPLATE], { type: 'text/csv' }));
  Object.assign(document.createElement('a'), { href: url, download: 'lead-import.csv' }).click();
  URL.revokeObjectURL(url);
}

/** Mounted only while open, so it always starts empty. */
export function ImportLeadsDialog({ people, onClose, onImported }: { people: SalesPerson[]; onClose: () => void; onImported: () => void }) {
  const [table, setTable] = React.useState<string[][] | null>(null);
  const [dialCode, setDialCode] = React.useState('+971');
  const [source, setSource] = React.useState('META_FACEBOOK');
  const [choice, setChoice] = React.useState<AssignChoice | null>(null);
  const [existing, setExisting] = React.useState<Map<string, ExistingLead> | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [progress, setProgress] = React.useState<number | null>(null);
  const [result, setResult] = React.useState<{ added: number; skipped: number; failed: { line: number; message: string }[] } | null>(null);

  const { rows, problem } = React.useMemo((): { rows: PreparedRow[]; problem: string | null } => {
    if (!table) return { rows: [], problem: null };
    try {
      return { rows: prepareRows(table, { dialCode, source }), problem: null };
    } catch (e) {
      return { rows: [], problem: (e as Error).message };
    }
  }, [table, dialCode, source]);

  // The numbers change with the country, so they are looked up again then.
  const phones = React.useMemo(() => rows.filter((r) => !r.problem).map((r) => r.row.primaryPhone).join('\n'), [rows]);
  React.useEffect(() => {
    let active = true;
    setExisting(null);
    if (!phones) { setExisting(new Map()); return; }
    checkImportPhonesAction(phones.split('\n')).catch((e) => ({ ok: false as const, message: plainError(e, 'Could not check for leads you already have.') })).then((res) => {
      if (!active) return;
      if (res.ok) setExisting(new Map(res.data.map((l) => [l.phone, l])));
      else setError(res.message);
    });
    return () => { active = false; };
  }, [phones]);

  async function choose(file: File | undefined) {
    setError(null);
    setTable(null);
    if (!file) return;
    if (file.size > MAX_BYTES) return setError('The file is larger than 5 MB.');
    try {
      setTable(await readTable(new Uint8Array(await file.arrayBuffer())));
    } catch (e) {
      setError(e instanceof Error && e.message.startsWith('This ') ? e.message : FILE_PROBLEM);
    }
  }

  const known = (r: PreparedRow) => (r.problem ? undefined : existing?.get(digits(r.row.primaryPhone)));
  const wrong = rows.filter((r) => r.problem);
  const duplicates = rows.filter((r) => known(r));
  const ready = rows.filter((r) => !r.problem && !known(r));
  const importing = progress !== null;

  async function run() {
    if (!choice) return;
    setError(null);
    setProgress(0);
    const total = { added: 0, skipped: duplicates.length, failed: wrong.map((r) => ({ line: r.line, message: r.problem! })) };
    let sent = 0;
    for (const batch of batches(ready)) {
      const res = await importLeadsAction({ rows: batch.map((r) => r.row), ...choice }).catch((e) => ({ ok: false as const, message: plainError(e, 'Could not add the leads.') }));
      if (!res.ok) {
        // The lines not sent yet are not in the system. The ones before are, and are skipped if the file is sent again.
        setError(`${total.added} added, then it stopped: ${res.message} You can import the same file again; leads already added are skipped.`);
        setProgress(null);
        setExisting(null);
        setTable(null);
        if (total.added) onImported();
        return;
      }
      res.data.results.forEach((r, i) => {
        if (r.status === 'ADDED') total.added++;
        else if (r.status === 'DUPLICATE') total.skipped++;
        else total.failed.push({ line: batch[i]!.line, message: r.message });
      });
      sent += batch.length;
      setProgress(sent);
    }
    setProgress(null);
    setResult({ ...total, failed: total.failed.sort((a, b) => a.line - b.line) });
    if (total.added) onImported();
  }

  return (
    <Modal isOpen size="xl" onClose={() => !importing && onClose()}>
      <h2 className="mb-4 text-lg font-bold">Import leads</h2>
      {error && <div role="alert" className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      {result ? (
        <div className="space-y-4">
          <p role="status" className="text-sm">
            <strong>{result.added} added.</strong>
            {result.skipped > 0 && ` ${result.skipped} skipped, already a lead.`}
            {result.failed.length > 0 && ` ${result.failed.length} not added:`}
          </p>
          {result.failed.length > 0 && (
            <ul className="max-h-64 overflow-y-auto rounded-md border border-slate-200 p-3 text-sm text-red-700">
              {result.failed.map((f) => <li key={f.line}>Line {f.line}: {f.message}</li>)}
            </ul>
          )}
          <div className="flex justify-end"><Button onClick={onClose}>Done</Button></div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="file"
              aria-label="Lead file"
              accept=".xlsx,.csv,.tsv,.txt"
              disabled={importing}
              onClick={(e) => { e.currentTarget.value = ''; }} // the same file can be chosen again after a correction
              onChange={(e) => void choose(e.target.files?.[0])}
              className="text-sm file:mr-3 file:rounded-md file:border file:border-slate-300 file:bg-white file:px-3 file:py-2 file:text-sm file:font-medium hover:file:bg-slate-50"
            />
            <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={downloadTemplate}>Download sample</Button>
          </div>
          {!table && <p className="text-sm text-slate-500">Excel (.xlsx) or CSV, up to 1000 leads. Only Phone is required.</p>}
          {problem && <div role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-700">{problem}</div>}

          {rows.length > 0 && (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <AssignTo value={choice} onChange={setChoice} people={people} allowNobody />
                <label className="block space-y-1.5 text-sm font-medium">
                  <span>Source, if empty</span>
                  <Select value={source} disabled={importing} onChange={(e) => setSource(e.target.value)}>
                    {Object.entries(SOURCES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </Select>
                </label>
                <label className="block space-y-1.5 text-sm font-medium">
                  <span>Country, if no code</span>
                  <Select value={dialCode} disabled={importing} onChange={(e) => setDialCode(e.target.value)}>
                    {COUNTRIES.map((c) => <option key={c.code} value={c.dialCode}>{c.name} ({c.dialCode})</option>)}
                  </Select>
                </label>
              </div>

              <p role="status" className="text-sm">
                {existing === null ? (error ? 'The check for leads you already have did not finish. Choose the file again.' : 'Checking for leads you already have…') : (
                  <><strong>{ready.length} ready.</strong> {duplicates.length} already a lead. {wrong.length} with a problem.</>
                )}
              </p>

              <div className="max-h-72 overflow-auto rounded-md border border-slate-200">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-xs text-slate-600">
                    <tr>{['Line', 'Parent', 'Phone', 'Source', 'Student', ''].map((h, i) => <th key={i} scope="col" className="px-3 py-2 font-medium">{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {[...wrong, ...duplicates, ...ready].slice(0, 200).map((r) => {
                      const lead = known(r);
                      return (
                        <tr key={r.line}>
                          <td className="px-3 py-2 text-slate-500">{r.line}</td>
                          <td className="px-3 py-2">{r.row.firstName || '-'}</td>
                          <td className="whitespace-nowrap px-3 py-2">{r.row.primaryPhone || '-'}</td>
                          <td className="px-3 py-2">{SOURCES[r.row.source] ?? r.row.source}</td>
                          <td className="px-3 py-2">{r.row.studentName || '-'}</td>
                          <td className="px-3 py-2">
                            {r.problem && <span className="text-red-700">{r.problem}</span>}
                            {lead && <span className="text-amber-700">Already <Link href={`/leads/${lead.leadId}`} target="_blank" className="underline">{lead.businessId}</Link></span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {rows.length > 200 && <p className="text-xs text-slate-500">Showing 200 of {rows.length} lines, problems first.</p>}
            </>
          )}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={importing}>Cancel</Button>
            <Button type="button" onClick={run} isLoading={importing} blockedReason={!table ? 'Choose a file.' : existing === null ? (error ? 'Choose the file again.' : 'Checking for leads you already have.') : ready.length === 0 ? 'No new lead to import.' : !choice && 'Choose who gets the leads.'}>
              {importing ? `${progress} of ${ready.length}` : `Import ${ready.length} lead${ready.length === 1 ? '' : 's'}`}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
