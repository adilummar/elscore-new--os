'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/Button';
import { Pagination } from '@/components/ui/Pagination';
import { getDistributionHistory, type DistributionEvent } from '@/lib/api/round-robin';
import { usePage } from '@/lib/pagination';
import { fmtIstDateTime } from '@/lib/time';
import { plainError } from '@/lib/errors/plain-error';

const PAGE_SIZE = 20;

const METHODS: Record<string, string> = {
  AUTOMATIC_ROUND_ROBIN: 'Round robin',
  MANUAL_SALES_HEAD: 'By Sales Head',
  COUNSELLOR_SELF_CREATED: 'Added by counsellor',
  REFERRAL: 'Referral',
  REASSIGNMENT: 'Reassigned',
  REOPENED: 'Lead reopened',
};

const FIELD = 'h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500';

export function DistributionHistory() {
  const [date, setDate] = useState('');
  const [method, setMethod] = useState('');
  const [page, setPage] = usePage(`${date}|${method}`);
  const topRef = useRef<HTMLDivElement>(null);
  const [events, setEvents] = useState<DistributionEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getDistributionHistory({ date, method, page, limit: PAGE_SIZE })
      .then((res) => {
        if (!active) return;
        setEvents(res.data);
        setTotal(res.pagination.total ?? 0);
      })
      .catch((e) => { if (active) setError(plainError(e, 'Could not load the history.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [date, method, page]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">Distribution history</h1>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
        <label className="space-y-1 text-sm font-medium text-slate-700 sm:w-52">
          <span>Date</span>
          <input type="date" className={FIELD} value={date} onChange={(e) => { setDate(e.target.value); }} />
        </label>
        <label className="space-y-1 text-sm font-medium text-slate-700 sm:w-52">
          <span>Assigned how</span>
          <select className={FIELD} value={method} onChange={(e) => { setMethod(e.target.value); }}>
            <option value="">All</option>
            {Object.entries(METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {(date || method) && <Button variant="outline" onClick={() => { setDate(''); setMethod(''); }}>Clear</Button>}
      </div>

      {error && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      {events.length > 0 && (
        <div ref={topRef} aria-busy={loading} className={`scroll-mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white ${loading ? 'opacity-60' : ''}`}>
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">When</th>
                <th scope="col" className="px-4 py-3 font-medium">Lead</th>
                <th scope="col" className="px-4 py-3 font-medium">Given to</th>
                <th scope="col" className="px-4 py-3 font-medium">How</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {events.map((e) => (
                <tr key={e.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600">{fmtIstDateTime(e.assignedAt)}</td>
                  <td className="px-4 py-3">
                    <Link href={`/leads/${e.lead.id}`} className="font-medium text-slate-900 hover:text-brand-600">{e.lead.name || 'Unnamed lead'}</Link>
                    <div className="text-xs text-slate-500">{e.lead.businessId}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{e.to ?? 'Nobody'}</div>
                    {e.from && <div className="text-xs text-slate-500">Before: {e.from}</div>}
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {METHODS[e.method] ?? e.method}
                    {/* Only a change of owner has a reason someone typed; a new lead has a fixed text. */}
                    {e.from && <div className="text-xs text-slate-500">{[e.by, e.reason].filter(Boolean).join(': ')}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {loading && events.length === 0 && <p role="status" className="py-6 text-center text-sm text-slate-500">Loading…</p>}
      {!loading && !error && events.length === 0 && (
        <p className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
          {date || method ? 'No leads were assigned for this filter.' : 'No leads assigned yet.'}
        </p>
      )}
      {!error && <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} noun="assignments" topRef={topRef} disabled={loading} />}
    </div>
  );
}
