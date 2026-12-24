"use client";

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { usePermissions } from '@/components/providers/AuthProvider';
import { ActionDialog, Empty, ErrorNote, Field, NoAccess, PageHeader, SkeletonRows, runAction } from '../hiring/_components/kit';
import { createPayableRun, listPayableRuns } from './actions';
import { fmtPeriod, fmtTotals, plural, RUN_STATUS_LABEL, RUN_STATUS_VARIANT } from './constants';

/** Tutor payables: the list of runs. Each run opens on its own page, where HR checks and finalizes it. */
export default function PayablesPage() {
  const router = useRouter();
  const { hasPermission } = usePermissions();
  const canRead = hasPermission('tutor.payable.read');
  const canManage = hasPermission('tutor.payable.manage');
  const [runs, setRuns] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showCancelled, setShowCancelled] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ periodStart: '', periodEnd: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canRead) return;
    const r = await listPayableRuns();
    if (r.ok) { setRuns(r.data); setError(null); } else { setRuns([]); setError(r.message); }
  }, [canRead]);
  useEffect(() => { load(); }, [load]);

  const generate = async () => {
    setBusy(true);
    const notes = form.notes.trim();
    const run = await runAction(createPayableRun({ periodStart: form.periodStart, periodEnd: form.periodEnd, ...(notes ? { notes } : {}) }), setDialogError);
    if (!run) { setBusy(false); return; }
    router.push(`/tutor-hr/payables/${run.id}?created=${Number(run.classesWithoutRate) || 0}`);
  };

  if (!canRead) return <NoAccess what="Tutor payables" />;

  const cancelled = (runs ?? []).filter((r) => r.status === 'CANCELLED').length;
  const shown = (runs ?? []).filter((r) => showCancelled || r.status !== 'CANCELLED');
  const openCreate = () => { setDialogError(null); setCreating(true); };
  const backwards = !!form.periodStart && !!form.periodEnd && form.periodEnd < form.periodStart;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tutor Payables"
        subtitle="Work out tutor pay from verified classes, check it, then finalize to send it to Finance."
        actions={canManage && <Button className="whitespace-nowrap" onClick={openCreate}>Generate payables</Button>}
      />
      <ErrorNote message={error} />

      {cancelled > 0 && (
        <label className="flex min-h-[44px] w-fit cursor-pointer items-center gap-2 text-sm text-slate-700 sm:min-h-0">
          <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} />
          Show cancelled runs ({cancelled})
        </label>
      )}

      <Card className="overflow-hidden p-0">
        {runs === null ? <SkeletonRows rows={4} /> : shown.length === 0 ? (
          !error && <Empty title="No payable runs yet" hint="Generate payables for a period once its classes are verified." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Run</TableHead>
                <TableHead className="hidden sm:table-cell">Status</TableHead>
                <TableHead className="hidden text-right md:table-cell">Tutors</TableHead>
                <TableHead className="hidden text-right md:table-cell">Classes</TableHead>
                <TableHead className="hidden text-right md:table-cell">Hours</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="w-10 px-0"><span className="sr-only">Open</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((r) => {
                const href = `/tutor-hr/payables/${r.id}`;
                const status = <Badge variant={RUN_STATUS_VARIANT[r.status] ?? 'default'}>{RUN_STATUS_LABEL[r.status] ?? r.status}</Badge>;
                return (
                  // The link is what the keyboard and screen readers use; the rest of the row is a bigger target for the mouse.
                  <TableRow key={r.id} className="cursor-pointer" onClick={(e) => { if (!(e.target as HTMLElement).closest('a')) router.push(href); }}>
                    <TableCell>
                      <Link href={href} className="rounded font-medium text-slate-900 hover:text-brand-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                        {fmtPeriod(r.periodStart, r.periodEnd)}
                      </Link>
                      <span className="block text-xs text-slate-500">{r.businessId}</span>
                      <span className="mt-1.5 block sm:hidden">{status}</span>
                      <span className="mt-1 block text-xs text-slate-500 md:hidden">{plural(r.tutorCount, 'tutor')} · {plural(r.classCount, 'class', 'classes')}</span>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">{status}</TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">{r.tutorCount}</TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">{r.classCount}</TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">{Number(r.totalHours ?? 0).toFixed(2)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{fmtTotals(r.totals)}</TableCell>
                    <TableCell className="w-10 px-0"><ChevronRight className="h-4 w-4 text-slate-400" aria-hidden /></TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      <ActionDialog
        isOpen={creating} onClose={() => { setCreating(false); setDialogError(null); }} title="Generate tutor payables"
        description="Adds up every verified class in the period that has not been paid in another run. You can check the draft before anything goes to Finance."
        submitLabel="Generate" onSubmit={generate} busy={busy} error={dialogError} disabled={!form.periodStart || !form.periodEnd || backwards}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Period start" required htmlFor="ps"><Input id="ps" type="date" value={form.periodStart} onChange={(e) => setForm({ ...form, periodStart: e.target.value })} /></Field>
          <Field label="Period end" required htmlFor="pe" error={backwards ? 'The end is before the start.' : undefined}><Input id="pe" type="date" value={form.periodEnd} onChange={(e) => setForm({ ...form, periodEnd: e.target.value })} /></Field>
        </div>
        <Field label="Notes" htmlFor="pn"><Input id="pn" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        <p className="text-xs text-slate-500">Classes without a rate are left out. Classes missed by an earlier finalized run are added.</p>
      </ActionDialog>
    </div>
  );
}
