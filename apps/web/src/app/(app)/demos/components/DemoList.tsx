'use client';

import { fmtIstDate, fmtIstTime } from '@/lib/time';
import * as React from 'react';
import Link from 'next/link';
import { getDemos, recordWhatsAppOutreach } from '../actions';
import { usePermissions, useAuth } from '@/components/providers/AuthProvider';
import { canRunDemoOperations, hasDemoStarted, isDemoCompanyWide, isSalesHeadDemoViewer, personName } from '@/lib/demo/demo-access';
import { parentReplyText } from '@/lib/demo/parent-reply';
import { applyDemoFilters, NO_DEMO_FILTERS } from '@/lib/demo/demo-list-filter';
import { DemoListFilterBar } from './DemoListFilterBar';
import { Pagination } from '@/components/ui/Pagination';
import { lastPage, usePage } from '@/lib/pagination';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { RescheduleDemoModal } from './RescheduleDemoModal';
import { CompleteDemoModal } from './CompleteDemoModal';
import { AssignTutorModal } from './AssignTutorModal';
import { CancelDemoModal } from './CancelDemoModal';
import { NoShowDemoModal } from './NoShowDemoModal';
import { EditDemoModal } from './EditDemoModal';
import { PreparationModal } from './PreparationModal';
import { MeetingLinkModal } from './MeetingLinkModal';
import { ParentStatusModal } from './ParentStatusModal';
import { ReassignCoordinatorModal } from './ReassignCoordinatorModal';
import { WhatsAppPreviewModal } from './WhatsAppPreviewModal';
import { 
  Share2, 
  CheckCircle, 
  Link2, 
  BookOpen, 
  UserCheck, 
  Calendar, 
  MoreHorizontal, 
  CheckCircle2, 
  AlertCircle, 
  RotateCcw,
  ExternalLink,
  Award
} from 'lucide-react';

function formatDate(dateStr: string) {
  if (!dateStr) return 'Pending';
  return fmtIstDate(dateStr);
}

function formatTime(dateStr: string) {
  if (!dateStr) return '';
  return fmtIstTime(dateStr);
}

const PAGE_SIZE = 20;

type NextStepTone = 'todo' | 'waiting' | 'ready' | 'done' | 'alert';

const NEXT_STEP_TONE: Record<NextStepTone, string> = {
  todo: 'font-medium text-slate-800',
  waiting: 'text-amber-700',
  ready: 'text-teal-700',
  done: 'text-slate-400',
  alert: 'font-medium text-rose-700',
};

/**
 * What happens next for a demo, in words, for the list. The list only says it; the buttons for it are on the demo page.
 * "Overdue" marks an open demo whose start time has passed while it still waits for a step before the class.
 */
export function nextStepFor(
  demo: { status?: string; scheduledAt?: string | null },
  stage: string,
  hasTutor: boolean,
  nowMs: number | null,
): { text: string; tone: NextStepTone; overdue: boolean } {
  if (demo.status === 'CANCELLED' || stage === 'CANCELLED') return { text: 'Cancelled', tone: 'done', overdue: false };
  if (demo.status === 'COMPLETED' || stage === 'COMPLETED') return { text: 'Done: evaluation on the demo page', tone: 'done', overdue: false };
  if (demo.status === 'NO_SHOW' || stage === 'NOT_SHOW') return { text: 'Student did not join: reschedule', tone: 'alert', overdue: false };

  const started = nowMs !== null && Boolean(demo.scheduledAt) && new Date(demo.scheduledAt as string).getTime() <= nowMs;
  const before = (text: string, tone: NextStepTone) => ({ text, tone, overdue: started });

  switch (stage) {
    case 'VALID_DEMO':
      return before('Add the class preparation', 'todo');
    case 'PREPARATION':
      return before('Assign a tutor', 'todo');
    case 'RESCHEDULED':
      return hasTutor ? before('Share the link for the new time', 'todo') : before('Assign a tutor for the new time', 'todo');
    case 'TUTOR_ASSIGNED':
      return before('Add the meeting link', 'todo');
    case 'LINK_SHARED':
      return before('Waiting for the parent to be confirmed', 'waiting');
    case 'PARENT_CONFIRMATION':
      return started
        ? { text: 'Class time passed: complete or mark no-show', tone: 'alert', overdue: false }
        : { text: 'Ready: class at the booked time', tone: 'ready', overdue: false };
    default:
      return before('Open the demo', 'todo');
  }
}

export function OperationalStageBadge({ stage, isRescheduled }: { stage?: string; isRescheduled?: boolean }) {
  const stageConfig: Record<string, { label: string; className: string }> = {
    VALID_DEMO: { label: 'Valid Demo', className: 'bg-blue-50 text-blue-700 border-blue-200' },
    PREPARATION: { label: 'Preparation', className: 'bg-amber-50 text-amber-700 border-amber-200' },
    TUTOR_ASSIGNED: { label: 'Tutor Assigned', className: 'bg-purple-50 text-purple-700 border-purple-200' },
    LINK_SHARED: { label: 'Link Shared', className: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
    PARENT_CONFIRMATION: { label: 'Parent Confirmed', className: 'bg-teal-50 text-teal-700 border-teal-200' },
    COMPLETED: { label: 'Completed', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    NOT_SHOW: { label: 'No-Show', className: 'bg-rose-50 text-rose-700 border-rose-200' },
    CANCELLED: { label: 'Cancelled', className: 'bg-slate-100 text-slate-700 border-slate-200' },
    RESCHEDULED: { label: 'Rescheduled', className: 'bg-orange-50 text-orange-700 border-orange-200' },
  };

  const current = stageConfig[stage || 'VALID_DEMO'] || {
    label: stage || 'Valid Demo',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border ${current.className}`}>
        {current.label}
      </span>
      {isRescheduled && stage !== 'RESCHEDULED' && (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-orange-100 text-orange-800 border border-orange-200">
          Rescheduled
        </span>
      )}
    </div>
  );
}

export interface DemoListProps {
  view?: string;
}

export function DemoList({ view = 'all' }: DemoListProps) {
  const { hasPermission } = usePermissions();
  const { user, effectiveUser } = useAuth();
  const currentUserId = effectiveUser?.id || user?.id;
  // Preparation and the meeting link: demo staff, or the demo's own coordinator (as the API decides).
  const demoCompanyWide = isDemoCompanyWide(hasPermission, effectiveUser?.roles);

  const isSalesHead = hasPermission('demo.manage_team') || (effectiveUser?.roles?.includes('SALES_HEAD') ?? false);
  const isCeo = hasPermission('analytics.ceo.read') || (effectiveUser?.roles?.includes('CEO') ?? false);
  const canManageSales = Boolean(isCeo || isSalesHead || hasPermission('lead.manage_all') || hasPermission('demo.manage_all'));
  const canRecordMeetingLink = hasPermission('demo.manage_operations') || hasPermission('demo.assign_tutor') || hasPermission('demo.coordinate') || hasPermission('demo.manage_all');

  const [data, setData] = React.useState<any[]>([]);
  // Kept while the person moves between tabs.
  const [filters, setFilters] = React.useState(NO_DEMO_FILTERS);
  const shown = React.useMemo(() => applyDemoFilters(data, filters), [data, filters]);
  const [chosenPage, setPage] = usePage(`${view}|${JSON.stringify(filters)}`);
  const page = Math.min(chosenPage, lastPage(shown.length, PAGE_SIZE));
  const topRef = React.useRef<HTMLDivElement>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [actionLoadingId, setActionLoadingId] = React.useState<string | null>(null);

  // Modals state
  const [activeDemo, setActiveDemo] = React.useState<any>(null);
  const [modalState, setModalState] = React.useState<
    'none' | 'reschedule' | 'edit' | 'complete' | 'assign' | 'cancel' | 'noshow' | 'preparation' | 'meetingLink' | 'parentConfirm' | 'reassignCoord' | 'whatsappPreview'
  >('none');

  // Read the clock in the browser only, so the server and browser render the same list first.
  const [nowMs, setNowMs] = React.useState<number | null>(null);
  React.useEffect(() => {
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const loadDemos = React.useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await getDemos({ view: view === 'all' ? undefined : view });
      setData(res.data || res || []);
    } catch (err: any) {
      setError(err.message || 'Failed to load demos');
    } finally {
      setIsLoading(false);
    }
  }, [view]);

  React.useEffect(() => {
    loadDemos();
  }, [loadDemos]);

  const handleActionSuccess = () => {
    setModalState('none');
    setActiveDemo(null);
    loadDemos();
  };

  const handleWhatsAppOutreach = async (demo: any) => {
    const demoId = demo.booking?.id || demo.id;
    setActionLoadingId(demoId);
    try {
      const res = await recordWhatsAppOutreach(demoId);
      if (res.success && res.data?.whatsappUrl) {
        window.open(res.data.whatsappUrl, '_blank');
        loadDemos();
      } else {
        alert(res.error || 'Failed to generate WhatsApp outreach link');
      }
    } catch (err: any) {
      alert(err.message || 'Error triggering WhatsApp outreach');
    } finally {
      setActionLoadingId(null);
    }
  };

  const canReschedule = hasPermission('demo.reschedule') || hasPermission('demo.reschedule_own') || hasPermission('demo.manage_team') || hasPermission('demo.manage_all') || hasPermission('demo.manage_operations');
  const canEdit = hasPermission('demo.reschedule') || hasPermission('demo.manage_team') || hasPermission('demo.manage_all') || hasPermission('demo.manage_operations');
  const canCancel = hasPermission('demo.manage_all') || hasPermission('demo.manage_team') || hasPermission('demo.cancel_own') || hasPermission('demo.cancel') || hasPermission('demo.manage_operations');
  // The Sales Head follows the list and changes nothing in it; the API refuses it too.
  const viewOnly = isSalesHeadDemoViewer(effectiveUser?.roles);
  const canAssign = !viewOnly && (hasPermission('demo.assign_tutor') || hasPermission('demo.manage_team') || hasPermission('demo.manage_all') || hasPermission('demo.manage_operations'));
  const canComplete = hasPermission('demo.complete') || hasPermission('demo.manage_team') || hasPermission('demo.manage_all') || hasPermission('demo.manage_operations');
  const canMarkExceptions = hasPermission('demo.mark_exceptions') || hasPermission('demo.manage_team') || hasPermission('demo.manage_all') || hasPermission('demo.manage_operations');
  const canManageCoord = !viewOnly && (demoCompanyWide || hasPermission('demo.manage_all') || hasPermission('demo.manage_team') || hasPermission('demo.manage_operations') || hasPermission('demo.coordinate'));

  if (isLoading && data.length === 0) {
    return (
      <div className="p-6 space-y-4">
        {[1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-16 w-full rounded-lg" />
        ))}
      </div>
    );
  }

  if (error && data.length === 0) {
    return <ErrorState title="Error" description={error} />;
  }

  if (data.length === 0) {
    return (
      <EmptyState 
        title="No Demos Found"
        description={`There are no demos matching the selected criteria.`} 
      />
    );
  }

  return (
    <>
      <DemoListFilterBar demos={data} shown={shown.length} filters={filters} onChange={setFilters} />
      {shown.length === 0 && <EmptyState title="No Demos Found" description="No demo matches these filters." />}
      <div ref={topRef} className={shown.length === 0 ? 'hidden' : 'scroll-mt-4 overflow-x-auto'}>
        <table className="w-full text-left text-sm text-slate-600">
          <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
            <tr>
              <th className="px-6 py-3.5 font-medium">Student & Requirement</th>
              <th className="px-6 py-3.5 font-medium">Schedule</th>
              <th className="px-6 py-3.5 font-medium">Operational Stage</th>
              <th className="px-6 py-3.5 font-medium">Coordinator</th>
              <th className="px-6 py-3.5 font-medium">Tutor</th>
              <th className="px-6 py-3.5 font-medium text-right">Next step</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {shown.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((demo) => {
              const studentName = personName(demo.student?.firstName, demo.student?.lastName);
              const subjectName = demo.subject?.name || demo.booking?.sessions?.[0]?.subject?.name || 'Subject';
              const gradeName = demo.grade?.name || demo.booking?.sessions?.[0]?.grade?.name || '';
              const stage = demo.operationalStage || 'VALID_DEMO';
              const isTerminal = ['COMPLETED', 'CANCELLED'].includes(demo.status) || stage === 'COMPLETED' || stage === 'CANCELLED';
              const isNoShow = demo.status === 'NO_SHOW' || stage === 'NOT_SHOW';
              
              const coordinator = demo.coordinator || demo.booking?.coordinator;
              const coordinatorName = coordinator?.employee?.firstName 
                ? `${coordinator.employee.firstName} ${coordinator.employee.lastName || ''}`.trim()
                : coordinator?.email || null;

              const tutor = demo.tutor || demo.booking?.sessions?.[0]?.tutorAssignments?.[0]?.tutor;
              const tutorName = tutor?.employee?.firstName
                ? `${tutor.employee.firstName} ${tutor.employee.lastName || ''}`.trim()
                : tutor?.firstName
                ? `${tutor.firstName} ${tutor.lastName || ''}`.trim()
                : tutor?.email || null;


              return (
                <tr key={demo.id} className="hover:bg-slate-50/60 transition-colors">
                  {/* Student & Requirement */}
                  <td className="px-6 py-4">
                    <Link href={`/demos/${demo.id}`} className="font-semibold text-slate-900 hover:text-blue-600 transition-colors">
                      {studentName}
                    </Link>
                    <div className="text-slate-500 mt-0.5 text-xs flex items-center gap-1.5">
                      <span>{subjectName}</span>
                      {gradeName && <span>• {gradeName}</span>}
                      {demo.businessId && (
                        <span className="font-mono text-[10px] text-slate-400">({demo.businessId})</span>
                      )}
                    </div>
                  </td>

                  {/* Schedule */}
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="text-slate-900 font-medium">{formatDate(demo.scheduledAt)}</div>
                    <div className="text-slate-500 mt-0.5 text-xs">{formatTime(demo.scheduledAt)}</div>
                  </td>

                  {/* Operational Stage */}
                  <td className="px-6 py-4 whitespace-nowrap">
                    <OperationalStageBadge stage={stage} isRescheduled={demo.isRescheduled} />
                    {demo.parentConfirmedAt ? (
                      <div 
                        className="text-[11px] text-teal-600 font-medium mt-1 flex items-center gap-1"
                        title={demo.parentConfirmedByUser ? `Confirmed by ${demo.parentConfirmedByUser.employee?.firstName || demo.parentConfirmedByUser.email} on ${formatDate(demo.parentConfirmedAt)}` : undefined}
                      >
                        <CheckCircle className="w-3 h-3" /> Parent Confirmed
                      </div>
                    ) : parentReplyText(demo) && !isTerminal && !isNoShow ? (
                      <div className="text-[11px] text-amber-700 font-medium mt-1 flex items-center gap-1" title={demo.parentReplyNote || undefined}>
                        <AlertCircle className="w-3 h-3" /> Parent: {parentReplyText(demo)}
                      </div>
                    ) : (stage === 'LINK_SHARED' || stage === 'TUTOR_ASSIGNED') ? (
                      <div className="text-[11px] text-amber-600 font-medium mt-1 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" /> Awaiting Confirmation
                      </div>
                    ) : null}
                  </td>

                  {/* Coordinator */}
                  <td className="px-6 py-4 whitespace-nowrap">
                    {coordinatorName ? (
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-900 text-xs font-medium">{coordinatorName}</span>
                        {canManageCoord && (
                          <button
                            onClick={() => { setActiveDemo(demo); setModalState('reassignCoord'); }}
                            title="Reassign coordinator"
                            className="text-slate-400 hover:text-blue-600 text-[10px] underline"
                          >
                            Change
                          </button>
                        )}
                      </div>
                    ) : !canManageCoord ? (
                      <span className="text-xs text-slate-500">Not assigned yet</span>
                    ) : (
                      <button
                        onClick={() => { setActiveDemo(demo); setModalState('reassignCoord'); }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100"
                      >
                        <UserCheck className="w-3 h-3" />
                        <span>Assign</span>
                      </button>
                    )}
                  </td>

                  {/* Tutor */}
                  <td className="px-6 py-4 whitespace-nowrap">
                    {tutorName ? (
                      <span className="inline-flex items-center gap-2">
                        <span className="text-slate-900 text-xs font-medium">{tutorName}</span>
                        {canAssign && !isTerminal && !isNoShow && (
                          <button
                            type="button"
                            onClick={() => { setActiveDemo(demo); setModalState('assign'); }}
                            className="text-xs font-medium text-purple-700 underline-offset-2 hover:underline"
                            aria-label={`Change the tutor (${tutorName})`}
                          >
                            Change
                          </button>
                        )}
                      </span>
                    ) : canAssign ? (
                      <button
                        onClick={() => { setActiveDemo(demo); setModalState('assign'); }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-purple-50 text-purple-700 border border-purple-200 hover:bg-purple-100"
                      >
                        <span>Assign Tutor</span>
                      </button>
                    ) : (
                      <span className="text-xs text-slate-500">Not assigned yet</span>
                    )}
                  </td>

                  {/* Next step: what happens next for this demo, in words. Actions live on the demo page. */}
                  <td className="px-6 py-4">
                    <div className="flex items-center justify-end gap-3 text-xs">
                      {(() => {
                        const next = nextStepFor(demo, stage, Boolean(tutorName), nowMs);
                        return (
                          <span className={`text-right ${NEXT_STEP_TONE[next.tone]}`}>
                            {next.overdue && <span className="mr-1 font-semibold text-rose-700">Overdue ·</span>}
                            {next.text}
                          </span>
                        );
                      })()}
                      <Link
                        href={`/demos/${demo.id}`}
                        className="text-blue-600 hover:text-blue-800 font-medium hover:underline shrink-0"
                      >
                        View
                      </Link>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pagination page={page} pageSize={PAGE_SIZE} total={shown.length} onChange={setPage} noun="demos" topRef={topRef} className="border-t border-slate-100 p-4" />

      {activeDemo && (
        <>
          <PreparationModal 
            isOpen={modalState === 'preparation'}
            onClose={() => setModalState('none')}
            demo={activeDemo}
            onSuccess={handleActionSuccess}
          />
          <MeetingLinkModal
            isOpen={modalState === 'meetingLink'}
            onClose={() => setModalState('none')}
            demo={activeDemo}
            onSuccess={handleActionSuccess}
          />
          <ParentStatusModal
            isOpen={modalState === 'parentConfirm'}
            onClose={() => setModalState('none')}
            demo={activeDemo}
            onSuccess={handleActionSuccess}
          />
          <WhatsAppPreviewModal
            isOpen={modalState === 'whatsappPreview'}
            onClose={() => { setModalState('none'); setActiveDemo(null); }}
            demo={activeDemo}
            onSuccess={handleActionSuccess}
          />
          <ReassignCoordinatorModal
            isOpen={modalState === 'reassignCoord'}
            onClose={() => setModalState('none')}
            demo={activeDemo}
            onSuccess={handleActionSuccess}
          />
          <RescheduleDemoModal 
            isOpen={modalState === 'reschedule'} 
            onClose={() => setModalState('none')} 
            demo={activeDemo} 
            onSuccess={handleActionSuccess} 
          />
          <EditDemoModal
            isOpen={modalState === 'edit'}
            onClose={() => setModalState('none')}
            demo={activeDemo}
            lead={activeDemo.student?.lead || activeDemo.booking?.lead}
            onSuccess={handleActionSuccess}
          />
          <CompleteDemoModal 
            isOpen={modalState === 'complete'} 
            onClose={() => setModalState('none')} 
            demo={activeDemo} 
            onSuccess={handleActionSuccess} 
          />
          <AssignTutorModal 
            isOpen={modalState === 'assign'} 
            onClose={() => setModalState('none')} 
            demo={activeDemo} 
            onSuccess={handleActionSuccess} 
          />
          <CancelDemoModal 
            isOpen={modalState === 'cancel'} 
            onClose={() => setModalState('none')} 
            demo={activeDemo} 
            onSuccess={handleActionSuccess} 
          />
          <NoShowDemoModal 
            isOpen={modalState === 'noshow'} 
            onClose={() => setModalState('none')} 
            demo={activeDemo} 
            onSuccess={handleActionSuccess} 
          />
        </>
      )}
    </>
  );
}
