"use client";

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { usePermissions } from '@/components/providers/AuthProvider';
import { fmtDate } from '../hiring/constants';
import { Empty, ErrorNote, NoAccess, PageHeader, SkeletonRows, runAction } from '../hiring/_components/kit';
import { listClassesWithoutRate, recalculateClassRates } from '../pay-slabs/actions';
import { slabAccess } from '../pay-slabs/constants';

/** Verified classes that cannot be paid because no rate was found, with the reason and a way to look it up again. */
export default function ClassRatesPage() {
  const { hasPermission } = usePermissions();
  const { canViewSalary, canAssign } = slabAccess(hasPermission);
  const [data, setData] = useState<{ total: number; items: any[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!canViewSalary) return;
    const r = await listClassesWithoutRate();
    if (r.ok) { setData(r.data); setError(null); } else setError(r.message);
  }, [canViewSalary]);
  useEffect(() => { load(); }, [load]);

  const recalculate = async (ids: string[]) => {
    setBusy(true);
    setNotice(null);
    const r = await runAction(recalculateClassRates(ids), setError);
    if (r) {
      setNotice(`${r.updated} class${r.updated === 1 ? '' : 'es'} now ${r.updated === 1 ? 'has' : 'have'} a rate.${r.stillWithout.length ? ` ${r.stillWithout.length} still without a rate.` : ''}`);
      await load();
    }
    setBusy(false);
  };

  if (!canViewSalary) return <NoAccess what="Classes without a rate" />;
  const ready = (data?.items ?? []).filter((c) => c.ready).map((c) => c.id);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Classes without a rate"
        subtitle="These verified classes cannot be paid yet. Fix the reason, then recalculate. If a class is on a Finance statement, Finance refreshes the statement afterwards."
        actions={canAssign && ready.length > 0 ? <Button disabled={busy} onClick={() => recalculate(ready)}>Recalculate {ready.length} ready</Button> : undefined}
      />
      <ErrorNote message={error} />
      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
      <Card>
        {data === null ? (error ? null : <SkeletonRows rows={5} />) : data.items.length === 0 ? (
          <Empty title="Every verified class has a rate" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-slate-500 border-b border-slate-200">
                  {['Class', 'Tutor', 'Student', 'Reason'].map((h) => <th key={h} scope="col" className="px-4 py-3 font-medium">{h}</th>)}
                  <th scope="col" className="px-4 py-3"><span className="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {fmtDate(c.classDate)}
                      <div className="text-xs text-slate-500">{[c.businessId, c.subject].filter(Boolean).join(' · ')}</div>
                    </td>
                    <td className="px-4 py-3">
                      {c.tutorProfileId ? <Link className="font-medium text-brand-700 hover:underline" href={`/tutor-hr/tutors/${c.tutorProfileId}`}>{c.tutorName}</Link> : c.tutorName}
                    </td>
                    <td className="px-4 py-3">
                      {c.studentName ?? '—'}
                      <div className="text-xs text-slate-500">{c.grade ?? 'Grade not set'}</div>
                    </td>
                    <td className="px-4 py-3">{c.ready ? <Badge variant="success">{c.reasonText}</Badge> : c.reasonText}</td>
                    <td className="px-4 py-3 text-right">
                      {canAssign && <Button variant="outline" size="sm" disabled={busy} aria-label={`Recalculate ${c.businessId}`} onClick={() => recalculate([c.id])}>Recalculate</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data.total > data.items.length && <p className="px-4 py-3 text-sm text-slate-500">Showing the oldest {data.items.length} of {data.total}.</p>}
          </div>
        )}
      </Card>
    </div>
  );
}
