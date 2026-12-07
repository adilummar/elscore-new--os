'use client';

import * as React from 'react';
import { getFollowUps, deleteFollowUp } from '../actions';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { usePermissions } from '@/components/providers/AuthProvider';
import { CompleteFollowUpModal } from './CompleteFollowUpModal';
import { RescheduleModal } from './RescheduleModal';
import Link from 'next/link';
import { leadLabel } from '../lead-label';

interface FollowUpListProps {
  view: 'today' | 'upcoming' | 'overdue' | 'all';
  ownerUserId?: string;
  onChange: () => void;
}

function formatDate(dateStr: string) {
  const d = new Date(dateStr);
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d);
}

export function FollowUpList({ view, ownerUserId, onChange }: FollowUpListProps) {
  const [data, setData] = React.useState<any[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  
  const [completeFup, setCompleteFup] = React.useState<any | null>(null);
  const [rescheduleFup, setRescheduleFup] = React.useState<any | null>(null);

  const { hasPermission } = usePermissions();

  const handleDelete = async (fup: any) => {
    if (!window.confirm('Delete this follow-up? This cannot be undone.')) return;
    try {
      await deleteFollowUp(fup.leadId, fup.id);
      loadFollowUps();
      onChange();
    } catch (e: any) {
      window.alert(e.message || 'Failed to delete follow-up');
    }
  };

  const loadFollowUps = React.useCallback(async (cursor?: string) => {
    try {
      if (!cursor) setIsLoading(true);
      setError('');
      
      const res = await getFollowUps({ view, ownerUserId, cursor, limit: 20 });
      if (cursor) {
        setData(prev => [...prev, ...(res?.data || [])]);
      } else {
        setData(res?.data || []);
      }
      setNextCursor(res?.pagination?.nextCursor || null);
    } catch (e: any) {
      setError(e.message || 'Failed to load follow-ups');
    } finally {
      setIsLoading(false);
    }
  }, [view, ownerUserId]);

  React.useEffect(() => {
    loadFollowUps();
  }, [loadFollowUps]);

  if (isLoading && data.length === 0) {
    return <div className="p-8 text-center text-slate-500">Loading...</div>;
  }

  if (error && data.length === 0) {
    return <ErrorState title="Error" description={error} />;
  }

  if (data.length === 0) {
    return (
      <EmptyState 
        title="No Follow-ups"
        description={`There are no follow-ups for the "${view}" view.`} 
      />
    );
  }

  return (
    <div>
      <div className="divide-y divide-slate-100">
        {data.map((fup) => {
          const isOverdue = fup.status === 'OVERDUE' || (fup.status === 'SCHEDULED' && new Date(fup.scheduledAt) < new Date());
          return (
          <div key={fup.id} className={`p-4 sm:p-6 transition-colors flex flex-col sm:flex-row sm:items-center gap-4 ${isOverdue ? 'bg-red-50 hover:bg-red-100' : 'hover:bg-slate-50'}`}>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <Link href={`/leads/${fup.leadId}`} className="text-sm font-semibold text-brand-700 hover:underline truncate">
                  {leadLabel(fup.lead)}
                </Link>
                {isOverdue && (
                  <Badge variant="danger" className="text-[10px] px-1.5 py-0">OVERDUE</Badge>
                )}
                {fup.status === 'COMPLETED' && (
                  <Badge variant="success" className="text-[10px] px-1.5 py-0">COMPLETED</Badge>
                )}
              </div>
              <div className="flex items-center gap-3 text-xs text-slate-500 flex-wrap">
                <span className="font-medium text-slate-700">
                  {formatDate(fup.scheduledAt)}
                </span>
                <span>•</span>
                <span>Phone: {fup.lead?.primaryPhone}</span>
                <span>•</span>
                <span>Lead Status: <Badge variant="default" className="text-[10px]">{fup.lead?.status}</Badge></span>
                {fup.lead?.assignedToUser && (
                  <>
                    <span>•</span>
                    <span>Assignee: <span className="font-medium text-slate-700">{fup.lead.assignedToUser.employee?.firstName ? `${fup.lead.assignedToUser.employee.firstName} ${fup.lead.assignedToUser.employee.lastName}` : fup.lead.assignedToUser.email}</span></span>
                  </>
                )}
                {fup.classification && (
                  <>
                    <span>•</span>
                    <span>Result: {fup.classification}</span>
                  </>
                )}
              </div>
              {fup.remarks && (
                <p className="mt-2 text-sm text-slate-600 whitespace-pre-wrap">
                  <span className="font-medium text-slate-500">Remarks: </span>{fup.remarks}
                </p>
              )}
              {fup.status === 'COMPLETED' && fup.completionRemarks && (
                <p className="mt-1 text-sm text-slate-600 whitespace-pre-wrap">
                  <span className="font-medium text-slate-500">Outcome: </span>{fup.completionRemarks}
                </p>
              )}
              {!fup.remarks && !(fup.status === 'COMPLETED' && fup.completionRemarks) && (
                <p className="mt-2 text-xs text-slate-400 italic">No remarks</p>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {fup.status !== 'COMPLETED' && hasPermission('followup.complete') && (
                <Button size="sm" onClick={() => setCompleteFup(fup)}>Complete</Button>
              )}
              {fup.status !== 'COMPLETED' && hasPermission('followup.reschedule') && (
                <Button size="sm" variant="outline" onClick={() => setRescheduleFup(fup)}>Reschedule</Button>
              )}
              {fup.status !== 'COMPLETED' && hasPermission('followup.delete') && (
                <Button size="sm" variant="ghost" className="text-rose-600 hover:text-rose-700 hover:bg-rose-50" onClick={() => handleDelete(fup)}>Delete</Button>
              )}
            </div>
          </div>
          );
        })}
      </div>

      {nextCursor && (
        <div className="p-4 border-t border-slate-100 text-center bg-slate-50">
          <Button variant="ghost" onClick={() => loadFollowUps(nextCursor)} isLoading={isLoading}>
            Load More
          </Button>
        </div>
      )}

      {completeFup && (
        <CompleteFollowUpModal
          isOpen={true}
          onClose={() => setCompleteFup(null)}
          followUp={completeFup}
          onSuccess={() => {
            setCompleteFup(null);
            loadFollowUps();
            onChange();
          }}
        />
      )}

      {rescheduleFup && (
        <RescheduleModal
          isOpen={true}
          onClose={() => setRescheduleFup(null)}
          followUp={rescheduleFup}
          onSuccess={() => {
            setRescheduleFup(null);
            loadFollowUps();
            onChange();
          }}
        />
      )}
    </div>
  );
}
