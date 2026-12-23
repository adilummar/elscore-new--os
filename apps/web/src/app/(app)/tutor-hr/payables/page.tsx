"use client";

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { usePermissions } from '@/components/providers/AuthProvider';
import { ActionDialog, Empty, ErrorNote, Field, NoAccess, PageHeader, SkeletonRows, runAction } from '../hiring/_components/kit';
import { cancelPayableRun, createPayableRun, finalizePayableRun, getPayableRun, listPayableRuns } from './actions';
import { FINANCE_STAGE, fmtHours, fmtMoney, fmtTotals, leftOutNote, PAYMENT_VARIANT, RUN_STATUS_VARIANT } from './constants';

const tutorName = (t: any) => [t?.employee?.firstName, t?.employee?.lastName].filter(Boolean).join(' ') || t?.email || '—';
const day = (v: string) => (v ? String(v).slice(0, 10) : '—');

/** Tutor payables: run list and run detail. Finalizing sends each tutor's pay to Finance as an expense; Finance checks and pays it there. */
export default function PayablesPage() {
  const { hasPermission } = usePermissions();
  const canRead = hasPermission('tutor.payable.read');
  const canManage = hasPermission('tutor.payable.manage');
  const canFinalize = hasPermission('tutor.payable.finalize');
  const canOpenExpense = hasPermission('finance.expense.read');
  const [runs, setRuns] = useState<any[] | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'create' | 'finalize' | 'cancel' | null>(null);
  const [form, setForm] = useState({ periodStart: '', periodEnd: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canRead) return;
    const r = await listPayableRuns();
    if (r.ok) { setRuns(r.data); setError(null); } else { setRuns([]); setError(r.message); }
  }, [canRead]);
  useEffect(() => { load(); }, [load]);

  const open = async (id: string) => {
    const r = await getPayableRun(id);
    if (r.ok) { setDetail(r.data); setError(null); } else setError(r.message);
  };
  const closeDialog = () => { setDialog(null); setDialogError(null); };

  const submit = async () => {
    setBusy(true);
    let res: any = null;
    if (dialog === 'create') {
      res = await runAction(createPayableRun({ periodStart: form.periodStart, periodEnd: form.periodEnd, ...(form.notes.trim() ? { notes: form.notes.trim() } : {}) }), setDialogError);
    } else if (dialog === 'finalize' && detail) {
      res = await runAction(finalizePayableRun(detail.id), setDialogError);
    } else if (dialog === 'cancel' && detail) {
      res = await runAction(cancelPayableRun(detail.id), setDialogError);
    }
    setBusy(false);
    if (!res) return;
    setOk(dialog === 'create' ? `Draft payable run generated.${leftOutNote(res.classesWithoutRate)}` : dialog === 'finalize' ? 'Run finalized.' : 'Draft run cancelled.');
    closeDialog();
    setForm({ periodStart: '', periodEnd: '', notes: '' });
    await load();
    await open(res.id ?? detail?.id);
  };

  if (!canRead) return <NoAccess what="Tutor payables" />;

  const isDraft = detail?.status === 'DRAFT';
  return (
    <div className="space-y-5">
      <PageHeader
        title="Tutor Payables"
        subtitle="Teaching payables built from verified class records. Finalizing sends each tutor's pay to Finance, which checks it and pays it from a bank or cash account."
        actions={canManage && <Button onClick={() => { setDialogError(null); setDialog('create'); }}>Generate payables</Button>}
      />
      <ErrorNote message={error} />
      {ok && <p role="status" className="text-sm text-emerald-700">{ok}</p>}

      <Card className="p-0 overflow-hidden">
        {runs === null ? <SkeletonRows rows={4} /> : runs.length === 0 ? (
          <Empty title="No payable runs yet" hint="Generate payables for a period once class records are verified." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow><TableHead>Run</TableHead><TableHead>Period</TableHead><TableHead>Status</TableHead><TableHead>Tutors</TableHead><TableHead>Classes</TableHead><TableHead>Hours</TableHead><TableHead>Total</TableHead><TableHead><span className="sr-only">Open</span></TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {runs.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">{r.businessId}</TableCell>
                  <TableCell>{r.periodStart} to {r.periodEnd}</TableCell>
                  <TableCell><Badge variant={RUN_STATUS_VARIANT[r.status] ?? 'default'}>{r.status}</Badge></TableCell>
                  <TableCell>{r.tutorCount}</TableCell>
                  <TableCell>{r.classCount}</TableCell>
                  <TableCell>{Number(r.totalHours ?? 0).toFixed(2)}</TableCell>
                  <TableCell>{fmtTotals(r.totals)}</TableCell>
                  <TableCell><Button variant="outline" size="sm" onClick={() => open(r.id)}>View {r.businessId}</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {detail && (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">{detail.businessId} <Badge variant={RUN_STATUS_VARIANT[detail.status] ?? 'default'}>{detail.status}</Badge></h2>
              <p className="text-sm text-slate-500">{detail.periodStart} to {detail.periodEnd} · {fmtTotals(detail.totals)}</p>
            </div>
            <div className="flex gap-2">
              {isDraft && canFinalize && <Button onClick={() => { setDialogError(null); setDialog('finalize'); }}>Finalize</Button>}
              {isDraft && canManage && <Button variant="danger" onClick={() => { setDialogError(null); setDialog('cancel'); }}>Cancel draft</Button>}
              <Button variant="outline" onClick={() => setDetail(null)}>Close</Button>
            </div>
          </div>
          {(detail.items ?? []).length === 0 ? <Empty title="No items in this run" /> : (
            <Table>
              <TableHeader>
                <TableRow><TableHead>Date</TableHead><TableHead>Tutor</TableHead><TableHead>Class</TableHead><TableHead>Worked</TableHead><TableHead>Rate</TableHead><TableHead>Amount</TableHead><TableHead>Payment</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {detail.items.map((i: any) => (
                  <TableRow key={i.id}>
                    <TableCell>{day(i.classDate)}</TableCell>
                    <TableCell>{tutorName(i.tutor)}</TableCell>
                    <TableCell>{i.classRecord?.businessId ?? '—'}</TableCell>
                    <TableCell>{fmtHours(i.workedMinutes)}</TableCell>
                    <TableCell>{fmtMoney(i.hourlyRate, i.currency)}/h</TableCell>
                    <TableCell>{fmtMoney(i.amount, i.currency)}</TableCell>
                    <TableCell>
                      {i.finance ? (
                        <div className="space-y-0.5">
                          <Badge variant={FINANCE_STAGE[i.finance.stage]?.variant ?? 'default'}>{FINANCE_STAGE[i.finance.stage]?.label ?? i.finance.stage}</Badge>
                          <div className="text-xs text-slate-500">
                            {canOpenExpense ? <Link className="underline" href={`/finance/money-out/${i.finance.expenseId}`}>{i.finance.expenseNumber}</Link> : i.finance.expenseNumber}
                          </div>
                        </div>
                      ) : (
                        <Badge variant={PAYMENT_VARIANT[i.paymentStatus] ?? 'default'}>{i.paymentStatus}</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {detail.status === 'FINALIZED' && (
            <p className="text-sm text-slate-500">
              Each tutor&apos;s pay is one expense in Finance. The amount shown as paid comes from the payments Finance made from its accounts.
              {canOpenExpense && <> Open them in <Link className="underline" href="/finance/money-out?category=TUTOR_PAYMENTS">Finance → Money out</Link>.</>}
            </p>
          )}
        </Card>
      )}

      <ActionDialog
        isOpen={dialog === 'create'} onClose={closeDialog} title="Generate tutor payables"
        description="Uses verified, payroll-ready class records in the period that are not already in another run. Classes missed by an earlier finalized run are added too. Classes without a rate are left out."
        submitLabel="Generate" onSubmit={submit} busy={busy} error={dialogError} disabled={!form.periodStart || !form.periodEnd}
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Period start" required htmlFor="ps"><Input id="ps" type="date" value={form.periodStart} onChange={(e) => setForm({ ...form, periodStart: e.target.value })} /></Field>
          <Field label="Period end" required htmlFor="pe"><Input id="pe" type="date" value={form.periodEnd} onChange={(e) => setForm({ ...form, periodEnd: e.target.value })} /></Field>
        </div>
        <Field label="Notes" htmlFor="pn"><Input id="pn" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
      </ActionDialog>
      <ActionDialog
        isOpen={dialog === 'finalize'} onClose={closeDialog} title="Finalize this run?"
        description="Finalizing locks the run and its class records and sends each tutor's pay to Finance as an expense for Finance to check and pay. It cannot be undone."
        submitLabel="Finalize" onSubmit={submit} busy={busy} error={dialogError}
      />
      <ActionDialog
        isOpen={dialog === 'cancel'} onClose={closeDialog} title="Cancel this draft?"
        description="The class records return to the pool and can be added to a new run."
        submitLabel="Cancel draft" danger onSubmit={submit} busy={busy} error={dialogError}
      />
    </div>
  );
}
