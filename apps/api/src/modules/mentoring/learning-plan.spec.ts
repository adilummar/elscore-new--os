import {
  EnrolledSubject, SubjectPlanFields, changedFields, checkPlan, firstClassDate, meetingDateProblem, missingTexts, overallStatus, planPeriod, readinessProblems, subjectStatus, syncedEndDate,
} from './learning-plan';

const full = (over: Partial<SubjectPlanFields> = {}): SubjectPlanFields => ({ description: '', objectives: 'Algebra', topics: 'Equations', outcomes: 'Solves Grade 10 problems', startsOn: '2026-11-10', endsOn: null, ...over });
const maths: EnrolledSubject = { subjectId: 'sub-ma', subjectName: 'Mathematics', gradeName: 'Grade 10', scheduleStart: '2026-11-10', firstClass: '2026-11-10' };
const english: EnrolledSubject = { subjectId: 'sub-en', subjectName: 'English', gradeName: 'Grade 10', scheduleStart: '2026-11-10', firstClass: '2026-11-11' };
const science: EnrolledSubject = { subjectId: 'sub-sc', subjectName: 'Science', gradeName: 'Grade 10', scheduleStart: '2026-11-10', firstClass: '2026-11-12' };
const MEETING = '2026-12-10';
const plans = (entries: Array<[string, SubjectPlanFields]>) => new Map(entries);

describe('checking the plan', () => {
  const ctx = { enrolled: [maths, english], meetingDate: null as string | null };
  const send = (over: object = {}) => ({ startsOn: '2026-11-10', endsOn: '2026-12-08', subjects: [{ subjectId: 'sub-ma', objectives: ' Algebra ', topics: 'Equations', outcomes: 'Solves them' }], ...over });

  it('takes one start and end date, with or without a review meeting, and the three texts of each subject', () => {
    expect(checkPlan(send(), ctx)).toEqual({ ok: true, value: { startsOn: '2026-11-10', endsOn: '2026-12-08', subjects: [{ subjectId: 'sub-ma', objectives: 'Algebra', topics: 'Equations', outcomes: 'Solves them' }] } });
    expect(checkPlan(send({ endsOn: '' }), ctx)).toMatchObject({ ok: true, value: { endsOn: null } });
    expect(checkPlan(send({ startsOn: '' }), ctx)).toEqual({ ok: false, message: 'Choose the start date of the plan.' });
    expect(checkPlan(send({ startsOn: '2026-02-30' }), ctx)).toMatchObject({ ok: false });
    expect(checkPlan(send({ endsOn: 'soon' }), ctx)).toMatchObject({ ok: false });
    expect(checkPlan(send({ endsOn: '2026-11-09' }), ctx)).toEqual({ ok: false, message: 'The end date cannot be earlier than the start date.' });
    expect(checkPlan(null, ctx)).toMatchObject({ ok: false });
  });

  it('ends on the review meeting when no date is given, and never after it', () => {
    const met = { ...ctx, meetingDate: MEETING };
    expect(checkPlan(send({ endsOn: null }), met)).toMatchObject({ ok: true, value: { endsOn: MEETING } });
    expect(checkPlan(send(), met)).toMatchObject({ ok: true, value: { endsOn: '2026-12-08' } });
    expect(checkPlan(send({ endsOn: '2026-12-11' }), met)).toMatchObject({ ok: false, message: expect.stringContaining('cannot end after the monthly review meeting') });
    expect(checkPlan(send({ startsOn: '2026-12-11', endsOn: null }), met)).toMatchObject({ ok: false, message: expect.stringContaining('cannot start after') });
  });

  it('refuses an unknown or repeated subject, text that is not text, and text that is too long', () => {
    const one = send().subjects[0];
    expect(checkPlan(send({ subjects: [{ ...one, subjectId: 'sub-history' }] }), ctx)).toMatchObject({ ok: false, message: expect.stringContaining('saved schedule') });
    expect(checkPlan(send({ subjects: [one, one] }), ctx)).toMatchObject({ ok: false, message: 'Mathematics was sent twice.' });
    expect(checkPlan(send({ subjects: [{ ...one, topics: 5 }] }), ctx)).toMatchObject({ ok: false, message: expect.stringContaining('must be text') });
    for (const field of ['objectives', 'topics', 'outcomes']) expect(checkPlan(send({ subjects: [{ ...one, [field]: 'y'.repeat(2001) }] }), ctx)).toMatchObject({ ok: false, message: expect.stringContaining('2000') });
  });
});

describe('the one period of the plan', () => {
  it('is suggested from the earliest first class and the meeting, and is the saved one afterwards', () => {
    expect(planPeriod([english, maths], plans([]), MEETING)).toEqual({ startsOn: '2026-11-10', endsOn: MEETING });
    expect(planPeriod([maths], plans([['sub-ma', full({ startsOn: '2026-11-15', endsOn: '2026-12-01' })]]), MEETING)).toEqual({ startsOn: '2026-11-15', endsOn: '2026-12-01' });
  });
  it('covers every subject of an older plan that had a date each', () => {
    expect(planPeriod([maths, english], plans([['sub-ma', full({ startsOn: '2026-11-12', endsOn: '2026-12-01' })], ['sub-en', full({ startsOn: '2026-11-10', endsOn: '2026-12-05' })]]), null)).toEqual({ startsOn: '2026-11-10', endsOn: '2026-12-05' });
  });
});

describe('the default start date', () => {
  const subject = (over: object) => ({ startDate: '2026-11-10', frequency: 'WEEKLY' as const, sessions: [{ dayNumber: 3 as const, week: null, occurrences: [], start: 900, end: 960, durationMinutes: 60, label: 'Wednesday' }], ...over });

  it('is the first date a class really happens, found from the saved schedule rule', () => {
    expect(firstClassDate(subject({}))).toBe('2026-11-11'); // Tuesday 10 start, Wednesday class
    expect(firstClassDate(subject({ startDate: '2026-11-11' }))).toBe('2026-11-11');
  });

  it('follows bi-weekly and monthly rules, and is empty when the schedule has no start date', () => {
    expect(firstClassDate(subject({ frequency: 'BIWEEKLY', sessions: [{ dayNumber: 3, week: 2, occurrences: [], start: 900, end: 960, durationMinutes: 60, label: 'Week 2 Wednesday' }] }))).toBe('2026-11-18');
    expect(firstClassDate(subject({ frequency: 'MONTHLY', startDate: '2026-11-01', sessions: [{ dayNumber: 1, week: null, occurrences: ['THIRD'], start: 900, end: 960, durationMinutes: 60, label: 'Third Monday' }] }))).toBe('2026-11-16');
    expect(firstClassDate(subject({ startDate: null }))).toBeNull();
  });
});

describe('the status of each subject and of the whole plan', () => {
  const all = [maths, english, science];

  it('a subject is not started, a draft, without an end date, or complete, on its own', () => {
    expect(subjectStatus(undefined)).toBe('NOT_STARTED');
    expect(subjectStatus(full({ objectives: '', topics: '', outcomes: '' }))).toBe('NOT_STARTED');
    for (const field of ['objectives', 'topics', 'outcomes']) expect(subjectStatus(full({ [field]: ' ', endsOn: MEETING }))).toBe('DRAFT');
    expect(subjectStatus(full({ startsOn: null }))).toBe('DRAFT');
    expect(subjectStatus(full())).toBe('PENDING_END_DATE');
    expect(subjectStatus(full({ endsOn: MEETING }))).toBe('COMPLETE');
  });

  it('a plan from before the description was dropped still counts as written', () => {
    expect(missingTexts({ description: 'Older plan', objectives: '', topics: '', outcomes: '' })).toEqual([]);
    expect(subjectStatus(full({ description: 'Older plan', topics: '', endsOn: MEETING }))).toBe('COMPLETE');
  });

  it('is not started until a subject has a plan', () => {
    expect(overallStatus({ enrolled: all, plans: plans([]), planStatus: null })).toBe('NOT_STARTED');
    expect(overallStatus({ enrolled: [], plans: plans([]), planStatus: null })).toBe('NOT_STARTED');
  });

  it('another subject plan never completes a subject: one done and two missing is a draft', () => {
    expect(overallStatus({ enrolled: all, plans: plans([['sub-ma', full({ endsOn: MEETING })]]), planStatus: 'DRAFT' })).toBe('DRAFT');
  });

  it('every subject written but no end date waits for it, and with one it follows the saved plan status', () => {
    const every = (endsOn: string | null) => plans(all.map((s) => [s.subjectId, full({ endsOn })] as [string, SubjectPlanFields]));
    expect(overallStatus({ enrolled: all, plans: every(null), planStatus: 'DRAFT' })).toBe('PENDING_REVIEW_DATE');
    expect(overallStatus({ enrolled: all, plans: every(MEETING), planStatus: 'DRAFT' })).toBe('DRAFT');
    expect(overallStatus({ enrolled: all, plans: every(MEETING), planStatus: 'READY_FOR_REVIEW' })).toBe('READY_FOR_REVIEW');
    expect(overallStatus({ enrolled: all, plans: every(MEETING), planStatus: 'APPROVED' })).toBe('APPROVED');
  });

  it('a subject added to the schedule after approval takes the plan out of Approved', () => {
    const two = plans([maths, english].map((s) => [s.subjectId, full({ endsOn: MEETING })] as [string, SubjectPlanFields]));
    expect(overallStatus({ enrolled: [maths, english], plans: two, planStatus: 'APPROVED' })).toBe('APPROVED');
    expect(overallStatus({ enrolled: all, plans: two, planStatus: 'APPROVED' })).toBe('DRAFT');
  });

  it('says in words what stops the plan being approved', () => {
    expect(readinessProblems(all, plans([['sub-ma', full()], ['sub-en', full({ topics: '', outcomes: '' })]]))).toEqual(['English: write the topics and the expected outcome.', 'Science: no learning plan yet.', 'Set the end date.']);
    expect(readinessProblems(all, plans(all.map((x) => [x.subjectId, full({ endsOn: MEETING })] as [string, SubjectPlanFields])))).toEqual([]);
  });
});

describe('following the monthly review meeting date', () => {
  it('moves every end date that was the meeting date, fills empty ones, and keeps them when the meeting is cancelled', () => {
    expect(syncedEndDate(null, null, MEETING)).toBe(MEETING);
    expect(syncedEndDate('2026-12-10', '2026-12-10', '2026-12-17')).toBe('2026-12-17');
    expect(syncedEndDate('2026-12-10', '2026-12-10', null)).toBe('2026-12-10');
  });

  it('keeps an earlier end date the Mentor chose, unless the meeting moved before it', () => {
    expect(syncedEndDate('2026-12-01', '2026-12-10', '2026-12-17')).toBe('2026-12-01');
    expect(syncedEndDate('2026-12-08', '2026-12-10', '2026-12-05')).toBe('2026-12-05');
  });

  it('accepts a real meeting date that is not before any plan has started, and nothing else', () => {
    expect(meetingDateProblem('2026-12-10', ['2026-11-10', '2026-11-12'])).toBeNull();
    expect(meetingDateProblem('2026-11-11', ['2026-11-10', '2026-11-12'])).toMatch(/cannot be before 2026-11-12/);
    expect(meetingDateProblem('next month', [])).toMatch(/real meeting date/);
    expect(meetingDateProblem(undefined, [])).toMatch(/real meeting date/);
  });

  it('lists exactly which fields changed, for the history', () => {
    expect(changedFields(null, full())).toEqual(['created']);
    expect(changedFields(full(), full({ objectives: 'Geometry', startsOn: '2026-11-11' }))).toEqual(['objectives', 'startsOn']);
    expect(changedFields(full(), full())).toEqual([]);
  });
});
