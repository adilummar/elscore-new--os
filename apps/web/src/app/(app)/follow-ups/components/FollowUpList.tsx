'use client';

import { fmtShortDateTime } from '@/lib/time';
import * as React from 'react';
import { getFollowUps, deleteFollowUp } from '../actions';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { usePermissions, useAuth } from '@/components/providers/AuthProvider';
import { Skeleton } from '@/components/ui/Skeleton';
import { CalendarClock, Check, MessageSquareText, Phone, Trash2, UserRound } from 'lucide-react';
import { canDeleteFollowUp } from '../follow-up-rules';
import { CompleteFollowUpModal } from './CompleteFollowUpModal';
import { RescheduleModal } from './RescheduleModal';
import Link from 'next/link';
import { leadLabel } from '../lead-label';

interface FollowUpListProps {
  view: 'today' | 'upcoming' | 'overdue' | 'all';
  ownerUserId?: string;
  onChange: () => void;
}

/** "DEMO_BOOKED" -> "Demo booked" */
function humanize(value: string | null | undefined): string {
  if (!value) return '';
  const text = value.replace(/_/g, ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const EMPTY_TEXT: Record<FollowUpListProps['view'], string> = {
  today: 'Nothing due today.',
  upcoming: 'No follow-ups are scheduled ahead.',
  overdue: 'No overdue follow-ups.',
  all: 'No follow-ups yet.',
};

function formatDate(dateStr: string) {
  const d = new Date(dateStr);
  return fmtShortDateTime(d);
}

export function FollowUpList({ view, ownerUserId, onChange }: FollowUpListProps) {
  const [data, setData] = React.useState<any[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  
  const [completeFup, setCompleteFup] = React.useState<any | null>(null);
  const [rescheduleFup, setRescheduleFup] = React.useState<any | null>(null);

  const { hasPermission } = usePermissions();
  const { effectiveUser } = useAuth();
  const mayDelete = canDeleteFollowUp(hasPermission, effectiveUser?.roles);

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
    return (
      <div className="divide-y divide-slate-100" aria-busy="true" aria-label="Loading follow-ups">
        {[0, 1, 2].map(i => (
          <div key={i} className="p-4 sm:p-5 space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-72 max-w-full" />
            <Skeleton className="h-3 w-56 max-w-full" />
          </div>
        ))}
      </div>
    );
  }

  if (error && data.length === 0) {
    return <ErrorState title="Error" description={error} />;
  }

  if (data.length === 0) {
    return <EmptyState title="No follow-ups" description={EMPTY_TEXT[view]} />;
  }

  return (
    <div>
      <ul className="divide-y divide-slate-100">
        {data.map((fup) => {
          const isCompleted = fup.status === 'COMPLETED';
          const isOverdue = fup.status === 'OVERDUE' || (fup.status === 'SCHEDULED' && new Date(fup.scheduledAt) < new Date());
          const assignee = fup.lead?.assignedToUser;
          const assigneeName = assignee?.employee?.firstName
            ? `${assignee.employee.firstName} ${assignee.employee.lastName || ''}`.trim()
            : assignee?.email;
          const phone = fup.lead?.primaryPhone;
          const accent = isCompleted ? 'border-l-emerald-400' : isOverdue ? 'border-l-rose-500' : 'border-l-transparent';

          return (
            <li
              key={fup.id}
              className={`border-l-4 ${accent} p-4 sm:p-5 transition-colors flex flex-col lg:flex-row lg:items-center gap-4 ${isOverdue && !isCompleted ? 'bg-rose-50/40 hover:bg-rose-50' : 'hover:bg-slate-50'}`}
            >
              <div className="flex-1 min-w-0 space-y-2">
                {/* Lead and status chips */}
                <div className="flex items-center gap-2 flex-wrap">
                  <Link href={`/leads/${fup.leadId}`} className="text-base font-semibold text-brand-700 hover:underline truncate">
                    {leadLabel(fup.lead)}
                  </Link>
                  {isOverdue && !isCompleted && <Badge variant="danger" className="text-[11px] px-2 py-0">Overdue</Badge>}
                  {isCompleted && <Badge variant="success" className="text-[11px] px-2 py-0">Completed</Badge>}
                  {fup.lead?.status && (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                      {humanize(fup.lead.status)}
                    </span>
                  )}
                </div>

                {/* When, phone, assignee */}
                <div className="flex items-center gap-x-4 gap-y-1.5 text-sm text-slate-500 flex-wrap">
                  <span className={`inline-flex items-center gap-1.5 font-medium ${isOverdue && !isCompleted ? 'text-rose-700' : 'text-slate-700'}`}>
                    <CalendarClock className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {formatDate(fup.scheduledAt)}
                  </span>
                  {phone && (
                    <a href={`tel:${phone}`} className="inline-flex items-center gap-1.5 hover:text-brand-700 hover:underline">
                      <Phone className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="sr-only">Call </span>{phone}
                    </a>
                  )}
                  {assigneeName && (
                    <span className="inline-flex items-center gap-1.5">
                      <UserRound className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="sr-only">Assignee: </span>{assigneeName}
                    </span>
                  )}
                  {fup.classification && <span>Result: {humanize(fup.classification)}</span>}
                </div>

                {/* Remarks and outcome */}
                {(fup.remarks || (isCompleted && fup.completionRemarks)) ? (
                  <div className="flex items-start gap-2 text-sm text-slate-700 bg-slate-50 border border-slate-100 rounded-lg px-3 py-2">
                    <MessageSquareText className="w-4 h-4 mt-0.5 text-slate-400 shrink-0" aria-hidden="true" />
                    <div className="min-w-0 space-y-1">
                      {fup.remarks && <p className="whitespace-pre-wrap break-words">{fup.remarks}</p>}
                      {isCompleted && fup.completionRemarks && (
                        <p className="whitespace-pre-wrap break-words">
                          <span className="font-medium text-slate-500">Outcome: </span>{fup.completionRemarks}
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic">No remarks</p>
                )}
              </div>

              {!isCompleted && (
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  {hasPermission('followup.complete') && (
                    <Button onClick={() => setCompleteFup(fup)} className="gap-1.5">
                      <Check className="w-4 h-4" aria-hidden="true" />
                      Complete
                    </Button>
                  )}
                  {hasPermission('followup.reschedule') && (
                    <Button variant="outline" onClick={() => setRescheduleFup(fup)} className="gap-1.5">
                      <CalendarClock className="w-4 h-4" aria-hidden="true" />
                      Reschedule
                    </Button>
                  )}
                  {mayDelete && (
                    <Button
                      variant="ghost"
                      onClick={() => handleDelete(fup)}
                      className="text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-2.5"
                      aria-label={`Delete follow-up for ${leadLabel(fup.lead)}`}
                      title="Delete follow-up"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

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
