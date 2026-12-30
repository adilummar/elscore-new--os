/**
 * A demo's history as short lines: what happened, who did it, when. One step is stored in up to three places (the stage
 * history, the link or reschedule history, and the audit log), so records of the same step at the same moment become one line.
 */
export interface HistoryLine {
  id: string;
  title: string;
  /** The person's name, or null when it was not recorded. Never an id. */
  by: string | null;
  at: string;
  /** Only a reason someone typed, never system wording. */
  note: string | null;
}

const STAGES: Record<string, string> = {
  VALID_DEMO: 'Demo booked',
  PREPARATION: 'Class guidelines saved',
  TUTOR_ASSIGNED: 'Tutor assigned',
  LINK_SHARED: 'Meeting link added',
  PARENT_CONFIRMATION: 'Parent confirmed',
  COMPLETED: 'Demo completed',
  NOT_SHOW: 'No-show',
  RESCHEDULED: 'Rescheduled',
  CANCELLED: 'Cancelled',
};
const ACTIONS: Record<string, string> = {
  DEMO_BOOKED: 'Demo booked',
  DEMO_PREPARATION_SAVED: 'Class guidelines saved',
  DEMO_TUTOR_ASSIGNED: 'Tutor assigned',
  DEMO_TUTOR_REASSIGNED: 'Tutor changed',
  DEMO_MEETING_LINK_RECORDED: 'Meeting link added',
  DEMO_WHATSAPP_SHARED: 'WhatsApp message opened',
  DEMO_PARENT_CONFIRMED: 'Parent confirmed',
  DEMO_PARENT_NO_ANSWER: 'Parent did not answer',
  DEMO_PARENT_NEW_TIME: 'Parent wants another time',
  DEMO_PARENT_NOT_COMING: 'Parent is not coming',
  DEMO_COORDINATOR_REASSIGNED: 'Coordinator changed',
  DEMO_FEEDBACK_SUBMITTED: 'Demo completed',
  DEMO_REPORT_EDITED: 'Demo report edited',
  DEMO_RESCHEDULED: 'Rescheduled',
  DEMO_EDITED: 'Student or subject changed',
  DEMO_CANCELLED: 'Cancelled',
};
const STATUSES: Record<string, string> = { COMPLETED: 'Demo completed', NO_SHOW: 'No-show', CANCELLED: 'Cancelled' };
/** The steps where the stored reason is what a person typed. */
const WITH_REASON = new Set(['Rescheduled', 'Cancelled', 'No-show', 'Tutor changed', 'Parent did not answer', 'Parent wants another time', 'Parent is not coming']);
const SAME_MOMENT_MS = 5000;

/** "DEMO_NOTE_ADDED" as "Demo note added", for an action without its own wording. */
const plain = (code: string) => {
  const words = code.replace(/_/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

function nameOf(user: any): string | null {
  if (!user) return null;
  return [user.employee?.firstName, user.employee?.lastName].filter(Boolean).join(' ').trim() || user.email || null;
}

export function demoHistory(demo: any): HistoryLine[] {
  const lines: HistoryLine[] = [];
  const add = (id: string, title: string, by: string | null, at: string | undefined, reason?: string | null) => {
    if (at) lines.push({ id, title, by, at, note: WITH_REASON.has(title) ? reason?.trim() || null : null });
  };
  for (const a of demo.auditLogs ?? []) {
    const action: string = a.action ?? '';
    const title = action === 'DEMO_STATUS_CHANGED' ? STATUSES[a.newValue?.status] ?? 'Status changed' : ACTIONS[action] ?? plain(action || 'Updated');
    add(`a-${a.id}`, title, nameOf(a.actor), a.createdAt ?? a.timestamp, a.reason);
  }
  for (const s of demo.stageHistory ?? demo.booking?.stageHistory ?? []) add(`s-${s.id}`, STAGES[s.newStage] ?? plain(String(s.newStage)), nameOf(s.changedByUser), s.changedAt, s.reason);
  for (const l of demo.meetingLinkHistory ?? demo.booking?.meetingLinkHistory ?? []) add(`l-${l.id}`, 'Meeting link added', nameOf(l.sharedByUser), l.createdAt);
  for (const r of demo.booking?.rescheduleHistory ?? demo.rescheduleHistory ?? []) add(`r-${r.id}`, 'Rescheduled', null, r.rescheduledAt, r.reason);

  const time = (l: HistoryLine) => new Date(l.at).getTime();
  const out: HistoryLine[] = [];
  for (const line of lines.sort((a, b) => time(b) - time(a))) {
    const same = out.find((o) => o.title === line.title && Math.abs(time(o) - time(line)) <= SAME_MOMENT_MS);
    if (same) {
      same.by ??= line.by;
      same.note ??= line.note;
    } else out.push({ ...line });
  }
  return out;
}
