import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  AckView, CATEGORY_CHOICES, categoriesFor, whoOf, COMMUNICATION_CHOICES, ComplaintDetail, ComplaintRow, ENTRY_LABELS, PRIORITY_CHOICES, SETTABLE_STATUS_CHOICES, SLA_CHOICES, STAGE_CHOICES, STATUS_CHOICES, ackText, complaintProblems, emptyComplaintDraft, emptyResolutionDraft,
  isoFromLocal, minutesText, payloadOfComplaint, payloadOfResolution, resolutionProblems,
} from './complaint-view';
import { ClockPanel, ComplaintCard, ComplaintDetailView, ComplaintForm, ResolveForm, Timeline } from './students/[id]/ComplaintsPanel';

const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const noop = () => undefined;
const render = (el: React.ReactElement) => renderToStaticMarkup(el);

const ack = (over: Partial<AckView> = {}): AckView => ({
  startedAt: '2026-11-10T04:30:00.000Z', dueAt: '2026-11-10T06:30:00.000Z', acknowledgedAt: null, firstResponseAt: null, state: 'WITHIN_SLA', stateLabel: 'Within SLA', metSla: null, overdueMinutes: 0, remainingMinutes: 90,
  target: { label: 'Acknowledge a parent complaint', targetMinutes: 120, mode: 'WORKING_HOURS' }, ...over,
});
const row = (over: Partial<ComplaintRow> = {}): ComplaintRow => ({
  id: 'c-1', number: 'CMP-1A2B3C4D', title: 'Tutor joins late', category: 'TUTOR', categoryLabel: 'Tutor', priority: 'HIGH', priorityLabel: 'High', activationId: 'act-1', studentName: 'Synthetic Student A', parentName: 'Parent A',
  status: 'NEW', statusLabel: 'New', stage: 'STARTED', stageLabel: 'Started', assignedToUserId: 'mentor-1', assignedToName: 'Mira Mentor', receivedAt: '2026-11-10T04:30:00.000Z', ack: ack(), resolutionMinutes: null, reopenCount: 0, ...over,
});
const detail = (over: Partial<ComplaintDetail> = {}): ComplaintDetail => ({
  ...row(), description: 'The tutor joined 20 minutes late twice.', channel: 'PHONE', channelLabel: 'Phone call', supportingNote: null, subjectName: 'English', tutorName: 'Meera Thomas', loggedAt: '2026-11-10T04:35:00.000Z', loggedByName: 'Mira Mentor',
  loggedByUserId: 'mentor-1', answeredBy: 'Mira Mentor or the Mentoring Head', acknowledged: null, resolution: null,
  entries: [{ kind: 'LOGGED', visibility: 'PARENT', text: 'Complaint recorded: Tutor joins late', at: '2026-11-10T04:35:00.000Z', by: 'Mira Mentor' }, { kind: 'INTERNAL_REMARK', visibility: 'INTERNAL', text: 'Staff only note', at: '2026-11-10T04:40:00.000Z', by: 'Mira Mentor' }],
  parentView: { stage: 'STARTED', stageLabel: 'Started', title: 'Tutor joins late', categoryLabel: 'Tutor', history: [{ kind: 'LOGGED', text: 'Complaint recorded: Tutor joins late', at: '2026-11-10T04:35:00.000Z', by: 'Mira Mentor' }], note: 'This is what the parent can be shown. Parents have no login, so you read or send it to them. Internal remarks and actions are never part of it.' },
  actions: { canHandle: true, canAcknowledge: true, canRespond: false, canAssign: true, canSetStatus: false, canResolve: false, canReopen: false, reopenProblem: null }, ...over,
});

describe('the complaint card', () => {
  it('shows the title, category, status, stage, parent, when it was made, who has it, and the acknowledgement clock', () => {
    const t = text(render(React.createElement(ComplaintCard, { c: row(), onOpen: noop })));
    for (const part of ['Tutor joins late', 'CMP-1A2B3C4D', 'Tutor', 'New', 'Started', 'Parent A', 'Mira Mentor', 'High', 'Acknowledgement: Within SLA', '1 h 30 min left', 'Not resolved yet']) expect(t).toContain(part);
  });

  it('shows the resolution time of a resolved complaint, apart from the acknowledgement', () => {
    const t = text(render(React.createElement(ComplaintCard, { c: row({ stage: 'RESOLVED', stageLabel: 'Resolved', status: 'RESOLVED', statusLabel: 'Resolved', resolutionMinutes: 210, ack: ack({ state: 'RESOLVED', stateLabel: 'Resolved', metSla: true }) }), onOpen: noop })));
    expect(t).toContain('Resolution time 3 h 30 min');
    expect(t).toContain('Answered within the target');
  });

  it('shows a breached clock plainly', () => {
    const t = text(render(React.createElement(ComplaintCard, { c: row({ ack: ack({ state: 'BREACHED', stateLabel: 'SLA breached', overdueMinutes: 45 }) }), onOpen: noop })));
    expect(t).toContain('Acknowledgement: SLA breached');
    expect(t).toContain('45 min past the target');
  });
});

describe('the clock words', () => {
  it('says a length of time plainly', () => {
    expect(minutesText(0)).toBe('under a minute');
    expect(minutesText(45)).toBe('45 min');
    expect(minutesText(90)).toBe('1 h 30 min');
    expect(minutesText(120)).toBe('2 h');
    expect(minutesText(1440)).toBe('1 day');
    expect(minutesText(2 * 1440 + 3 * 60 + 5)).toBe('2 days 3 h');
  });

  it('says whether the acknowledgement was on time, in working hours', () => {
    expect(ackText(ack({ state: 'RESOLVED', metSla: false, overdueMinutes: 60 }))).toBe('Answered late, 1 h over the target.');
    expect(ackText(ack({ state: 'RESOLVED', metSla: true }))).toBe('Answered within the target.');
    expect(ackText(ack())).toBe('1 h 30 min left.');
    expect(ackText(ack({ state: null, stateLabel: null, target: null }))).toBe('No response target is set.');
  });

  it('keeps the acknowledgement clock and the resolution time in two places, each in one line', () => {
    const t = text(render(React.createElement(ClockPanel, { c: detail() })));
    for (const part of ['Acknowledgement Due ', '1 h 30 min left.', 'Resolution time Not resolved yet']) expect(t).toContain(part);
    const clock = (over: Partial<AckView>, minutes: number | null = null) => text(render(React.createElement(ClockPanel, { c: detail({ ack: ack({ state: 'RESOLVED', firstResponseAt: '2026-11-10T05:00:00.000Z', ...over }), resolutionMinutes: minutes }) })));
    expect(clock({ metSla: true }, 1560)).toMatch(/On time, .*2026.*1 day 2 h after it was received/);
    expect(clock({ metSla: false, overdueMinutes: 60 })).toContain('Late by 1 h, ');
    // After a reopening the first answer is older than the new clock, so its time is not shown as if it were this one's.
    expect(clock({ metSla: true, startedAt: '2026-11-11T04:30:00.000Z' })).toContain('On time Resolution time');
  });
});

describe('logging a complaint', () => {
  const full = { ...emptyComplaintDraft('Parent A'), title: 'Tutor joins late', category: 'TUTOR', channel: 'PHONE', description: 'The tutor joined late.' };

  it('has every field of the specification and says what is missing', () => {
    const html = render(React.createElement(ComplaintForm, { draft: emptyComplaintDraft(), onChange: noop, onSubmit: noop, onCancel: noop }));
    const t = text(html);
    for (const part of ['Complaint title', 'Parent', 'Category', 'Priority', 'How the parent made it', 'When the parent made it', 'What the parent complained about', 'Supporting material, if any', 'working hours from the time the parent made the complaint']) expect(t).toContain(part);
    expect(t).toContain('Still needed: a title, the category, what the parent complained about, the name of the parent, how the parent made the complaint');
    expect(html).toMatch(/<button[^>]*\sdisabled=""[^>]*>[^<]*Log the complaint/);
    expect(html).toContain('Files are not stored here');
    for (const [, label] of CATEGORY_CHOICES) expect(t).toContain(label);
  });

  it('a tutor can complain about a parent: the form asks for the tutor and words the fields for the tutor', () => {
    const tutorDraft = { ...emptyComplaintDraft('Parent A'), raisedBy: 'TUTOR' as const, title: 'Last-minute cancellations', category: 'PARENT', channel: 'WHATSAPP', description: 'Classes are cancelled an hour before.' };
    const t = text(render(React.createElement(ComplaintForm, { draft: tutorDraft, tutors: [{ userId: 'tutor-1', name: 'Tia Tutor' }], onChange: noop, onSubmit: noop, onCancel: noop })));
    for (const part of ['Log a complaint from a tutor', 'Parent it is about', 'Tutor who complained', 'Tia Tutor', 'How the tutor made it', 'What the tutor complained about']) expect(t).toContain(part);
    expect(t).toContain('Still needed: the tutor who complained');
    expect(complaintProblems({ ...tutorDraft, tutorUserId: 'tutor-1' })).toEqual([]);
    expect(payloadOfComplaint({ ...tutorDraft, tutorUserId: 'tutor-1' })).toMatchObject({ raisedBy: 'TUTOR', tutorUserId: 'tutor-1', category: 'PARENT', parentName: 'Parent A' });
  });

  it('a mentor can raise a complaint of their own, with no channel, time or parent to fill in', () => {
    const draft = { ...emptyComplaintDraft(), raisedBy: 'MENTOR' as const, title: 'No reply', category: 'TUTOR', description: 'Messages are not answered.' };
    const t = text(render(React.createElement(ComplaintForm, { draft, onChange: noop, onSubmit: noop, onCancel: noop })));
    for (const part of ['A mentor', 'Raise a complaint as a mentor', 'Parent it is about, if any', 'What the complaint is about', 'This goes to the Mentoring Head', 'Raise the complaint']) expect(t).toContain(part);
    for (const part of ['How the', 'When the', 'Still needed']) expect(t).not.toContain(part);
    expect(payloadOfComplaint(draft)).toMatchObject({ raisedBy: 'MENTOR', channel: undefined, receivedAt: undefined });
    expect(complaintProblems({ ...draft, category: 'PARENT' })).toEqual(['the name of the parent it is about']);
    expect(categoriesFor('MENTOR')).toHaveLength(6);
    expect(whoOf('MENTOR')).toBe('mentor');
  });

  it('a parent complaint stays the default and may name the tutor it is about; the categories follow who complains', () => {
    expect(payloadOfComplaint(full)).toMatchObject({ raisedBy: 'PARENT', tutorUserId: undefined });
    expect(categoriesFor('PARENT').map((c) => c[1])).toEqual(['Tutor', 'Timetable', 'Payment', 'Learning or academic progress', 'Other']);
    expect(categoriesFor('TUTOR').map((c) => c[1])).toEqual(['Timetable', 'Parent', 'Other']);
    expect(whoOf(undefined)).toBe('parent');
    expect(whoOf('TUTOR')).toBe('tutor');
    const t = text(render(React.createElement(ComplaintForm, { draft: emptyComplaintDraft(), tutors: [{ userId: 'tutor-1', name: 'Tia Tutor' }], onChange: noop, onSubmit: noop, onCancel: noop })));
    expect(t).toContain('Tutor it is about, if any');
  });

  it('turns what is typed into a request, with the time left to the server when empty', () => {
    expect(complaintProblems(full)).toEqual([]);
    expect(payloadOfComplaint(full)).toMatchObject({ title: 'Tutor joins late', category: 'TUTOR', priority: 'NORMAL', channel: 'PHONE', parentName: 'Parent A', receivedAt: undefined });
    expect(isoFromLocal('')).toBeUndefined();
    expect(isoFromLocal('not a time')).toBeUndefined();
    expect(isoFromLocal('2026-11-10T10:00')).toMatch(/Z$/);
    expect(complaintProblems({ ...full, receivedAtLocal: 'later' })).toEqual(['a real date and time']);
  });

  it('has the categories, priorities and stages of the specification', () => {
    expect(CATEGORY_CHOICES.map((c) => c[1])).toEqual(['Tutor', 'Timetable', 'Payment', 'Learning or academic progress', 'Parent', 'Other']);
    expect(PRIORITY_CHOICES.map((c) => c[1])).toEqual(['Low', 'Normal', 'High', 'Urgent']);
    expect(STAGE_CHOICES.map((c) => c[1])).toEqual(['Started', 'Ongoing', 'Resolved']);
    expect(STATUS_CHOICES.map((c) => c[1])).toEqual(['New', 'Acknowledged', 'Assigned', 'In progress', 'Waiting for parent', 'Waiting for tutor', 'Resolved', 'Reopened']);
    expect(SLA_CHOICES.map((c) => c[1])).toEqual(['Within SLA', 'Approaching SLA', 'SLA breached', 'Acknowledged']);
  });
});

describe('resolving a complaint', () => {
  it('cannot be done without the explanation, how it was resolved and whether the parent was told', () => {
    expect(resolutionProblems(emptyResolutionDraft())).toEqual(['how it was resolved, in a few words at least', 'whether the parent has been told']);
    const ok = { how: 'The class moved to a later time.', resolutionDate: '', communication: 'INFORMED', communicationNote: '' };
    expect(resolutionProblems(ok)).toEqual([]);
    expect(resolutionProblems({ ...ok, communication: 'NOT_REACHABLE' })).toEqual(['why the parent has not been told yet']);
    expect(resolutionProblems({ ...ok, how: 'ok' })).toHaveLength(1);
    expect(payloadOfResolution(ok)).toMatchObject({ how: ok.how, communication: 'INFORMED', resolutionDate: undefined });
  });

  it('keeps the resolve button off until it is complete, and says what is still needed', () => {
    const html = render(React.createElement(ResolveForm, { busy: false, onSubmit: noop }));
    expect(html).toMatch(/<button[^>]*\sdisabled=""[^>]*>[^<]*Resolve the complaint/);
    const t = text(html);
    for (const part of ['How was it resolved?', 'Resolution date', 'Has the parent been told?', 'Still needed']) expect(t).toContain(part);
    expect(html).toMatch(/type="date"[^>]*value="\d{4}-\d{2}-\d{2}"/); // today, filled in
    expect(COMMUNICATION_CHOICES).toHaveLength(3);
  });
});

describe('the complaint detail', () => {
  const view = (c: ComplaintDetail, handlers: Array<{ userId: string; name: string }> = [{ userId: 'head-1', name: 'Hari Head' }, { userId: 'mentor-1', name: 'Mira Mentor' }], error: string | null = null) =>
    render(React.createElement(ComplaintDetailView, { c, handlers, busy: false, error, call: noop, onClose: noop }));

  it('shows everything about the complaint, and a form to acknowledge it first', () => {
    const t = text(view(detail()));
    for (const part of ['Tutor joins late', 'The tutor joined 20 minutes late twice.', 'How it was made: Phone call', 'Logged by: Mira Mentor', 'Subject: English', 'Tutor: Meera Thomas', 'Next: acknowledge the complaint', 'How you told the parent', 'Record the acknowledgement']) expect(t).toContain(part);
    expect(t).not.toContain('Answer to the mentor'); // not before the acknowledgement
    expect(t).not.toContain('Resolve the complaint');
  });

  it('offers the response, the status and the resolution once acknowledged', () => {
    const c = detail({ status: 'ACKNOWLEDGED', statusLabel: 'Acknowledged', actions: { canHandle: true, canAcknowledge: false, canRespond: true, canAssign: true, canSetStatus: true, canResolve: true, canReopen: false, reopenProblem: null } });
    const html = view(c);
    const t = text(html);
    expect(t).not.toContain('Response to the parent'); // parents have no login, so there is nobody to answer here
    expect(t).not.toContain('What the parent sees');
    expect(text(view({ ...c, raisedBy: 'MENTOR' }))).toContain('Answer to the mentor');
    expect(text(view({ ...c, raisedBy: 'TUTOR' }))).not.toContain('Answer to the mentor');
    for (const part of ['What the parent said', 'Remark, staff only', 'Action taken, staff only', 'Change the status', 'Assign or escalate', 'This is an escalation', 'Resolve the complaint']) expect(t).toContain(part);
    expect(t).not.toContain('Record the acknowledgement');
    for (const [, label] of SETTABLE_STATUS_CHOICES) expect(t).toContain(label);
  });

  it('offers only staff other than the person who has it as someone to assign to', () => {
    const html = view(detail());
    expect(html).toContain('Hari Head');
    expect(html).not.toContain('>Mira Mentor</option>');
  });

  it('shows the resolution, and a reopen form for a resolved complaint', () => {
    const resolved = detail({
      status: 'RESOLVED', statusLabel: 'Resolved', stage: 'RESOLVED', stageLabel: 'Resolved', resolutionMinutes: 210,
      resolution: { resolvedAt: '2026-11-10T08:00:00.000Z', resolvedByName: 'Mira Mentor', date: '2026-11-10', remarks: 'The tutor was spoken to.', how: 'Class moved', communication: 'INFORMED', communicationLabel: 'The parent has been told', communicationNote: null, minutes: 210 },
      actions: { canHandle: true, canAcknowledge: false, canRespond: true, canAssign: false, canSetStatus: false, canResolve: false, canReopen: true, reopenProblem: null },
    });
    const t = text(view(resolved));
    for (const part of ['Class moved', 'The tutor was spoken to.', 'Resolved on Tuesday, 10 November 2026 by Mira Mentor', 'The parent has been told', 'Reopen the complaint', '3 h 30 min']) expect(t).toContain(part);
  });

  it('says why a complaint cannot be reopened any more', () => {
    const old = detail({ status: 'RESOLVED', stage: 'RESOLVED', stageLabel: 'Resolved', actions: { canHandle: true, canAcknowledge: false, canRespond: true, canAssign: false, canSetStatus: false, canResolve: false, canReopen: false, reopenProblem: 'A complaint can be reopened for 30 days after it was resolved. Log a new complaint instead.' } });
    const t = text(view(old));
    expect(t).toContain('Log a new complaint instead');
    expect(t).not.toContain('Why required');
  });

  it('shows someone who may not handle it no action at all, only the record', () => {
    const t = text(view(detail({ actions: { canHandle: false, canAcknowledge: false, canRespond: false, canAssign: false, canSetStatus: false, canResolve: false, canReopen: false, reopenProblem: null } })));
    for (const part of ['Record the acknowledgement', 'Add a note', 'Assign or escalate', 'Resolve the complaint']) expect(t).not.toContain(part);
    expect(t).toContain('History');
    expect(t).toContain('Staff only note'); // the record itself is still readable
    expect(t).toContain('Only Mira Mentor or the Mentoring Head can acknowledge and resolve this complaint.');
    expect(t).not.toContain('You can still add a note');
  });

  it('says who has to tell the parent, and nothing once it is finished', () => {
    const none = { canHandle: false, canAcknowledge: false, canRespond: false, canAssign: false, canSetStatus: false, canResolve: false, canTell: false, canReopen: false, reopenProblem: null };
    const done = { status: 'RESOLVED' as const, stage: 'RESOLVED' as const, actions: none };
    expect(text(view(detail({ ...done, stillToTell: true })))).toContain('can record that the parent was told.');
    expect(text(view(detail({ ...done, stillToTell: false })))).not.toContain('Mentoring Head can');
  });

  it('tells the Mentor who raised it who answers, and does not offer them as the one to answer', () => {
    const own = detail({ raisedBy: 'MENTOR', assignedToUserId: 'head-1', assignedToName: 'Hari Head', answeredBy: 'the Mentoring Head', actions: { canHandle: true, canAcknowledge: false, canRespond: false, canAssign: true, canSetStatus: false, canResolve: false, canReopen: false, reopenProblem: null } });
    expect(text(view(own))).toContain('Only the Mentoring Head can acknowledge and resolve this complaint. You can still add a note.');
    expect(view(own)).not.toContain('>Mira Mentor</option>');
  });

  it('keeps the note form open while the complaint is open, and folds it once it is resolved', () => {
    const fold = (c: ComplaintDetail) => /<details[^>]*data-testid="note-fold"[^>]*>/.exec(view(c))?.[0] ?? '';
    expect(fold(detail())).toContain(' open=""');
    expect(fold(detail({ status: 'RESOLVED', stage: 'RESOLVED' }))).not.toContain(' open=""');
  });

  it('shows an error from the server as it is', () => {
    expect(text(view(detail(), [], 'Acknowledge the complaint first.'))).toContain('Acknowledge the complaint first.');
  });
});

describe('one clear next step', () => {
  const view = (c: ComplaintDetail, notice: string | null = null) => render(React.createElement(ComplaintDetailView, { c, handlers: [], busy: false, error: null, notice, call: noop, onClose: noop, inDrawer: true }));
  const can = (over: object) => ({ canHandle: true, canAcknowledge: false, canRespond: true, canAssign: true, canSetStatus: true, canResolve: false, canTell: false, canReopen: false, reopenProblem: null, ...over });
  const acknowledged = { at: '2026-11-10T05:00:00.000Z', byName: 'Mira Mentor', channelLabel: 'Phone call', note: null };
  const current = (html: string) => text(/<li aria-current="step".*?<\/li>/.exec(html)?.[0] ?? '');

  it('puts acknowledging, then resolving, then telling the parent above everything else', () => {
    const open = view(detail());
    expect(current(open)).toBe('1 Acknowledge');
    const working = view(detail({ status: 'ACKNOWLEDGED', acknowledged, actions: can({ canResolve: true }) }));
    expect(current(working)).toBe('2 Resolve');
    for (const later of ['note-form', 'more-actions', 'clock-panel', 'timeline']) expect(working.indexOf('resolve-form')).toBeLessThan(working.indexOf(later));
    const untold = view(detail({ status: 'RESOLVED', stage: 'RESOLVED', acknowledged, stillToTell: true, actions: can({ canTell: true, canReopen: true }) }));
    expect(current(untold)).toBe('3 Tell the parent');
    expect(text(untold)).toContain('Parent not told yet');
    expect(text(untold)).toContain('Record that the parent was told');
    expect(current(view(detail({ status: 'RESOLVED', stage: 'RESOLVED', acknowledged, stillToTell: false, actions: can({}) })))).toBe('');
  });

  it('shows what was saved inside the panel', () => {
    expect(text(view(detail(), 'The remark is added.'))).toContain('The remark is added.');
  });

  it('does not call an open complaint resolved because it was acknowledged', () => {
    const t = text(view(detail({ status: 'ACKNOWLEDGED', statusLabel: 'Acknowledged', acknowledged, ack: ack({ state: 'RESOLVED', stateLabel: 'Resolved', metSla: true }), actions: can({ canResolve: true }) })));
    expect(t).toContain('Acknowledgement On time');
    expect(t).not.toContain('Status: Resolved');
  });

  it('says who answers a complaint the reader may not decide', () => {
    expect(text(view(detail({ raisedBy: 'MENTOR', assignedToName: 'Hari Head', answeredBy: 'the Mentoring Head', actions: can({ canRespond: false, canSetStatus: false }) })))).toContain('Only the Mentoring Head can acknowledge');
  });
});

describe('the staff timeline', () => {
  it('marks each entry in the staff timeline as internal or shared with the parent', () => {
    const html = render(React.createElement(Timeline, { entries: detail().entries }));
    expect(html).toContain('data-visibility="PARENT"');
    expect(html).toContain('data-visibility="INTERNAL"');
    const t = text(html);
    expect(t).not.toContain('With the parent'); // parents have no login
    expect(t.match(/Staff only(?! note)/g)).toHaveLength(1);
    expect(t).toContain('Staff only note');
  });

  it('has a label for every kind of entry', () => {
    for (const kind of ['LOGGED', 'ACKNOWLEDGED', 'INTERNAL_REMARK', 'ACTION_TAKEN', 'PARENT_RESPONSE', 'PARENT_MESSAGE', 'STATUS_CHANGED', 'ASSIGNED', 'ESCALATED', 'RESOLVED', 'PARENT_TOLD', 'REOPENED']) expect(ENTRY_LABELS[kind]).toBeTruthy();
  });
});

describe('the words', () => {
  it('writes no dashes or emoji in its copy', () => {
    const all = [
      render(React.createElement(ComplaintCard, { c: row(), onOpen: noop })), render(React.createElement(ComplaintForm, { draft: emptyComplaintDraft(), onChange: noop, onSubmit: noop, onCancel: noop })),
      render(React.createElement(ClockPanel, { c: detail() })), render(React.createElement(ResolveForm, { busy: false, onSubmit: noop })),
      render(React.createElement(ComplaintDetailView, { c: detail(), handlers: [], busy: false, error: null, call: noop, onClose: noop })),
      ...[...CATEGORY_CHOICES, ...PRIORITY_CHOICES, ...STATUS_CHOICES, ...COMMUNICATION_CHOICES, ...SLA_CHOICES, ...STAGE_CHOICES].map((c) => c[1]), ...Object.values(ENTRY_LABELS),
    ].map(text).join(' ');
    expect(all).not.toMatch(/[–—]/);
    expect(all).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});
