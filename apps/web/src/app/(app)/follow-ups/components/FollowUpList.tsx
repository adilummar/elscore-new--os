'use client';

import { fmtDateTimeMedium } from '@/lib/time';
import * as React from 'react';
import { getFollowUps, deleteFollowUp } from '../actions';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { usePermissions, useAuth } from '@/components/providers/AuthProvider';
import { Pagination } from '@/components/ui/Pagination';
import { lastPage, usePage } from '@/lib/pagination';
import { Skeleton } from '@/components/ui/Skeleton';
import { ArrowUpRight, CalendarClock, Check, MessageSquareText, Phone, Trash2, UserRound } from 'lucide-react';
import { canDeleteFollowUp } from '../follow-up-rules';
import { CompleteFollowUpModal } from './CompleteFollowUpModal';
import { RescheduleModal } from './RescheduleModal';
import Link from 'next/link';
import { leadLabel } from '../lead-label';
import { showError } from '@/lib/errors/notify';
import { plainError } from '@/lib/errors/plain-error';

const PAGE_SIZE = 20;

interface FollowUpListProps {
  view: 'overdue' | 'today' | 'later' | 'all';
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
  today: 'Nothing due today or overdue.',
  later: 'No follow-ups after today.',
  overdue: 'No overdue follow-ups.',
  all: 'No follow-ups yet.',
};

/** "3 h", "2 days": how long a follow-up has been waiting. */
function overdueFor(dateStr: string, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - new Date(dateStr).getTime()) / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

/** Initials for the lead avatar, or "" when the lead has no name. */
function initials(lead: any): string {
  return [lead?.firstName, lead?.lastName]
    .map((p: string | undefined) => (p || '').trim().charAt(0))
    .join('')
    .toUpperCase();
}

function formatDate(dateStr: string) {
  const d = new Date(dateStr);
  return fmtDateTimeMedium(d);
}

export function FollowUpList({ view, ownerUserId, onChange }: FollowUpListProps) {
  const [data, setData] = React.useState<any[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [total, setTotal] = React.useState(0);
  const [page, setPage] = usePage(`${view}|${ownerUserId ?? ''}`);
  const latest = React.useRef(0);
  const topRef = React.useRef<HTMLDivElement>(null);
  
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
      showError(e, 'Could not delete follow-up.');
    }
  };

  const loadFollowUps = React.useCallback(async () => {
    const ticket = ++latest.current;
    try {
      setIsLoading(true);
      setError('');
      
      const res = await getFollowUps({ view, ownerUserId, page, limit: PAGE_SIZE });
      if (ticket !== latest.current) return; // another page or tab was opened meanwhile
      const count = res?.pagination?.total ?? 0;
      // Completing the last one on the last page leaves that page empty: go to the new last page.
      if (page > lastPage(count, PAGE_SIZE)) return setPage(lastPage(count, PAGE_SIZE));
      setData(res?.data || []);
      setTotal(count);
    } catch (e: any) {
      if (ticket !== latest.current) return;
      setError(plainError(e, 'Could not load the follow-ups.'));
    } finally {
      if (ticket === latest.current) setIsLoading(false);
    }
  }, [view, ownerUserId, page, setPage]);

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
    return <EmptyState title={EMPTY_TEXT[view]} />;
  }

  return (
    <div ref={topRef} className="scroll-mt-4">
      {error && <p role="alert" className="border-b border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      <ul aria-busy={isLoading} className={`divide-y divide-slate-100 ${isLoading ? 'opacity-60' : ''}`}>
        {data.map((fup) => {
          const isCompleted = fup.status === 'COMPLETED';
          const isOverdue = fup.status === 'OVERDUE' || (fup.status === 'SCHEDULED' && new Date(fup.scheduledAt) < new Date());
          const assignee = fup.lead?.assignedToUser;
          const assigneeName = assignee?.employee?.firstName
            ? `${assignee.employee.firstName} ${assignee.employee.lastName || ''}`.trim()
            : assignee?.email;
          const phone = fup.lead?.primaryPhone;
          const name = [fup.lead?.firstName, fup.lead?.lastName].filter(Boolean).join(' ').trim();
          const leadHref = `/leads/${fup.leadId}`;
          const avatar = initials(fup.lead);
          const accent = isCompleted ? 'border-l-emerald-400' : isOverdue ? 'border-l-rose-500' : 'border-l-transparent';

          return (
            <li
              key={fup.id}
              className={`border-l-4 ${accent} p-4 sm:p-5 transition-colors flex flex-col lg:flex-row lg:items-center gap-4 ${isOverdue && !isCompleted ? 'bg-rose-50/40 hover:bg-rose-50' : 'hover:bg-slate-50'}`}
            >
              <div className="flex-1 min-w-0 space-y-2">
                {/* Lead: avatar, name (or "No name" plus its ID), status chips. The whole block opens the lead. */}
                <div className="flex items-start gap-3">
                  <Link
                    href={leadHref}
                    className={`shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${isOverdue && !isCompleted ? 'bg-rose-100 text-rose-700' : 'bg-brand-50 text-brand-700'}`}
                    aria-hidden="true"
                    tabIndex={-1}
                  >
                    {avatar || <UserRound className="w-5 h-5" />}
                  </Link>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Link
                        href={leadHref}
                        className="text-base font-semibold text-slate-900 hover:text-brand-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded truncate"
                        title="Open lead"
                      >
                        {name || <span className="italic text-slate-500 font-medium">No name</span>}
                      </Link>
                      {fup.lead?.businessId && (
                        <span className="font-mono text-[11px] text-slate-500 bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5">
                          {fup.lead.businessId}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 flex-wrap mt-1">
                  {isOverdue && !isCompleted && (
                    <Badge variant="danger" className="text-[11px] px-2 py-0">Overdue {overdueFor(fup.scheduledAt)}</Badge>
                  )}
                  {isCompleted && <Badge variant="success" className="text-[11px] px-2 py-0">Completed</Badge>}
                  {fup.lead?.status && (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                      {humanize(fup.lead.status)}
                    </span>
                  )}
                    </div>
                  </div>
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

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <Link
                  href={leadHref}
                  className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg text-sm font-medium text-brand-700 hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  aria-label={`Open lead ${leadLabel(fup.lead)}`}
                >
                  Open lead
                  <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              {!isCompleted && (
                <>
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
                </>
              )}
              </div>
            </li>
          );
        })}
      </ul>

      <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} noun="follow-ups" topRef={topRef} className="border-t border-slate-100 p-4" />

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
