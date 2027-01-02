/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access */
import { MentoringAccessService } from './mentoring-access.service';
import { MentoringClassService } from './mentoring-class.service';
import { MentoringHistoryService } from './mentoring-history.service';
import { MentoringReminderService } from './mentoring-reminder.service';
import { MentoringSlaService } from './mentoring-sla.service';
import { MentoringTimetableService } from './mentoring-timetable.service';
import { MentoringTutorService } from './mentoring-tutor.service';
import { MentoringWorkflowService } from './mentoring-workflow.service';
import { ScheduleValue, findConflicts } from './subject-schedule';
import { FakeDb } from './testing/mentoring-fake-db';

const KEY = 'timetable.schedule';
const PERMS = new Set(['mentoring.student.read-assigned', 'mentoring.stage.work', 'mentoring.stage.verify']);
const MENTOR: any = { userId: 'mentor-1', all: false, assigned: true, perms: PERMS };
const time = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00Z`);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const NOW = new Date('2026-11-11T08:00:00Z'); // Wednesday, noon in Dubai
const TIMERS = ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] as const;

beforeEach(() => { jest.useFakeTimers({ now: NOW, doNotFake: [...TIMERS] }); });
afterEach(() => { jest.useRealTimers(); });

const session = (d: string, start: string, end: string, extra: object = {}) => ({ day: d, durationMinutes: 60, start, end, ...extra });
const english = (sessions: object[] = [session('Monday', '15:00', '16:00'), session('Wednesday', '15:00', '16:00')], over: object = {}) => ({
  subjectId: 'sub-en', subjectName: 'English', gradeId: 'g-8', gradeName: 'Grade 8', frequency: 'WEEKLY', totalMinutes: 60 * sessions.length, distribution: 'EQUAL', sessions, startDate: '2026-10-05', ...over,
});
const maths = (sessions: object[], over: object = {}) => ({ ...english(sessions, over), subjectId: 'sub-ma', subjectName: 'Mathematics' });
const plan = (...subjects: object[]) => ({ version: 2, subjects }) as unknown as ScheduleValue;

/** One student with a tutor per subject, taken through the real assignment before the student becomes Active. */
async function world(schedule: ScheduleValue, active = true) {
  const db = new FakeDb();
  const history = new MentoringHistoryService({ recordInTx: jest.fn().mockResolvedValue(undefined) } as any);
  const access = new MentoringAccessService({ getPermissionsForUser: jest.fn(() => Promise.resolve(PERMS)) } as any);
  const tutors = new MentoringTutorService(db as any, history);
  const sla = new MentoringSlaService(db as any, access);
  const classes = new MentoringClassService(db as any, access, history, sla, new MentoringReminderService(db as any), { nextIdInTx: jest.fn() } as any, tutors);
  const workflow = new MentoringWorkflowService(db as any, access, history, tutors);
  for (const [id, name] of [['sub-en', 'English'], ['sub-ma', 'Mathematics']]) db.seed('subject', { id, name, isActive: true });
  db.seed('grade', { id: 'g-8', name: 'Grade 8', sortOrder: 8, isActive: true });
  for (const id of ['mentor-1', 'u-meera', 'u-rahul']) db.seed('user', { id, status: 'ACTIVE' });
  db.seed('student', { id: 'stu-1', businessId: 'STU-1', firstName: 'Reon', lastName: 'S', grade: { name: 'Grade 8' } });
  db.seed('enrollmentHandover', { id: 'ho-1', status: 'COMPLETED', transferredFields: [], missingFields: [], sourceSnapshot: {} });
  db.seed('enrollmentHandoverField', { handoverId: 'ho-1', fieldKey: KEY, value: schedule, origin: 'MENTOR_COLLECTED', salesValue: null, createdByUserId: 'mentor-1', updatedByUserId: 'mentor-1' });
  for (const subjectId of ['sub-en', 'sub-ma']) if (schedule.subjects.some((s) => s.subjectId === subjectId)) db.seed('requirement', { studentId: 'stu-1', subjectId, monthlyHours: 200, removedAt: null });
  db.seed('mentoringActivation', { id: 'act-1', studentId: 'stu-1', handoverId: 'ho-1', leadId: 'lead-1', status: 'ACTIVATION_IN_PROGRESS', currentStage: 3, currentMentorUserId: 'mentor-1', activatedAt: null });
  for (let i = 1; i <= 7; i++) db.seed('mentoringStage', { id: `st-${i}`, activationId: 'act-1', stageNumber: i, key: `S${i}`, status: i < 3 || active ? 'COMPLETED' : i === 3 ? 'IN_PROGRESS' : 'NOT_STARTED' });
  for (const [id, first] of [['meera', 'Meera'], ['rahul', 'Rahul']]) {
    db.seed('employee', { id: `e-${id}`, userId: `u-${id}`, firstName: first, lastName: 'T', employmentStatus: 'ACTIVE' });
    db.seed('tutorProfile', { id: `tp-${id}`, employeeId: `e-${id}`, tutorOperationalStatus: 'ACTIVE', profilePhotoUrl: null });
    for (const s of ['sub-en', 'sub-ma']) db.seed('tutorSubject', { tutorProfileId: `tp-${id}`, subjectId: s, isActive: true });
    db.seed('tutorGrade', { tutorProfileId: `tp-${id}`, gradeId: 'g-8', isActive: true });
    for (const d of [1, 2, 3, 4, 5]) db.seed('tutorAvailabilitySlot', { tutorProfileId: `tp-${id}`, dayOfWeek: d, startTime: time('14:00'), endTime: time('20:00'), isActive: true });
  }
  const assign = (tutor: string, subject = 'sub-en') => tutors.assign('act-1', subject, `tp-${tutor}`, 'mentor-1', PERMS);
  if (active) {
    await assign('meera');
    Object.assign(db.rows('mentoringActivation')[0], { status: 'ACTIVATED', activatedAt: day('2026-10-01') });
  }
  const on = async (date: string) => (await classes.daily('act-1', date, {}, MENTOR, new Date())).classes.map((c) => `${c.tutorName} ${c.startMinute}`);
  return { db, tutors, classes, workflow, assign, on, timetable: new MentoringTimetableService(db as any, access, tutors) };
}

describe('changing the tutor of a subject whose classes are running', () => {
  it('keeps every class up to today with the earlier tutor and gives the rest to the new one', async () => {
    const w = await world(plan(english()));
    await w.assign('rahul');
    const [before, after] = w.db.rows('mentoringTutorAssignment');
    expect(before).toMatchObject({ status: 'ENDED', currentKey: null });
    expect([iso(before.endDate), iso(after.startDate)]).toEqual(['2026-11-11', '2026-11-12']);
    for (const date of ['2026-10-05', '2026-11-09', '2026-11-11']) expect(await w.on(date)).toEqual(['Meera T 900']);
    for (const date of ['2026-11-16', '2026-11-18']) expect(await w.on(date)).toEqual(['Rahul T 900']);
    const shown = await w.timetable.timetable('act-1', { view: 'biweekly', from: '2026-11-09', to: '2026-11-22' }, MENTOR);
    expect(shown.events.map((e) => [e.date, e.tutorName])).toEqual([['2026-11-09', 'Meera T'], ['2026-11-11', 'Meera T'], ['2026-11-16', 'Rahul T'], ['2026-11-18', 'Rahul T']]);
    expect(shown.summary.assignedTutors).toBe(1);
  });

  it('lets the earlier tutor still report a class nobody has touched yet', async () => {
    const w = await world(plan(english()));
    const id = w.db.rows('mentoringTutorAssignment')[0].id as string;
    await w.assign('rahul');
    await expect(w.classes.occurrenceForKey(w.db as any, `${id}~2026-11-09~900`)).resolves.toMatchObject({ tutorProfileId: 'tp-meera' });
    await expect(w.classes.occurrenceForKey(w.db as any, `${id}~2026-11-16~900`)).rejects.toThrow('not on the schedule');
  });

  it('tells both tutors, without a reason, and says when the new one starts', async () => {
    const w = await world(plan(english()));
    expect((await w.tutors.candidates('act-1', 'sub-en', 'mentor-1', false, PERMS)).startsOn).toBe('2026-11-12');
    await w.assign('rahul');
    const notes = w.db.rows('notification');
    expect(notes.map((n) => n.recipientUserId).sort()).toEqual(['u-meera', 'u-rahul']);
    expect(notes.find((n) => n.recipientUserId === 'u-rahul')?.message).toBe('You teach English to Reon S from Thursday, 12 November. Check your timetable.');
    expect(JSON.stringify(notes)).not.toMatch(/reason|complain/i);
  });

  it('passes on classes already moved to a later day, and later exams', async () => {
    const w = await world(plan(english()));
    const id = w.db.rows('mentoringTutorAssignment')[0].id as string;
    await w.classes.reschedule(`${id}~2026-11-11~900`, { newDate: '2026-11-13', newStart: '17:00', newEnd: '18:00', reason: 'Travel' }, 'mentor-1', NOW);
    await w.classes.reschedule(`${id}~2026-11-18~900`, { newDate: '2026-11-20', newStart: '17:00', newEnd: '18:00', reason: 'Travel' }, 'mentor-1', NOW);
    await w.classes.cancel(`${id}~2026-11-16~900`, 'Holiday', 'mentor-1', NOW);
    for (const date of ['2026-11-10', '2026-11-21']) w.db.seed('mentoringExam', { id: `ex-${date}`, activationId: 'act-1', subjectId: 'sub-en', date: day(date), tutorUserId: 'u-meera', responsibleType: 'TUTOR', responsibleUserId: 'u-meera', conductedAt: null, marksRecordedAt: null });
    await w.assign('rahul');
    expect(await w.on('2026-11-11')).toEqual([]);
    expect(await w.on('2026-11-13')).toEqual(['Rahul T 1020']);
    expect(await w.on('2026-11-18')).toEqual([]);
    expect(await w.on('2026-11-20')).toEqual(['Rahul T 1020']);
    expect((await w.classes.daily('act-1', '2026-11-16', {}, MENTOR, NOW)).classes.map((c) => [c.status, c.tutorName])).toEqual([['CANCELLED', 'Rahul T']]);
    const next = w.db.rows('mentoringTutorAssignment')[1].id as string;
    await expect(w.classes.occurrenceForKey(w.db as any, `${next}~2026-11-11~900`)).resolves.toMatchObject({ date: '2026-11-13', tutorProfileId: 'tp-rahul' });
    expect(w.db.rows('mentoringExam').map((e) => [e.tutorUserId, e.responsibleUserId])).toEqual([['u-meera', 'u-meera'], ['u-rahul', 'u-rahul']]);
  });

  it('does not repeat a later class that was brought forward', async () => {
    const w = await world(plan(english()));
    const id = w.db.rows('mentoringTutorAssignment')[0].id as string;
    await w.classes.reschedule(`${id}~2026-11-16~900`, { newDate: '2026-11-11', newStart: '18:00', newEnd: '19:00', reason: 'Travel' }, 'mentor-1', NOW);
    await w.assign('rahul');
    expect(await w.on('2026-11-11')).toEqual(['Meera T 900', 'Meera T 1080']);
    expect(await w.on('2026-11-16')).toEqual([]);
    await expect(w.classes.occurrenceForKey(w.db as any, `${id}~2026-11-16~900`)).resolves.toMatchObject({ date: '2026-11-11' });
  });

  it('refuses when the new tutor is busy at a moved class, and changes nothing', async () => {
    const w = await world(plan(english()));
    const id = w.db.rows('mentoringTutorAssignment')[0].id as string;
    await w.classes.reschedule(`${id}~2026-11-18~900`, { newDate: '2026-11-20', newStart: '19:00', newEnd: '20:00', reason: 'Travel' }, 'mentor-1', NOW);
    w.db.seed('tutorAvailabilityException', { tutorProfileId: 'tp-rahul', date: day('2026-11-20'), kind: 'BLOCKED', startMinute: 19 * 60, endMinute: 20 * 60, note: 'x', isActive: true });
    await expect(w.assign('rahul')).rejects.toThrow('Rahul T is not free for the class that was moved to Friday, 20 November. Move that class first.');
  });

  it('keeps bi-weekly classes in their own weeks, also after a second change', async () => {
    // Counted from 5 October, 9 November is week 2 and 16 November is week 1. The new tutor starts on 12 November, in week 2.
    const w = await world(plan(english([session('Monday', '15:00', '16:00', { week: 1 }), session('Friday', '15:00', '16:00', { week: 2 })], { frequency: 'BIWEEKLY' })));
    const pattern = async () => { const out: string[] = []; for (const d of ['2026-11-13', '2026-11-16', '2026-11-20', '2026-11-23', '2026-11-27', '2026-11-30']) if ((await w.on(d)).length) out.push(d); return out; };
    const expected = ['2026-11-13', '2026-11-16', '2026-11-27', '2026-11-30'];
    expect(await pattern()).toEqual(expected);
    await w.assign('rahul');
    expect(await pattern()).toEqual(expected);
    jest.setSystemTime(new Date('2026-11-18T08:00:00Z'));
    await w.assign('meera');
    expect(await pattern()).toEqual(expected);
    expect(await w.on('2026-11-16')).toEqual(['Rahul T 900']);
    expect(await w.on('2026-11-27')).toEqual(['Meera T 900']);
  });

});

describe('changing the days and times of a subject whose classes are running', () => {
  const before = plan(english());
  const save = (w: Awaited<ReturnType<typeof world>>, next: ScheduleValue, was: ScheduleValue = before) => w.workflow.updateHandoverField('act-1', KEY, next, 'mentor-1', was, PERMS);
  const shown = async (w: Awaited<ReturnType<typeof world>>) => (await w.timetable.timetable('act-1', { view: 'biweekly', from: '2026-11-09', to: '2026-11-22' }, MENTOR)).events.map((e) => `${e.date} ${e.tutorName} ${e.startMinute}`);

  it('keeps every class up to today and starts the new times tomorrow with the same tutor', async () => {
    const w = await world(before);
    w.db.rows('mentoringTutorAssignment')[0].meetLink = 'https://meet.google.com/abc-defg-hij';
    await save(w, plan(english([session('Thursday', '17:00', '18:00')])));
    const [old, now] = w.db.rows('mentoringTutorAssignment');
    expect([old.status, iso(old.endDate), now.status, iso(now.startDate), now.tutorProfileId, now.meetLink]).toEqual(['ENDED', '2026-11-11', 'ACTIVE', '2026-11-12', 'tp-meera', 'https://meet.google.com/abc-defg-hij']);
    for (const date of ['2026-10-05', '2026-11-09', '2026-11-11']) expect(await w.on(date)).toEqual(['Meera T 900']);
    expect(await w.on('2026-11-12')).toEqual(['Meera T 1020']);
    for (const date of ['2026-11-16', '2026-11-18']) expect(await w.on(date)).toEqual([]);
    expect(await shown(w)).toEqual(['2026-11-09 Meera T 900', '2026-11-11 Meera T 900', '2026-11-12 Meera T 1020', '2026-11-19 Meera T 1020']);
    expect(w.db.rows('notification').map((n) => [n.recipientUserId, n.message])).toEqual([['u-meera', 'English classes for Reon S have new times from Thursday, 12 November. Check your timetable.']]);
  });

  it('can be changed again the same day without losing a class', async () => {
    const w = await world(before);
    const second = plan(english([session('Thursday', '17:00', '18:00')]));
    await save(w, second);
    await save(w, plan(english([session('Friday', '17:00', '18:00')])), second);
    expect(await shown(w)).toEqual(['2026-11-09 Meera T 900', '2026-11-11 Meera T 900', '2026-11-13 Meera T 1020', '2026-11-20 Meera T 1020']);
    for (const [date, want] of [['2026-11-11', ['Meera T 900']], ['2026-11-12', []], ['2026-11-13', ['Meera T 1020']]] as const) expect(await w.on(date)).toEqual(want);
  });

  it('keeps a missed class that was moved to a later day, and drops what was arranged for the old later times', async () => {
    const w = await world(before);
    const id = w.db.rows('mentoringTutorAssignment')[0].id as string;
    const move = (from: string, to: string) => w.classes.reschedule(`${id}~${from}~900`, { newDate: to, newStart: '18:00', newEnd: '19:00', reason: 'Travel' }, 'mentor-1', NOW);
    await move('2026-11-11', '2026-11-13');
    await move('2026-11-18', '2026-11-20');
    await save(w, plan(english([session('Thursday', '17:00', '18:00')])));
    expect(await w.on('2026-11-13')).toEqual(['Meera T 1080']);
    const later = (await w.classes.daily('act-1', '2026-11-20', {}, MENTOR, NOW)).classes;
    expect(later.every((c) => c.status === 'CANCELLED')).toBe(true);
  });

  it('keeps the old classes running when the tutor does not fit, until another tutor is chosen', async () => {
    const w = await world(before);
    w.db.seed('tutorAvailabilityException', { tutorProfileId: 'tp-meera', date: day('2026-11-19'), kind: 'BLOCKED', startMinute: 17 * 60, endMinute: 18 * 60, note: 'x', isActive: true });
    await save(w, plan(english([session('Thursday', '17:00', '18:00')])));
    expect(w.db.rows('mentoringTutorAssignment').map((a) => a.status)).toEqual(['NEEDS_REVIEW']);
    expect(await w.on('2026-11-16')).toEqual(['Meera T 900']);
    expect(await shown(w)).toEqual(['2026-11-09 Meera T 900', '2026-11-11 Meera T 900', '2026-11-16 Meera T 900', '2026-11-18 Meera T 900']);
    await w.assign('rahul');
    expect(await w.on('2026-11-09')).toEqual(['Meera T 900']);
    expect(await shown(w)).toEqual(['2026-11-09 Meera T 900', '2026-11-11 Meera T 900', '2026-11-12 Rahul T 1020', '2026-11-19 Rahul T 1020']);
  });

  it('can turn a weekly subject into a bi-weekly one', async () => {
    // Counted from 5 October, the week of 9 November is week 2.
    const w = await world(before);
    await save(w, plan(english([session('Friday', '17:00', '18:00', { week: 1 })], { frequency: 'BIWEEKLY' })));
    expect(await shown(w)).toEqual(['2026-11-09 Meera T 900', '2026-11-11 Meera T 900', '2026-11-20 Meera T 1020']);
    for (const [date, want] of [['2026-11-13', []], ['2026-11-20', ['Meera T 1020']], ['2026-11-27', []]] as const) expect(await w.on(date)).toEqual(want);
  });

  it('still refuses to remove the subject, its tutor or its start date', async () => {
    const w = await world(before);
    await expect(save(w, plan(maths([session('Monday', '18:00', '19:00')])))).rejects.toThrow('classes that already started');
    await expect(save(w, plan(english(undefined, { startDate: '2026-11-20' })))).rejects.toThrow('start date stays');
    await expect(w.tutors.unassign('act-1', 'sub-en', null, 'mentor-1', PERMS)).rejects.toThrow('classes that already started');
  });
});

describe('before the timetable is complete', () => {
  it('names what is missing and does not complete stage 3 until it is done', async () => {
    const w = await world(plan(english(), maths([session('Monday', '15:30', '16:30')], { sessions: [{ day: 'Tuesday', durationMinutes: 60 }] })), false);
    jest.spyOn(w.db.mentoringTask, 'count').mockResolvedValue(0);
    const activation = w.db.rows('mentoringActivation')[0] as any;
    expect(await w.tutors.timetableProblems(w.db as any, activation)).toEqual(['English: choose a tutor.', 'Mathematics: set a time for every class.']);
    w.db.seed('requirement', { studentId: 'stu-1', subjectId: 'sub-bi', removedAt: null, subject: { name: 'Biology' } });
    expect((await w.tutors.timetableProblems(w.db as any, activation))[0]).toBe('Biology: set the days and times.');
  });

  it('says so when classes overlap or the tutor no longer fits', async () => {
    const w = await world(plan(english([session('Monday', '15:00', '16:00')]), maths([session('Monday', '15:30', '16:30')])), false);
    await w.assign('meera');
    w.db.rows('mentoringTutorAssignment')[0].status = 'NEEDS_REVIEW';
    const problems = await w.tutors.timetableProblems(w.db as any, w.db.rows('mentoringActivation')[0] as any);
    expect(problems).toEqual(['English: the tutor no longer fits. Choose another tutor or time.', 'Mathematics: choose a tutor.', 'English (Monday, 3:00 PM to 4:00 PM) overlaps Mathematics (Monday, 3:30 PM to 4:30 PM).']);
  });
});

describe('a student in one class at a time', () => {
  it('refuses a new overlap and leaves an old one alone until it is edited', async () => {
    const old = plan(english([session('Monday', '15:00', '16:00')]), maths([session('Monday', '15:30', '16:30')]));
    const w = await world(old, false);
    const clash = plan(english([session('Monday', '15:00', '16:00')]), maths([session('Monday', '15:45', '16:45')]));
    await expect(w.workflow.updateHandoverField('act-1', KEY, clash, 'mentor-1', old, PERMS)).rejects.toThrow('Change one of these times.');
    const fixed = plan(english([session('Monday', '15:00', '16:00')]), maths([session('Monday', '16:00', '17:00')]));
    await expect(w.workflow.updateHandoverField('act-1', KEY, fixed, 'mentor-1', old, PERMS)).resolves.toMatchObject({ changed: true });
  });

  it('counts week 1 of each bi-weekly subject from its own start date', () => {
    const two = (startDate: string) => maths([session('Monday', '15:00', '16:00', { week: 1 })], { frequency: 'BIWEEKLY', startDate });
    const one = english([session('Monday', '15:00', '16:00', { week: 1 })], { frequency: 'BIWEEKLY', startDate: '2026-11-09' });
    expect(findConflicts(plan(one, two('2026-11-23')).subjects)).toHaveLength(1);
    expect(findConflicts(plan(one, two('2026-11-16')).subjects)).toHaveLength(0);
  });
});

describe('when nobody is free at the chosen times', () => {
  it('offers the nearest times a tutor could teach every class, outside the other classes of the student', async () => {
    const w = await world(plan(english([session('Monday', '21:00', '22:00')]), maths([session('Monday', '19:00', '20:00')])), false);
    const list = await w.tutors.candidates('act-1', 'sub-en', 'mentor-1', false, PERMS);
    expect(list.tutors.every((t) => !t.canAssign)).toBe(true);
    expect(list.freeTimes.map((t) => t.start)).toEqual(['17:00', '17:30', '18:00']);
    expect(list.tutors[0].summary).toBe('Not available for this session');
    expect((await w.tutors.candidates('act-1', 'sub-ma', 'mentor-1', false, PERMS)).freeTimes).toEqual([]);
  });
});
