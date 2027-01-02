import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  EXPECTATION_FIELDS, MEETING_TONE, NEXT_PLAN_KIND_CHOICES, PARTICIPATION_CHOICES, POST_MEETING_FIELDS, REMARK_FIELDS, RESULT_CHOICES, ReviewData, ReviewGoal, ReviewSubject, Tally, actualProblems, attendeesOf, changedFields, dayAfter, endAfter, draftOfActual, draftOfGoal, draftOfNextPlan,
  emptyGoalDraft, goalProblems, nextPlanProblems, payloadOfActual, payloadOfGoal, percentLabel, resultLabel, reviewParts, tallyText, timeLabel,
} from './review-view';
import {
  ExamRecord, FieldsGroup, GoalCard, GoalEvaluation, ImprovementAreas, MeetingForm, NextPlan, ObservationsForm, ParentForm, ReviewCancelForm, ReviewDashboard, ReviewList, ReviewMoveForm, ScheduleForm,
} from './students/[id]/MonthlyReviewPanel';

const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const noop = () => undefined;
const render = (el: React.ReactElement) => renderToStaticMarkup(el);
const form = (C: React.ComponentType<any>, d: ReviewData) => render(React.createElement(C, { d, busy: false, act: noop, onDone: noop }));

const tally = (over: Partial<Tally> = {}): Tally => ({ total: 0, yes: 0, partially: 0, no: 0, unevaluated: 0, percent: null, result: null, ...over });
const goal = (over: Partial<ReviewGoal> = {}): ReviewGoal => ({ id: 'g-1', source: 'PLAN', goal: 'Read a page aloud', expectedOutcome: null, actualProgress: null, result: null, evidence: null, improvementAreas: null, remainingGaps: null, evaluatedAt: null, ...over });
const subject = (over: Partial<ReviewSubject> = {}): ReviewSubject => ({
  subjectId: 'sub-en', subjectName: 'English', planStart: '2026-11-10', planEnd: '2026-12-10', plan: { description: 'English plan', objectives: 'Read a page aloud', topics: 'Reading', outcomes: 'Fluent' },
  goals: [goal()], tally: tally({ total: 1, unevaluated: 1 }), improvementAreas: [], tutorObservation: null, tutorFeedback: [], examAverage: null, nextPlan: null, ...over,
});
const data = (over: Partial<ReviewData> = {}): ReviewData => ({
  student: { id: 'stu-1', name: 'Synthetic Student A' }, mentorName: 'Mira Mentor', canWork: true, period: { planId: 'p-1', planStatus: 'APPROVED', start: '2026-11-10', end: '2026-12-10' },
  meeting: {
    id: 'm-1', state: 'SCHEDULED', stateLabel: 'Scheduled', date: '2026-12-10', originalDate: '2026-12-10', startMinute: 990, endMinute: 1050, status: 'SCHEDULED', conducted: null, notConductedReason: null, actual: null, attendees: [],
    participation: null, participationNote: null, examsReviewed: null, completedAt: null, nextPlanApproved: null,
  },
  exams: { items: [], message: 'No exam records available for this learning period.', warnings: [] }, subjects: [subject()], overall: tally({ total: 1, unevaluated: 1 }),
  remarks: {}, postMeeting: {}, generalAreas: [], checklist: [{ key: 'CONDUCTED', label: 'Meeting conducted', done: false, detail: 'Not recorded yet' }], problems: ['x'], canComplete: false, previous: [], notice: null, ...over,
});

describe('the meeting at the top', () => {
  it('has the meeting day and time as its heading, with the plan period and the Mentor', () => {
    const t = text(render(React.createElement(ReviewDashboard, { d: data() })));
    for (const part of ['Thursday, 10 December 2026, 4:30 PM to 5:30 PM', 'Scheduled', 'Learning plan: Tuesday, 10 November 2026 to Thursday, 10 December 2026', 'Assigned Mentor: Mira Mentor']) expect(t).toContain(part);
  });

  it('does not repeat the student, the page title or the meeting status', () => {
    const t = text(render(React.createElement(ReviewDashboard, { d: data() })));
    for (const gone of ['Synthetic Student A', 'Monthly review', 'monthly parent review', 'Parent meeting']) expect(t).not.toContain(gone);
    expect(t.match(/Scheduled/g)).toHaveLength(1);
  });

  it('says plainly when no meeting is scheduled, and invents no date', () => {
    const t = text(render(React.createElement(ReviewDashboard, { d: data({ meeting: null, period: { planId: 'p-1', planStatus: 'DRAFT', start: '2026-11-10', end: null } }) })));
    expect(t).toContain('Meeting not scheduled');
    expect(t).toContain('to the next meeting, no date yet');
  });

  it('shows the first date of a moved meeting, and the overall result once goals are evaluated', () => {
    const moved = data({ overall: tally({ total: 4, yes: 1, no: 1, unevaluated: 2, percent: 50 }), subjects: [subject({ tally: tally({ total: 4, yes: 1, no: 1, unevaluated: 2, percent: 50 }) })] });
    (moved.meeting as NonNullable<ReviewData['meeting']>).date = '2026-12-15';
    const t = text(render(React.createElement(ReviewDashboard, { d: moved })));
    expect(t).toContain('First scheduled date: Thursday, 10 December 2026');
    expect(t).toContain('Overall: 1 achieved, 1 not achieved, 2 not evaluated. 50% of the evaluated goals achieved.');
    expect(t).toContain('Exam average');
    expect(text(render(React.createElement(ReviewDashboard, { d: data() })))).not.toContain('Exam average');
  });

  it('shows what was recorded about the meeting', () => {
    const d = data();
    const m = d.meeting as NonNullable<ReviewData['meeting']>;
    m.conducted = true; m.actual = { date: '2026-12-10', startMinute: 995, endMinute: 1040 }; m.attendees = ['Mentor', 'Parent A']; m.participation = 'PARTIAL'; m.participationNote = 'Left early';
    expect(text(render(React.createElement(ReviewDashboard, { d })))).toContain('Held on Thursday, 10 December 2026, 4:35 PM to 5:20 PM. Attended by Mentor, Parent A. Parent attended part of the meeting. Left early');
    const n = data();
    (n.meeting as NonNullable<ReviewData['meeting']>).conducted = false;
    (n.meeting as NonNullable<ReviewData['meeting']>).notConductedReason = 'Parent did not come';
    expect(text(render(React.createElement(ReviewDashboard, { d: n })))).toContain('Not held: Parent did not come');
  });
});

describe('scheduling, moving and cancelling', () => {
  it('needs a date before the first meeting can be scheduled', () => {
    const html = render(React.createElement(ScheduleForm, { onSubmit: noop }));
    expect(html).toMatch(/<button[^>]*\sdisabled=""[^>]*>[^<]*Schedule the meeting/);
  });

  it('needs a change and a reason to move the meeting', () => {
    const html = render(React.createElement(ReviewMoveForm, { d: data(), onSubmit: noop }));
    expect(html).toMatch(/<button[^>]*\sdisabled=""[^>]*>[^<]*Reschedule/);
    for (const part of ['Now Thursday, 10 December 2026, 4:30 PM to 5:30 PM', 'Choose a new time.', 'Tell the parent yourself.']) expect(text(html)).toContain(part);
  });

  it('needs a reason to cancel', () => {
    const html = render(React.createElement(ReviewCancelForm, { onSubmit: noop, onKeep: noop }));
    expect(html).toMatch(/<button[^>]*\sdisabled=""[^>]*>[^<]*Cancel the meeting/);
    expect(text(html)).toContain('Keep the meeting');
  });
});

describe('the meeting details form', () => {
  it('asks only whether the meeting was held before anything is recorded', () => {
    const t = text(form(MeetingForm, data()));
    expect(t).toContain('Was the meeting held?');
    expect(t).not.toContain('Date held');
  });

  it('once held, has the date, times and people in the same form, and says what is missing', () => {
    const d = data();
    (d.meeting as NonNullable<ReviewData['meeting']>).conducted = true;
    const html = form(MeetingForm, d);
    const t = text(html);
    for (const part of ['Date held', 'Start', 'End', 'Parent attended', 'Who else attended', 'Still needed: whether the parent took part.']) expect(t).toContain(part);
    expect(t).not.toContain('Was the meeting held?');
    expect(html).toContain('value="2026-12-10"');
  });

  it('starts from the scheduled day and times, and from what was saved afterwards', () => {
    const m = data().meeting as NonNullable<ReviewData['meeting']>;
    expect(draftOfActual(m)).toEqual({ actualDate: '2026-12-10', start: '16:30', end: '17:30', who: ['Mentor'], others: '', participation: '', participationNote: '' });
    expect(draftOfActual({ ...m, endMinute: null }).end).toBe('');
    m.actual = { date: '2026-12-11', startMinute: 995, endMinute: 1040 }; m.attendees = ['Student', 'Parent', 'Aunt']; m.participation = 'FULL';
    expect(draftOfActual(m)).toMatchObject({ actualDate: '2026-12-11', start: '16:35', end: '17:20', who: ['Student'], others: 'Aunt' });
  });

  it('works out the end time from the length that is pressed, on the same day only', () => {
    expect(endAfter('16:30', 45)).toBe('17:15');
    expect(endAfter('23:30', 60)).toBeNull();
    expect(endAfter('', 30)).toBeNull();
  });

  it('turns what is chosen into a request, and checks the obvious first', () => {
    const d = { actualDate: '2026-12-10', start: '16:35', end: '17:20', who: ['Tutor', 'Mentor'], others: '', participation: 'FULL', participationNote: '' };
    expect(payloadOfActual(d)).toMatchObject({ actualDate: '2026-12-10', start: '16:35', end: '17:20', attendees: ['Mentor', 'Tutor', 'Parent'], participation: 'FULL' });
    expect(attendeesOf({ ...d, participation: 'NONE' })).toEqual(['Mentor', 'Tutor']);
    expect(attendeesOf({ ...d, others: 'Parent A\nAunt' })).toEqual(['Mentor', 'Tutor', 'Parent A', 'Aunt']);
    expect(actualProblems(d)).toEqual([]);
    expect(actualProblems({ ...d, end: '16:00', who: [], participation: '' })).toEqual(['an end time after the start time', 'who attended', 'whether the parent took part']);
  });
});

describe('the exam record of the period', () => {
  const exams = (d: ReviewData) => text(form(ExamRecord, d));
  const exam = { id: 'e-1', subjectId: 'sub-en', subjectName: 'English', date: '2026-11-20', kind: 'EXAM', title: 'English unit 1', conducted: true as boolean | null, marksObtained: 45 as number | null, maxMarks: 60 as number | null, percentage: 75 as number | null, chapters: ['Tenses', 'Nouns'], portion: 'Chapters 1 and 2', weaknesses: 'Tenses', topicsToImprove: 'Past perfect', tutorSuggestions: 'Daily practice', mentorRemarks: null as string | null };

  it('says there are no exams, in the words of the specification, and invents nothing', () => {
    const t = exams(data());
    expect(t).toContain('No exam records available for this learning period.');
    expect(t).toContain('No exams to review');
  });

  it('shows every field of an exam, grouped by subject, and leaves out what was not written', () => {
    const t = exams(data({ exams: { items: [exam], message: null, warnings: [] } }));
    for (const part of ['English', 'English unit 1, Friday, 20 November 2026', 'Marks 45 of 60, 75%', 'Chapters: Tenses, Nouns', 'Portion: Chapters 1 and 2', 'Areas of weakness: Tenses', 'Topics to improve: Past perfect', 'Tutor suggestions: Daily practice', 'Mark as reviewed']) expect(t).toContain(part);
    expect(t).not.toContain('Mentor remarks');
  });

  it('shows an exam without marks as having none, and one not conducted as not conducted', () => {
    expect(exams(data({ exams: { items: [{ ...exam, marksObtained: null, maxMarks: null, percentage: null }], message: null, warnings: ['1 exam was sat and has no marks recorded yet.'] } }))).toContain('Marks not recorded. Chapters');
    expect(exams(data({ exams: { items: [{ ...exam, conducted: false, marksObtained: null, maxMarks: null, percentage: null }], message: null, warnings: [] } }))).toContain('Not conducted.');
    expect(exams(data({ exams: { items: [exam], message: null, warnings: ['1 exam was sat and has no marks recorded yet.'] } }))).toContain('1 exam was sat and has no marks recorded yet.');
  });

  it('shows that the exams were reviewed once the Mentor says so', () => {
    const d = data();
    (d.meeting as NonNullable<ReviewData['meeting']>).examsReviewed = { at: '2026-12-10T12:00:00.000Z', note: 'No exams this month' };
    const t = exams(d);
    expect(t).toContain('Reviewed');
    expect(t).toContain('No exams this month');
    expect(t).not.toContain('No exams to review');
  });
});

describe('goal evaluation', () => {
  const card = (g: ReviewGoal, canWork = true) => render(React.createElement(GoalCard, { g, draft: draftOfGoal(g), canWork, busy: false, onChange: noop, onRemove: noop }));

  it('has the fields of the specification for every goal, each on its own', () => {
    const t = text(card(goal()));
    for (const part of ['Read a page aloud', 'Expected learning outcome', 'Actual progress', 'Goal achieved?', 'Evidence or observation', 'Improvement areas', 'Remaining gaps', 'Remove this goal']) expect(t).toContain(part);
    expect((card(goal()).match(/type="radio"/g) ?? [])).toHaveLength(3);
  });

  it('offers yes, partially and no, and no single completed box', () => {
    expect(RESULT_CHOICES.map((r) => r[1])).toEqual(['Yes', 'Partially', 'No']);
    const t = card(goal());
    expect(t).not.toMatch(/type="checkbox"/);
  });

  it('shows an evaluated goal read only for someone who cannot change it', () => {
    const t = text(card(goal({ result: 'PARTIALLY', actualProgress: 'Reads short pages', evidence: 'Class work', remainingGaps: 'Long words' }), false));
    expect(t).toContain('Goal achieved: Partially');
    expect(t).toContain('Actual progress: Reads short pages');
    expect(t).toContain('Remaining gaps: Long words');
    expect(t).not.toContain('Remove this goal');
  });

  it('turns a goal into a request, and says what is missing', () => {
    const d = draftOfGoal(goal({ result: 'YES', actualProgress: 'Done', evidence: 'Test' }));
    expect(d).toMatchObject({ goal: 'Read a page aloud', result: 'YES', actualProgress: 'Done', evidence: 'Test' });
    expect(payloadOfGoal(d)).toMatchObject({ goal: 'Read a page aloud', result: 'YES', actualProgress: 'Done' });
    expect(payloadOfGoal(emptyGoalDraft()).result).toBeUndefined();
    expect(goalProblems(d)).toEqual([]);
    expect(goalProblems(emptyGoalDraft())).toEqual(['the planned goal', 'whether it was achieved', 'the actual progress']);
  });

  it('shows each subject with its own goals and its own result, worked out from the goals', () => {
    const d = data({ subjects: [subject({ goals: [goal({ id: 'a', result: 'YES', actualProgress: 'x' }), goal({ id: 'b', goal: 'Write five sentences', result: 'NO', actualProgress: 'y' })], tally: tally({ total: 2, yes: 1, no: 1, percent: 50, result: 'PARTIALLY' }) }), subject({ subjectId: 'sub-ma', subjectName: 'Mathematics', goals: [], tally: tally() })] });
    const html = form(GoalEvaluation, d);
    const t = text(html);
    expect(t).toContain('1 achieved, 1 not achieved');
    expect(t).toContain('No goals yet.');
    expect(t).toContain('Add a goal for English');
    expect((html.match(/data-testid="goal"/g) ?? []).length).toBe(2);
    expect(t).not.toContain('Take the goals from the learning plan'); // some goals already exist
  });

  it('offers to take the goals from the plan only when there are none', () => {
    expect(text(form(GoalEvaluation, data({ subjects: [subject({ goals: [], tally: tally() })] })))).toContain('Take the goals from the learning plan');
  });

  it('words a result and a tally plainly', () => {
    expect(resultLabel(null)).toBe('Not evaluated');
    expect(resultLabel('NO')).toBe('No');
    expect(tallyText(tally())).toBe('No goals yet');
    expect(tallyText(tally({ total: 3, yes: 1, partially: 1, unevaluated: 1 }))).toBe('1 achieved, 1 partly, 1 not evaluated');
  });
});

describe('improvement areas, remarks and observations', () => {
  it('lists the areas by subject and for the student as a whole, and offers a reason when there are none', () => {
    const d = data({ subjects: [subject({ improvementAreas: [{ id: 'a1', area: 'Past tense' }, { id: 'a2', area: 'Spelling' }] })], generalAreas: [{ id: 'a3', area: 'Homework routine' }] });
    const html = form(ImprovementAreas, d);
    expect((html.match(/data-testid="area"/g) ?? []).length).toBe(3);
    const t = text(html);
    expect(t).toContain('English: Past tense');
    expect(t).toContain('The student as a whole: Homework routine');
    expect(t).not.toContain('None needed');
    expect(text(form(ImprovementAreas, data()))).toContain('None needed');
  });

  it('has the remarks in separate fields, named as in the specification', () => {
    expect(REMARK_FIELDS.map((f) => f[1])).toEqual(['What improved', 'Mentor observations']);
    expect(EXPECTATION_FIELDS.map((f) => f[1])).toEqual(['Home practice', 'Parent involvement', 'Study routine', 'Attendance support', 'Other commitments']);
    expect(POST_MEETING_FIELDS.map((f) => f[1])).toEqual(['What the parent communicated', 'Parent concerns', 'Parent feedback', 'Agreed actions', 'Additional support required', 'Parent commitments', 'Follow-up requirements']);
    const t = text(form(ParentForm, data()));
    for (const [, label] of EXPECTATION_FIELDS) expect(t).toContain(label);
  });

  it('opens More from the start only when something is written there', () => {
    const group = (values: Record<string, string>) => render(React.createElement(FieldsGroup, { title: 'x', main: EXPECTATION_FIELDS.slice(0, 1), more: EXPECTATION_FIELDS.slice(1), values, canWork: true, onChange: noop }));
    expect(group({})).not.toMatch(/<details open/);
    expect(group({ expStudyRoutine: 'After dinner' })).toMatch(/<details open/);
  });

  it('asks what the parent said only after the meeting was held', () => {
    expect(text(form(ParentForm, data()))).not.toContain('What the parent communicated');
    const d = data();
    (d.meeting as NonNullable<ReviewData['meeting']>).conducted = true;
    for (const [, label] of POST_MEETING_FIELDS) expect(text(form(ParentForm, d))).toContain(label);
  });

  it('sends only the texts that were changed', () => {
    expect(changedFields({ a: 'x', b: 'y', c: '' }, { a: 'x ', b: 'z', c: '' })).toEqual({ b: 'z' });
    expect(changedFields({ a: 'x' }, { a: '' })).toEqual({ a: '' });
  });

  it('shows the fields read only for someone who may not change them', () => {
    const html = form(ObservationsForm, data({ canWork: false }));
    expect(text(html)).not.toContain('Save');
    expect(html).toContain('disabled=""');
  });

  it('shows the tutor feedback already in the system beside the tutor observation the Mentor records', () => {
    const d = data({ subjects: [subject({ tutorFeedback: [{ source: 'Class update', date: '2026-11-18', text: 'Attentive, needs practice' }], tutorObservation: { note: 'Reads fluently', recordedAt: '2026-12-09T10:00:00.000Z' } }), subject({ subjectId: 'sub-ma', subjectName: 'Mathematics' })] });
    const html = form(ObservationsForm, d);
    const t = text(html);
    expect(t).toContain('Class update: Attentive, needs practice');
    expect(t).toContain('Tutor observation, Mathematics');
    expect(html).toContain('Reads fluently');
  });
});

describe('the next plan', () => {
  it('has the same fields as the learning plan and the three kinds of goal, and says when it takes effect', () => {
    expect(NEXT_PLAN_KIND_CHOICES.map((k) => k[1])).toEqual(['New goals', 'Continued goals', 'Revised goals']);
    const d = data();
    const t = text(form(NextPlan, d));
    for (const part of ['Starts on Friday, 11 December 2026', 'Start from the current plan', 'Not written', 'Objectives', 'Topics', 'Expected outcome']) expect(t).toContain(part);
  });

  it('does not offer approval until every subject has its next plan', () => {
    const none = form(NextPlan, data());
    expect(none).toMatch(/<button[^>]*\sdisabled=""[^>]*>[^<]*Approve/);
    expect(text(none)).toContain('Write the plan for English first.');
    const written = form(NextPlan, data({ subjects: [subject({ nextPlan: { kind: 'CONTINUED', description: '', objectives: 'Keep reading', topics: 'Stories', outcomes: 'Reads alone' } })] }));
    expect(written).not.toMatch(/<button[^>]*\sdisabled=""[^>]*>[^<]*Approve/);
    expect(text(written)).not.toContain('Start from the current plan');
  });

  it('shows the approval once given', () => {
    const d = data();
    (d.meeting as NonNullable<ReviewData['meeting']>).nextPlanApproved = { at: '2026-12-10T12:00:00.000Z' };
    expect(text(form(NextPlan, d))).toContain('Approved');
  });

  it('starts a subject from the current plan or from what was written, and needs all three texts', () => {
    expect(draftOfNextPlan(subject())).toMatchObject({ kind: 'CONTINUED', description: '' });
    expect(draftOfNextPlan(subject({ nextPlan: { kind: 'REVISED', description: 'Focus on essays', objectives: 'o', topics: 't', outcomes: 'x' } }))).toEqual({ kind: 'REVISED', description: '', objectives: 'Focus on essays\no', topics: 't', outcomes: 'x' });
    expect(nextPlanProblems({ kind: 'NEW', description: ' ', objectives: '', topics: '', outcomes: '' })).toEqual(['objectives', 'topics', 'expected outcome']);
  });

  it('works out the first day of the next period', () => {
    expect(dayAfter('2026-12-10')).toBe('2026-12-11');
    expect(dayAfter('2026-12-31')).toBe('2027-01-01');
    expect(dayAfter('2028-02-28')).toBe('2028-02-29');
  });
});

describe('the list of parts, and completing the review', () => {
  const KEYS = ['CONDUCTED', 'ACTUAL_TIME', 'EXAMS_REVIEWED', 'GOALS_EVALUATED', 'IMPROVEMENT_AREAS', 'PARENT_RECORDED', 'OBSERVATIONS', 'NEXT_PLAN', 'NEXT_PLAN_APPROVED'];
  const rows = (...open: string[]) => KEYS.map((key) => ({ key, label: key, done: !open.includes(key), detail: `${key} missing` }));
  const list = (over: Partial<ReviewData>) => render(React.createElement(ReviewList, { d: data(over), busy: false, onOpen: noop, onComplete: noop }));

  it('shows one line for each part, and what is missing only where something is', () => {
    const html = list({ checklist: rows('GOALS_EVALUATED', 'NEXT_PLAN_APPROVED') });
    const t = text(html);
    expect((html.match(/data-testid="review-part"/g) ?? [])).toHaveLength(6);
    expect(t).toContain('4 of 6 done');
    expect(t).toContain('GOALS_EVALUATED missing');
    expect(t).toContain('NEXT_PLAN_APPROVED missing');
    expect(t).not.toContain('OBSERVATIONS missing');
    expect(t).toContain('2 left to do.');
  });

  it('covers every item the server asks for, so nothing can be missing without a place to record it', () => {
    for (const key of KEYS.slice(2)) expect(reviewParts(data({ checklist: rows(key) })).filter((p) => !p.done)).toHaveLength(1);
  });

  it('fills only the button of the next part, and only after the meeting is recorded', () => {
    const filled = (html: string) => [...html.matchAll(/<button[^>]*aria-label="([^"]*)"[^>]*>/g)].filter((x) => x[0].includes('bg-brand-600')).map((x) => x[1]);
    expect(filled(list({ checklist: rows('AREAS', 'IMPROVEMENT_AREAS', 'OBSERVATIONS') }))).toEqual(['Edit Areas to improve']);
    expect(filled(list({ checklist: rows('CONDUCTED', 'ACTUAL_TIME', 'IMPROVEMENT_AREAS') }))).toEqual([]);
  });

  it('keeps the complete button off until the server says every item is recorded', () => {
    expect(list({ checklist: rows('CONDUCTED'), canComplete: false })).toMatch(/<button[^>]*\sdisabled=""[^>]*>[^<]*Complete the review/);
    expect(text(list({ checklist: rows('CONDUCTED'), canComplete: false }))).toContain('Record the meeting first.');
    expect(list({ checklist: rows(), canComplete: true })).not.toMatch(/<button[^>]*\sdisabled=""[^>]*>[^<]*Complete the review/);
    const view = text(list({ canWork: false }));
    expect(view).not.toContain('Complete the review');
    expect(view).toContain('View');
  });
});

describe('the words', () => {
  it('writes no dashes or emoji in its copy', () => {
    const d = data({ subjects: [subject({ improvementAreas: [{ id: 'a', area: 'x' }] })] });
    const all = [
      render(React.createElement(ReviewDashboard, { d })), render(React.createElement(ScheduleForm, { onSubmit: noop })), render(React.createElement(ReviewMoveForm, { d, onSubmit: noop })), render(React.createElement(ReviewCancelForm, { onSubmit: noop, onKeep: noop })),
      ...[MeetingForm, ExamRecord, GoalEvaluation, ImprovementAreas, ParentForm, ObservationsForm, NextPlan].map((C) => form(C, d)),
      render(React.createElement(ReviewList, { d, busy: false, onOpen: noop, onComplete: noop })),
    ].map(text).join(' ') + [...PARTICIPATION_CHOICES.map((p) => p[1]), ...RESULT_CHOICES.map((r) => r[1]), ...NEXT_PLAN_KIND_CHOICES.map((k) => k[1])].join(' ');
    expect(all).not.toMatch(/[–—]/);
    expect(all).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(Object.keys(MEETING_TONE)).toHaveLength(7);
    expect(timeLabel(null, null)).toBe('No time set');
    expect(percentLabel(null)).toBe('Not available');
    expect(percentLabel(70)).toBe('70%');
  });
});

describe('the review meeting needs only a date and a start time', () => {
  it('shows a meeting with no end time as starting at its time', () => {
    const { timeLabel } = require('./review-view');
    expect(timeLabel(1020, null)).toBe('starts 5:00 PM');
    expect(timeLabel(1020, 1080)).toBe('5:00 PM to 6:00 PM');
    expect(timeLabel(null, null)).toBe('No time set');
  });
});
