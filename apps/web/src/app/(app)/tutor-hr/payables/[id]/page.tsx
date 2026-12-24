"use client";

import { Fragment, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ChevronDown, ChevronRight } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { usePermissions } from '@/components/providers/AuthProvider';
import { fmtDateTime } from '../../hiring/constants';
import { ActionDialog, Empty, ErrorNote, NoAccess, SkeletonRows, runAction } from '../../hiring/_components/kit';
import { cancelPayableRun, finalizePayableRun, getPayableRun } from '../actions';
import {
  FINANCE_STAGE, fmtDay, fmtHours, fmtMoney, fmtPeriod, fmtTotals, groupByTutor, PAYMENT_LABEL, PAYMENT_VARIANT, plural, RUN_STATUS_LABEL, RUN_STATUS_VARIANT, type TutorGroup,
} from '../constants';

const person = (u: any) => [u?.employee?.firstName, u?.employee?.lastName].filter(Boolean).join(' ') || u?.email || '—';

/** One tutor payable run: what each tutor is owed, the classes behind it, and Finalize. */
export default function PayableRunPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const created = useSearchParams().get('created');
  const { hasPermission } = usePermissions();
  const canRead = hasPermission('tutor.payable.read');
  const canManage = hasPermission('tutor.payable.manage');
  const canFinalize = hasPermission('tutor.payable.finalize');
  const canOpenExpense = hasPermission('finance.expense.read');
  const [run, setRun] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [openTutors, setOpenTutors] = useState<string[]>([]);
  const [dialog, setDialog] = useState<'finalize' | 'cancel' | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canRead) return;
    const r = await getPayableRun(params.id);
    if (r.ok) { setRun(r.data); setError(null); } else setError(r.message);
  }, [canRead, params.id]);
  useEffect(() => { load(); }, [load]);

  const openDialog = (d: 'finalize' | 'cancel') => { setDialogError(null); setDialog(d); };
  const submit = async () => {
    setBusy(true);
    const res = await runAction(dialog === 'finalize' ? finalizePayableRun(run.id) : cancelPayableRun(run.id), setDialogError);
    setBusy(false);
    if (!res) return;
    setDone(dialog === 'finalize' ? 'Finalized. The pay is now with Finance to check and pay.' : 'Draft cancelled. Its classes can be added to a new run.');
    setDialog(null);
    if (created !== null) router.replace(`/tutor-hr/payables/${params.id}`, { scroll: false });
    await load();
  };

  if (!canRead) return <NoAccess what="Tutor payables" />;

  const back = (
    <Link href="/tutor-hr/payables" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900 sm:min-h-0">
      <ArrowLeft className="h-4 w-4" aria-hidden /> All payable runs
    </Link>
  );
  if (!run) return <div className="space-y-4">{back}{error ? <ErrorNote message={error} /> : <Card><SkeletonRows rows={5} /></Card>}</div>;

  const groups = groupByTutor(run.items ?? []);
  const isDraft = run.status === 'DRAFT';
  const isFinalized = run.status === 'FINALIZED';
  const leftOut = isDraft ? Number(created) || 0 : 0;
  const summary = `${plural(run.tutorCount, 'tutor')}, ${plural(run.classCount, 'class', 'classes')}, ${fmtTotals(run.totals)}`;
  const toggle = (key: string) => setOpenTutors((o) => (o.includes(key) ? o.filter((k) => k !== key) : [...o, key]));

  const payment = (g: TutorGroup) => {
    const item = g.items[0];
    const stage = item.finance && FINANCE_STAGE[item.finance.stage];
    if (!item.finance) return <Badge variant={PAYMENT_VARIANT[item.paymentStatus] ?? 'default'}>{PAYMENT_LABEL[item.paymentStatus] ?? item.paymentStatus}</Badge>;
    return (
      <div className="space-y-0.5">
        <Badge variant={stage?.variant ?? 'default'}>{stage?.label ?? item.finance.stage}</Badge>
        <div className="text-xs text-slate-500">
          {canOpenExpense ? <Link className="underline" href={`/finance/money-out/${item.finance.expenseId}`}>{item.finance.expenseNumber}</Link> : item.finance.expenseNumber}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        {back}
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">Tutor pay, {fmtPeriod(run.periodStart, run.periodEnd)}</h1>
              <Badge variant={RUN_STATUS_VARIANT[run.status] ?? 'default'}>{RUN_STATUS_LABEL[run.status] ?? run.status}</Badge>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {run.businessId} · {isFinalized && run.finalizedAt ? `Finalized by ${person(run.finalizedBy)}, ${fmtDateTime(run.finalizedAt)}` : `Created by ${person(run.createdBy)}, ${fmtDateTime(run.createdAt)}`}
            </p>
            {run.notes && <p className="mt-1 text-sm text-slate-700">{run.notes}</p>}
          </div>
          {isDraft && (canManage || canFinalize) && (
            <div className="flex shrink-0 gap-2">
              {canManage && <Button variant="outline" onClick={() => openDialog('cancel')}>Cancel draft</Button>}
              {canFinalize && groups.length > 0 && <Button onClick={() => openDialog('finalize')}>Finalize</Button>}
            </div>
          )}
        </div>
      </div>

      <ErrorNote message={error} />
      {done && <p role="status" className="rounded-md border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-800">{done}</p>}
      {isDraft && !done && (
        <p role="status" className="text-sm text-slate-600">
          {created !== null && 'Draft created. '}Check each tutor below. Nothing goes to Finance until the run is finalized.
        </p>
      )}
      {leftOut > 0 && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {plural(leftOut, 'class was', 'classes were')} left out because {leftOut === 1 ? 'it has' : 'they have'} no rate. To include {leftOut === 1 ? 'it' : 'them'}, cancel this draft, fix the rate in{' '}
          <Link className="font-medium underline" href="/tutor-hr/class-rates">Classes without a rate</Link>, then generate again.
        </p>
      )}

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-4">
        {[['Total', fmtTotals(run.totals)], ['Tutors', run.tutorCount], ['Classes', run.classCount], ['Hours', Number(run.totalHours ?? 0).toFixed(2)]].map(([label, value]) => (
          <div key={label} className="bg-white p-4">
            <dt className="text-sm text-slate-500">{label}</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{value}</dd>
          </div>
        ))}
      </dl>

      <Card className="overflow-hidden p-0">
        {groups.length === 0 ? <Empty title="No classes in this run" /> : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tutor</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Classes</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Hours</TableHead>
                <TableHead className="text-right">Pay</TableHead>
                {isFinalized && <TableHead className="hidden sm:table-cell">Payment</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map((g, n) => {
                const open = openTutors.includes(g.key);
                const Chevron = open ? ChevronDown : ChevronRight;
                return (
                  <Fragment key={g.key}>
                    <TableRow>
                      <TableCell>
                        <button
                          type="button" aria-expanded={open} aria-controls={`classes-${n}`} onClick={() => toggle(g.key)}
                          className="inline-flex min-h-[44px] items-center gap-2 rounded text-left font-medium text-slate-900 hover:text-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:min-h-0"
                        >
                          <Chevron className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                          {g.name}<span className="sr-only">, show classes</span>
                        </button>
                        <span className="block pl-6 text-xs text-slate-500 sm:hidden">{plural(g.items.length, 'class', 'classes')} · {fmtHours(g.minutes)}</span>
                        {isFinalized && <div className="mt-1.5 pl-6 sm:hidden">{payment(g)}</div>}
                      </TableCell>
                      <TableCell className="hidden text-right tabular-nums sm:table-cell">{g.items.length}</TableCell>
                      <TableCell className="hidden text-right tabular-nums sm:table-cell">{(g.minutes / 60).toFixed(2)}</TableCell>
                      <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{fmtMoney(g.amount, g.currency)}</TableCell>
                      {isFinalized && <TableCell className="hidden sm:table-cell">{payment(g)}</TableCell>}
                    </TableRow>
                    <tr id={`classes-${n}`} hidden={!open} className="bg-slate-50">
                      <td colSpan={isFinalized ? 5 : 4} className="px-4 py-2 sm:pl-10">
                        <ul className="divide-y divide-slate-200">
                          {g.items.map((i) => (
                            <li key={i.id} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-2 text-sm">
                              <span className="text-slate-700">{fmtDay(i.classDate)} <span className="text-xs text-slate-500">{i.classRecord?.businessId}</span></span>
                              <span className="tabular-nums text-slate-700">{fmtHours(i.workedMinutes)} × {fmtMoney(i.hourlyRate, i.currency)} = <span className="font-medium text-slate-900">{fmtMoney(i.amount, i.currency)}</span></span>
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      {isFinalized && (
        <p className="text-sm text-slate-500">
          Finance gets one expense for each tutor. The payment status here updates when Finance checks or pays it.
          {canOpenExpense && <> See them all in <Link className="underline" href="/finance/money-out?category=TUTOR_PAYMENTS">Finance → Money out</Link>.</>}
        </p>
      )}

      <ActionDialog
        isOpen={dialog === 'finalize'} onClose={() => setDialog(null)} title="Finalize and send to Finance?"
        description={`${summary}. The run and its classes are locked, and Finance gets one expense for each tutor. This cannot be undone.`}
        submitLabel="Finalize" closeLabel="Go back" onSubmit={submit} busy={busy} error={dialogError}
      />
      <ActionDialog
        isOpen={dialog === 'cancel'} onClose={() => setDialog(null)} title="Cancel this draft?"
        description="Nothing is paid. Its classes can be added to a new run."
        submitLabel="Cancel draft" closeLabel="Keep draft" danger onSubmit={submit} busy={busy} error={dialogError}
      />
    </div>
  );
}
