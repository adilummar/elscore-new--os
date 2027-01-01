'use client';

import { fmtIstDate, fmtIstTime } from '@/lib/time';
import * as React from 'react';
import Link from 'next/link';
import { getDemos, recordWhatsAppOutreach } from '../actions';
import { usePermissions, useAuth } from '@/components/providers/AuthProvider';
import { canRunDemoOperations, canUpdateParentStatus, hasDemoStarted, isDemoCompanyWide, isSalesHeadDemoViewer, personName } from '@/lib/demo/demo-access';
import { PARENT_STATUS_BUTTON, parentReplyText } from '@/lib/demo/parent-reply';
import { applyDemoFilters, NO_DEMO_FILTERS } from '@/lib/demo/demo-list-filter';
import { demoCount, groupDemos } from '@/lib/demo/group-demos';
import { DemoListFilterBar } from './DemoListFilterBar';
import { Pagination } from '@/components/ui/Pagination';
import { lastPage, usePage } from '@/lib/pagination';
import { Skeleton } from '@/components/ui/Skeleton';
import { ROW_BUTTON, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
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
import { showError, showProblem } from '@/lib/errors/notify';
import { plainError } from '@/lib/errors/plain-error';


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
    case 'PARENT_CONFIRMATION':
      if (started) return { text: 'Class time passed: complete or mark no-show', tone: 'alert', overdue: false };
      return stage === 'LINK_SHARED'
        ? before('Waiting for the parent to be confirmed', 'waiting')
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

const STAGE_LABEL: Record<string, { label: string; dot: string }> = {
  VALID_DEMO: { label: 'Valid demo', dot: 'bg-blue-500' },
  PREPARATION: { label: 'Preparation', dot: 'bg-amber-500' },
  TUTOR_ASSIGNED: { label: 'Tutor assigned', dot: 'bg-purple-500' },
  LINK_SHARED: { label: 'Link shared', dot: 'bg-indigo-500' },
  PARENT_CONFIRMATION: { label: 'Parent confirmed', dot: 'bg-teal-500' },
  COMPLETED: { label: 'Completed', dot: 'bg-emerald-500' },
  NOT_SHOW: { label: 'No-show', dot: 'bg-rose-500' },
  CANCELLED: { label: 'Cancelled', dot: 'bg-slate-400' },
  RESCHEDULED: { label: 'Rescheduled', dot: 'bg-orange-500' },
};

/** The stage in the list: one quiet label with a coloured dot. */
function StageLabel({ stage }: { stage: string }) {
  const { label, dot } = STAGE_LABEL[stage] ?? { label: stage, dot: 'bg-slate-400' };
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-800">
      <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {label}
    </span>
  );
}

/** A coordinator or tutor in the list, with the one action the person may take. */
function PersonCell({ name, role, canChange, canAssign, onPick }: { name: string | null; role: 'coordinator' | 'tutor'; canChange: boolean; canAssign: boolean; onPick: () => void }) {
  if (!name) {
    return canAssign
      ? <button type="button" onClick={onPick} aria-label={`Assign a ${role}`} className={ROW_BUTTON}>Assign</button>
      : <span className="text-slate-500">Not assigned yet</span>;
  }
  return (
    <>
      <div>{name}</div>
      {canChange && (
        <button type="button" onClick={onPick} aria-label={`Change the ${role} (${name})`} className="text-xs font-medium text-brand-700 hover:underline">
          Change
        </button>
      )}
    </>
  );
}

export interface DemoListProps {
  view?: string;
  /** The stage a link asked for; empty when the link names none. */
  linkStage?: string;
}

export function DemoList({ view = 'all', linkStage = '' }: DemoListProps) {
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
  const [filters, setFilters] = React.useState({ ...NO_DEMO_FILTERS, stage: linkStage });
  React.useEffect(() => setFilters((f) => ({ ...f, stage: linkStage })), [linkStage]);
  const shown = React.useMemo(() => applyDemoFilters(data, filters), [data, filters]);
  const [chosenPage, setPage] = usePage(`${view}|${JSON.stringify(filters)}`);
  // A student's demos stay together, also over pages, so a page is counted in students (owner request 2027-01-01).
  const groups = React.useMemo(() => groupDemos(shown, (d: any) => d.student?.id || d.studentId || d.id), [shown]);
  const page = Math.min(chosenPage, lastPage(groups.length, PAGE_SIZE));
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
      setError(plainError(err, 'Could not load demos.'));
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
        showProblem(res.error || 'Could not make the WhatsApp message.');
      }
    } catch (err: any) {
      showError(err, 'Could not open WhatsApp.');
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
      />
    );
  }

  return (
    <>
      <DemoListFilterBar demos={data} shown={shown.length} filters={filters} onChange={setFilters} />
      {shown.length === 0 && <EmptyState title="No Demos Found" />}
      <div ref={topRef} className={shown.length === 0 ? 'hidden' : 'scroll-mt-4'}>
        <Table look="clean">
          <TableHeader>
            <TableRow>
              <TableHead>Student</TableHead>
              <TableHead>Class time</TableHead>
              <TableHead>Stage</TableHead>
              <TableHead>Coordinator</TableHead>
              <TableHead>Tutor</TableHead>
              <TableHead>Next step</TableHead>
              <TableHead pinned><span className="sr-only">Open</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).flatMap((group) => group.demos.map((demo, place) => {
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
                <TableRow key={demo.id}>
                  <TableCell className="min-w-[11rem]">
                    {place === 0 ? (
                      <div>
                        <Link href={`/demos/${demo.id}`} className="font-medium text-slate-900 hover:underline">{studentName}</Link>
                        {group.demos.length > 1 && <span className="ml-2 whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{demoCount(group.demos.length)}</span>}
                      </div>
                    ) : <span className="sr-only">{studentName}</span>}
                    <div className={group.demos.length > 1 ? 'mt-1 border-l-2 border-slate-300 pl-2.5' : undefined}>
                      <div className="text-xs text-slate-600">{[subjectName, gradeName].filter(Boolean).join(' · ')}</div>
                      {demo.businessId && <div className="text-xs text-slate-500">{demo.businessId}</div>}
                    </div>
                  </TableCell>

                  <TableCell className="whitespace-nowrap">
                    <div>{formatDate(demo.scheduledAt)}</div>
                    <div className="text-xs text-slate-600">{formatTime(demo.scheduledAt)}</div>
                  </TableCell>

                  <TableCell className="whitespace-nowrap">
                    <StageLabel stage={stage} />
                    {demo.isRescheduled && stage !== 'RESCHEDULED' && <div className="mt-1 text-xs text-slate-600">Rescheduled</div>}
                    {demo.parentConfirmedAt && stage !== 'PARENT_CONFIRMATION' && (
                      <div
                        className="mt-1 text-xs text-slate-600"
                        title={demo.parentConfirmedByUser ? `Confirmed by ${demo.parentConfirmedByUser.employee?.firstName || demo.parentConfirmedByUser.email} on ${formatDate(demo.parentConfirmedAt)}` : undefined}
                      >
                        Parent confirmed
                      </div>
                    )}
                    {!demo.parentConfirmedAt && parentReplyText(demo) && !isTerminal && !isNoShow && (
                      <div className="mt-1 text-xs text-amber-700" title={demo.parentReplyNote || undefined}>
                        Parent: {parentReplyText(demo)}
                      </div>
                    )}
                    {!isTerminal && !isNoShow && canUpdateParentStatus(hasPermission, effectiveUser?.roles, { ownerId: (demo.student?.lead || demo.booking?.lead)?.assignedToUserId, bookedById: demo.bookedByUserId || demo.booking?.bookedByUserId }, currentUserId) && (
                      <div className="mt-1.5">
                        <button type="button" onClick={() => { setActiveDemo(demo); setModalState('parentConfirm'); }} aria-label={`${PARENT_STATUS_BUTTON} for ${studentName}`} className={ROW_BUTTON}>
                          {PARENT_STATUS_BUTTON}
                        </button>
                      </div>
                    )}
                  </TableCell>

                  <TableCell className="min-w-[8.5rem]">
                    <PersonCell
                      name={coordinatorName}
                      canChange={canManageCoord}
                      canAssign={canManageCoord}
                      role="coordinator"
                      onPick={() => { setActiveDemo(demo); setModalState('reassignCoord'); }}
                    />
                  </TableCell>

                  <TableCell>
                    <PersonCell
                      name={tutorName}
                      canChange={canAssign && !isTerminal && !isNoShow}
                      canAssign={canAssign}
                      role="tutor"
                      onPick={() => { setActiveDemo(demo); setModalState('assign'); }}
                    />
                  </TableCell>

                  {/* Next step: what happens next for this demo, in words. Actions live on the demo page. */}
                  <TableCell>
                    {(() => {
                      const next = nextStepFor(demo, stage, Boolean(tutorName), nowMs);
                      return (
                        <span className={next.tone === 'alert' ? 'text-rose-700' : next.tone === 'done' ? 'text-slate-500' : 'text-slate-800'}>
                          {next.overdue && <span className="mr-1 font-medium text-rose-700">Overdue ·</span>}
                          {/* The stage already says it is cancelled. */}
                          {next.text === 'Cancelled' ? 'None' : next.text}
                        </span>
                      );
                    })()}
                  </TableCell>

                  <TableCell pinned>
                    <Link href={`/demos/${demo.id}`} aria-label={`View the ${subjectName} demo of ${studentName}`} className={ROW_BUTTON}>
                      View
                    </Link>
                  </TableCell>
                </TableRow>
              );
            }))}
          </TableBody>
        </Table>
      </div>
      <Pagination page={page} pageSize={PAGE_SIZE} total={groups.length} onChange={setPage} noun="students" topRef={topRef} className="border-t border-slate-100 p-4" />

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
