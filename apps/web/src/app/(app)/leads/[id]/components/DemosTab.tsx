"use client";

import { fmtIstTime, fmtIstTimeRange, fmtIstDate } from '@/lib/time';
import * as React from 'react';
import Link from 'next/link';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Stars } from '@/components/ui/StarRating';
import { usePermissions, useAuth } from '@/components/providers/AuthProvider';
import { canOpenDemo, canUpdateParentStatus, isDemoTeamFor, isSalesHeadDemoViewer } from '@/lib/demo/demo-access';
import { demoTutorName } from '@/lib/demo/student-demo-view';
import { canBookDemoForLead, DEMO_BOOKABLE_LEAD_STATUS_TEXT } from '@/lib/demo/booking-rules';
import { ROW_BUTTON, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { demoCount, groupDemos } from '@/lib/demo/group-demos';
import { Calendar, Video, Plus, ChevronDown } from 'lucide-react';

import { RescheduleDemoModal } from '../../../demos/components/RescheduleDemoModal';
import { CancelDemoModal } from '../../../demos/components/CancelDemoModal';
import { EditDemoModal } from '../../../demos/components/EditDemoModal';
import { WhatsAppPreviewModal } from '../../../demos/components/WhatsAppPreviewModal';
import { ParentStatusModal } from '../../../demos/components/ParentStatusModal';
import { PARENT_STATUS_BUTTON, parentReplyText } from '@/lib/demo/parent-reply';
import { OperationalStageBadge } from '../../../demos/components/DemoList';
import { plainWords } from '@/lib/plain-words';

const fullName = (person: any) => [person?.employee?.firstName, person?.employee?.lastName].filter(Boolean).join(' ') || person?.email || '';

/** On a phone each demo is a small block instead of a row wider than the screen. */
const STACK_ON_PHONE = 'max-sm:block max-sm:[&_thead]:hidden max-sm:[&_tbody]:block max-sm:[&_tr]:flex max-sm:[&_tr]:flex-wrap max-sm:[&_tr]:py-2 max-sm:[&_td]:w-auto max-sm:[&_td]:py-1';

/** The tutors on a demo now, by name; empty when none is assigned. */
function tutorsOf(sessions: any[]): string {
  const names = sessions.map((s) => fullName((s.tutorAssignments || []).find((ta: any) => ta.status === 'ACTIVE')?.tutor)).filter(Boolean);
  return Array.from(new Set(names)).join(', ');
}

export function DemosTab({
  lead,
  onUpdate,
  onBookDemo,
}: {
  lead: any;
  onUpdate?: () => void;
  onBookDemo?: () => void;
}) {
  const { hasPermission } = usePermissions();
  const { user, effectiveUser } = useAuth();
  const currentUserId = effectiveUser?.id || user?.id;

  // The Sales Head sees the demos here but changes none of them; the API refuses it too.
  const viewOnly = isSalesHeadDemoViewer(effectiveUser?.roles);

  const leadOwnerId = lead?.assignedToUserId;
  const isSalesHead = hasPermission('demo.manage_team') || (effectiveUser?.roles?.includes('SALES_HEAD') ?? false);
  const isCeo = hasPermission('analytics.ceo.read') || (effectiveUser?.roles?.includes('CEO') ?? false);
  const canManageSales = Boolean(isCeo || isSalesHead || hasPermission('lead.manage_all') || hasPermission('demo.manage_all'));

  const [activeDemo, setActiveDemo] = React.useState<any>(null);
  const [modalState, setModalState] = React.useState<
    'none' | 'reschedule' | 'cancel' | 'edit' | 'whatsappPreview' | 'parentConfirm'
  >('none');

  // The demo whose details are open.
  const [openId, setOpenId] = React.useState<string | null>(null);

  // Collect all bookings from lead and students, deduping by id
  const bookingMap = new Map<string, any>();
  if (Array.isArray(lead?.demoBookings)) {
    for (const b of lead.demoBookings) {
      bookingMap.set(b.id, b);
    }
  }
  for (const s of lead?.students || []) {
    if (Array.isArray(s.demoBookings)) {
      for (const b of s.demoBookings) {
        if (!bookingMap.has(b.id)) {
          bookingMap.set(b.id, { ...b, student: b.student || s });
        }
      }
    }
  }

  // Linked legacy IDs from bookings
  const linkedLegacyDemoIds = new Set<string>();
  for (const b of bookingMap.values()) {
    if (b.legacyDemoId) {
      linkedLegacyDemoIds.add(b.legacyDemoId);
    }
  }

  // Unlinked legacy demos
  const legacyDemos = (lead?.students || []).flatMap((s: any) =>
    (s.demos || [])
      .filter((d: any) => !linkedLegacyDemoIds.has(d.id))
      .map((d: any) => ({
        id: d.id,
        isBooking: false,
        businessId: d.businessId || d.id,
        studentKey: s.id,
        title: d.requirement?.subject?.name || d.subject?.name || 'Subject',
        grade: d.requirement?.grade?.name || d.grade?.name,
        status: d.status,
        stage: d.operationalStage || (d.status === 'COMPLETED' ? 'COMPLETED' : 'VALID_DEMO'),
        isRescheduled: d.isRescheduled || false,
        parentConfirmedAt: d.parentConfirmedAt,
        parentConfirmedByUser: d.parentConfirmedByUser,
        bookedByUserId: d.bookedByUserId,
        meetingLink: d.meetingLink,
        whatsappOpenedAt: d.whatsappOpenedAt,
        studentName: `${s.firstName || ''} ${s.lastName || ''}`.trim(),
        scheduledAt: d.scheduledAt,
        totalDurationMin: d.durationMinutes || 60,
        tutorName: d.tutor
          ? `${d.tutor.employee?.firstName || ''} ${d.tutor.employee?.lastName || ''}`.trim() || d.tutor.email
          : d.assignedTutor
          ? `${d.assignedTutor.firstName || ''} ${d.assignedTutor.lastName || ''}`.trim()
          : undefined,
        remarks: d.outcomeRemarks,
        feedbackRecord: d.feedback ? { rating: d.feedback.rating, comments: d.feedback.comments } : undefined,
        rawItem: d,
      }))
  );

  // Formatted booking items
  const bookingItems = Array.from(bookingMap.values()).map((b: any) => {
    const student = b.student || (lead?.students || []).find((s: any) => s.id === b.studentId);
    const sessions = (b.sessions || []).slice().sort((x: any, y: any) => (x.sessionOrder ?? 1) - (y.sessionOrder ?? 1));
    const firstSession = sessions[0];
    const scheduledAt = firstSession?.scheduledStart || b.scheduledDate;

    let title = 'Demo';
    const grade = sessions[0]?.grade?.name || sessions[0]?.requirement?.grade?.name;
    if (sessions.length === 1) {
      const s = sessions[0];
      title = s.subject?.name || s.requirement?.subject?.name || 'Subject';
    } else if (sessions.length > 1) {
      const subjects = sessions.map((s: any) => s.subject?.name || 'Subject').join(', ');
      title = subjects;
    }

    const coord = b.coordinator;
    const coordinatorName = coord
      ? `${coord.employee?.firstName || ''} ${coord.employee?.lastName || ''}`.trim() || coord.email
      : undefined;

    return {
      id: b.id,
      isBooking: true,
      legacyDemoId: b.legacyDemoId,
      businessId: b.businessId,
      studentKey: b.studentId || student?.id || 'student',
      title,
      grade,
      status: b.status,
      stage: b.operationalStage || b.stage || 'VALID_DEMO',
      isRescheduled: b.isRescheduled || false,
      parentConfirmedAt: b.parentConfirmedAt,
      parentConfirmedByUser: b.parentConfirmedByUser,
      bookedByUserId: b.bookedByUserId,
      meetingLink: b.meetingLink,
      whatsappOpenedAt: b.whatsappOpenedAt,
      studentName: student ? `${student.firstName || ''} ${student.lastName || ''}`.trim() : 'Student',
      scheduledAt,
      totalDurationMin: b.totalDurationMin || (sessions.length ? sessions.reduce((acc: number, s: any) => acc + (s.durationMinutes || 0), 0) : 60),
      sessions,
      coordinatorId: b.coordinatorId,
      coordinatorName,
      tutorName: tutorsOf(sessions) || demoTutorName(sessions, (lead?.students || []).flatMap((s: any) => s.demos || []).find((d: any) => d.id === b.legacyDemoId)?.tutor) || undefined,
      remarks: b.cancelReason,
      feedbackRecord: b.feedbackRecord,
      rawItem: b,
    };
  });

  const allDemos = [...bookingItems, ...legacyDemos].sort(
    (a, b) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime()
  );

  const handleActionSuccess = () => {
    setModalState('none');
    setActiveDemo(null);
    if (onUpdate) onUpdate();
  };

  const handleOpenAction = (item: any, action: 'reschedule' | 'cancel' | 'edit' | 'whatsappPreview' | 'parentConfirm') => {
    const modalPayload = {
      id: item.legacyDemoId || item.id,
      booking: item.isBooking ? item.rawItem : undefined,
      scheduledAt: item.scheduledAt,
      durationMinutes: item.totalDurationMin,
      lead,
      ...item.rawItem,
    };
    setActiveDemo(modalPayload);
    setModalState(action);
  };

  // Each child's demos together, the children in the order of the lead.
  const childOrder = (lead?.students || []).map((s: any) => s.id);
  const placeOf = (key: string) => (childOrder.includes(key) ? childOrder.indexOf(key) : childOrder.length);
  const groups = groupDemos<any>(allDemos, (d) => d.studentKey).sort((a, b) => placeOf(a.key) - placeOf(b.key));

  const renderDemo = (demo: any) => {
    const stage = demo.stage || 'VALID_DEMO';
    const isTerminal = ['COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(demo.status) || stage === 'COMPLETED' || stage === 'CANCELLED';
    const isLeadOwner = Boolean(currentUserId && leadOwnerId && currentUserId === leadOwnerId);
    const isBooker = Boolean(!leadOwnerId && currentUserId && demo.bookedByUserId && currentUserId === demo.bookedByUserId);
    const canShare = !viewOnly && !isTerminal && stage === 'LINK_SHARED' && Boolean(isLeadOwner || isBooker || canManageSales || isDemoTeamFor(effectiveUser?.roles, demo.coordinatorId, currentUserId));
    const canUpdateParent = demo.isBooking && !isTerminal && canUpdateParentStatus(hasPermission, effectiveUser?.roles, { ownerId: leadOwnerId, bookedById: demo.bookedByUserId }, currentUserId);
    const canMove = !viewOnly && !isTerminal && (hasPermission('demo.reschedule') || hasPermission('demo.reschedule_own') || hasPermission('demo.manage_team') || hasPermission('demo.manage_all'));
    const canCancel = !viewOnly && !isTerminal && (hasPermission('demo.manage_all') || hasPermission('demo.manage_team') || hasPermission('demo.cancel_own'));
    const reply = parentReplyText(demo.rawItem);
    const parentText = demo.parentConfirmedAt ? 'Confirmed' : isTerminal ? '' : reply || (stage === 'LINK_SHARED' ? (demo.whatsappOpenedAt ? 'Waiting for a reply' : 'Not asked yet') : '');
    const isOpen = openId === demo.id;
    const of = `${demo.title}, ${demo.studentName}`;

    return (
      <React.Fragment key={demo.id}>
        <TableRow>
          <TableCell className="min-w-[7rem]">
            <div className="font-medium text-slate-900">{demo.title}</div>
            {demo.grade && <div className="text-xs text-slate-600">{demo.grade}</div>}
            {demo.businessId && <div className="whitespace-nowrap text-xs text-slate-500">{demo.businessId}</div>}
          </TableCell>
          <TableCell className="whitespace-nowrap">
            <div>{fmtIstDate(demo.scheduledAt)}</div>
            <div className="text-xs text-slate-600">{fmtIstTime(demo.scheduledAt)}</div>
          </TableCell>
          <TableCell>{demo.tutorName || <span className="text-slate-500">{isTerminal ? 'None' : 'Not assigned yet'}</span>}</TableCell>
          <TableCell><OperationalStageBadge stage={stage} isRescheduled={demo.isRescheduled} /></TableCell>
          <TableCell>
            {parentText && <div className={demo.parentConfirmedAt ? 'text-teal-700' : 'text-amber-700'}>{parentText}</div>}
            {(canShare || canUpdateParent) && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {canShare && <button type="button" onClick={() => handleOpenAction(demo, 'whatsappPreview')} aria-label={`WhatsApp message for ${of}`} className={ROW_BUTTON}>WhatsApp</button>}
                {canUpdateParent && <button type="button" onClick={() => handleOpenAction(demo, 'parentConfirm')} aria-label={`${PARENT_STATUS_BUTTON} for ${of}`} className={ROW_BUTTON}>{PARENT_STATUS_BUTTON}</button>}
              </div>
            )}
          </TableCell>
          <TableCell pinned>
            <button type="button" onClick={() => setOpenId(isOpen ? null : demo.id)} aria-expanded={isOpen} aria-label={`Details of ${of}`} className={ROW_BUTTON}>
              Details <ChevronDown aria-hidden="true" className={`ml-1 h-3.5 w-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>
          </TableCell>
        </TableRow>
        {isOpen && (
          <TableRow>
            <TableCell colSpan={6} className="max-sm:!w-full">
              <div className="space-y-3 rounded-lg bg-slate-50 p-3">
                <dl className="flex flex-wrap gap-x-8 gap-y-2">
                  {[
                    ['Length', `${demo.totalDurationMin} min`],
                    ['Demo coordinator', demo.coordinatorName || (demo.isBooking && !isTerminal ? 'Not assigned yet' : '')],
                    ['Parent confirmed', demo.parentConfirmedAt && [fmtIstDate(demo.parentConfirmedAt), demo.parentConfirmedByUser?.employee?.firstName && `by ${demo.parentConfirmedByUser.employee.firstName}`].filter(Boolean).join(' ')],
                    ['Parent note', !demo.parentConfirmedAt && reply && demo.rawItem.parentReplyNote],
                    ['Remarks', demo.remarks],
                  ].filter(([, value]) => value).map(([label, value]) => (
                    <div key={label} className="max-w-md">
                      <dt className="text-xs text-slate-600">{label}</dt>
                      <dd className="text-slate-900">{value}</dd>
                    </div>
                  ))}
                </dl>

                {demo.sessions?.length > 1 && (
                  <ul className="space-y-1">
                    {demo.sessions.map((s: any, i: number) => (
                      <li key={s.id || i}>
                        <span className="font-medium">{s.subject?.name || 'Subject'}</span>, {fmtIstTimeRange(s.scheduledStart, s.scheduledEnd)}, {tutorsOf([s]) || 'no tutor yet'}, {plainWords(s.status)}
                      </li>
                    ))}
                  </ul>
                )}

                {demo.status === 'COMPLETED' && demo.feedbackRecord && (
                  <div className="space-y-1">
                    <p className="flex items-center gap-2 font-medium text-slate-900">
                      Result {demo.feedbackRecord.rating && <Stars value={demo.feedbackRecord.rating} />}
                    </p>
                    {(demo.feedbackRecord.comments || demo.feedbackRecord.studentPerformance) && <p>{demo.feedbackRecord.comments || demo.feedbackRecord.studentPerformance}</p>}
                    {demo.feedbackRecord.strengths && <p><span className="font-medium">Strengths:</span> {demo.feedbackRecord.strengths}</p>}
                    {demo.feedbackRecord.weaknesses && <p><span className="font-medium">To improve:</span> {demo.feedbackRecord.weaknesses}</p>}
                    {demo.feedbackRecord.parentInterestLevel && <p><span className="font-medium">Parent interest:</span> {plainWords(demo.feedbackRecord.parentInterestLevel)}</p>}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {canOpenDemo(hasPermission, effectiveUser?.roles, { ownerId: leadOwnerId, coordinatorId: demo.coordinatorId, bookedById: demo.bookedByUserId }, currentUserId) && <Link href={`/demos/${demo.legacyDemoId || demo.id}`} className={ROW_BUTTON}>Open demo page</Link>}
                  {canMove && (
                    <>
                      <button type="button" onClick={() => handleOpenAction(demo, 'reschedule')} className={ROW_BUTTON}>Reschedule</button>
                      <button type="button" onClick={() => handleOpenAction(demo, 'edit')} className={ROW_BUTTON}>Edit</button>
                    </>
                  )}
                  {canCancel && <button type="button" onClick={() => handleOpenAction(demo, 'cancel')} className={`${ROW_BUTTON} text-red-700`}>Cancel demo</button>}
                </div>
              </div>
            </TableCell>
          </TableRow>
        )}
      </React.Fragment>
    );
  };

  if (allDemos.length === 0) {
    return (
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle>Demos</CardTitle>
          {onBookDemo && hasPermission('demo.book') && canBookDemoForLead(lead) && (
            <Button size="sm" onClick={onBookDemo} className="flex items-center gap-1.5">
              <Video className="w-4 h-4" />
              Book Demo
            </Button>
          )}
        </CardHeader>
        <CardContent>
          <div className="text-center py-10 px-4 bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
            <div className="w-12 h-12 bg-brand-50 text-brand-600 rounded-full flex items-center justify-center mx-auto mb-3">
              <Calendar className="w-6 h-6 text-brand-600" />
            </div>
            <p className="text-slate-800 font-semibold text-base mb-1">No demos scheduled for this lead</p>
            <p className="text-slate-500 text-sm max-w-sm mx-auto mb-5">
              {canBookDemoForLead(lead)
                ? 'Each subject gets its own demo.'
                : `Demos can be booked when the lead is ${DEMO_BOOKABLE_LEAD_STATUS_TEXT}.`}
            </p>
            {onBookDemo && hasPermission('demo.book') && canBookDemoForLead(lead) && (
              <Button onClick={onBookDemo} className="inline-flex items-center gap-2">
                <Video className="w-4 h-4" />
                Book Demo Now
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold">Demos</h3>
        {onBookDemo && hasPermission('demo.book') && canBookDemoForLead(lead) && (
          <Button size="sm" onClick={onBookDemo} variant="outline" className="flex items-center gap-1.5">
            <Plus className="w-4 h-4" />
            Book Another Demo
          </Button>
        )}
      </div>
      {groups.map((group) => (
        <section key={group.key} aria-label={`Demos of ${group.demos[0].studentName}`} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2.5">
            <h4 className="font-semibold text-slate-900">{group.demos[0].studentName}</h4>
            <span className="text-sm text-slate-600">{demoCount(group.demos.length)}</span>
          </div>
          <Table look="clean" className={STACK_ON_PHONE}>
            <TableHeader>
              <TableRow>
                <TableHead>Subject</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Tutor</TableHead>
                <TableHead>Stage</TableHead>
                <TableHead>Parent</TableHead>
                <TableHead pinned><span className="sr-only">Details</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>{group.demos.map(renderDemo)}</TableBody>
          </Table>
        </section>
      ))}

      {activeDemo && (
        <>
          <WhatsAppPreviewModal
            isOpen={modalState === 'whatsappPreview'}
            onClose={() => { setModalState('none'); setActiveDemo(null); }}
            demo={activeDemo}
            onSuccess={handleActionSuccess}
          />
          <ParentStatusModal
            isOpen={modalState === 'parentConfirm'}
            onClose={() => { setModalState('none'); setActiveDemo(null); }}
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
            lead={lead}
            onSuccess={handleActionSuccess} 
          />
          <CancelDemoModal 
            isOpen={modalState === 'cancel'} 
            onClose={() => setModalState('none')} 
            demo={activeDemo} 
            onSuccess={handleActionSuccess} 
          />
        </>
      )}
    </div>
  );
}
