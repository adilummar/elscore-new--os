'use client';
import { fmtIstDateTime } from '@/lib/time';
import { ASSIGNED_HOW } from '@/lib/leads/assigned-how';
import { plainError } from '@/lib/errors/plain-error';
import { useState, useEffect } from 'react';
import { getLeadAssignmentHistoryAction } from '../../actions';
import { Pagination } from '@/components/ui/Pagination';
import { usePage } from '@/lib/pagination';
import { plainWords } from '@/lib/plain-words';

const PAGE_SIZE = 20;

const nameOf = (owner: any): string | null => (owner ? `${owner.employee.firstName} ${owner.employee.lastName}`.trim() || 'Unnamed' : null);

export function LeadDistributionHistory({ leadId }: { leadId: string }) {
  const [page, setPage] = usePage(leadId);

  const [data, setData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setError(null);
    getLeadAssignmentHistoryAction(leadId)
      .then(res => {
        if (active) {
          setData(res);
          setIsLoading(false);
        }
      })
      .catch(err => {
        if (active) {
          setError(plainError(err, 'Could not load the assignment history.'));
          setIsLoading(false);
        }
      });
    return () => { active = false; };
  }, [leadId]);

  if (isLoading) return <div className="text-gray-500 py-4 text-center">Loading assignment history...</div>;
  if (error) return <p role="alert" className="py-4 text-center text-sm text-red-700">{error}</p>;

  return (
    <div className="space-y-4">
      <h3 className="text-lg font-medium text-gray-900">Assignment History</h3>
      {(!data?.data || data.data.length === 0) ? (
        <p className="text-gray-500 text-sm">Not given to anyone yet.</p>
      ) : (
        <div className="bg-white shadow overflow-hidden sm:rounded-md border border-gray-200">
          <ul role="list" className="divide-y divide-gray-200">
            {data.data.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((event: any) => (
              <li key={event.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-4 text-sm sm:px-6">
                <div>
                  <p className="font-medium text-gray-900">Given to {nameOf(event.newOwner) ?? 'nobody'}</p>
                  {event.oldOwner && <p className="text-xs text-gray-500">Before: {nameOf(event.oldOwner)}</p>}
                </div>
                <div className="text-gray-600 sm:text-right">
                  <p>{fmtIstDateTime(event.assignedAt)}</p>
                  <p className="text-xs text-gray-500">{ASSIGNED_HOW[event.assignmentMethod] ?? plainWords(event.assignmentMethod)}</p>
                </div>
              </li>
            ))}
          </ul>
          {data.data.length > PAGE_SIZE && <Pagination page={page} pageSize={PAGE_SIZE} total={data.data.length} onChange={setPage} noun="assignments" className="border-t border-gray-200 p-4" />}
        </div>
      )}
    </div>
  );
}
