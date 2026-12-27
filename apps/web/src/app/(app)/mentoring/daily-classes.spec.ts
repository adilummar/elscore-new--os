import { readFileSync } from 'fs';
import { join } from 'path';

import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { fetchApi } from '@/lib/api/client';

import { tutorPortalApiAction } from '../tutor-portal/actions';
import { ClassFilters, ClassUpdateForm, ClassUpdateStep, MyClassCard } from '../tutor-portal/TutorClasses';
import { classGroup, openingFilter, shortStep, stepsLeft, workspaceTab } from '../tutor-portal/class-updates-view';
import { EarningsView } from '../tutor-portal/TutorEarnings';
import { firstDay, leadingBlanks, monthOf, payEntries, shiftMonth } from '../tutor-portal/earnings-view';

import {
  ACTIVITIES, ClassItem, EarningsData, STATE_CHOICES, STATE_TONE, TUTOR_CONFIRMATION_LABELS, UpdateDraft, VERIFICATION_LABELS, draftFromClass, hoursText, payloadOfUpdate, toggleActivity, updateProblems,
} from './class-view';
import { ClassCard, ClassReview, RescheduleForm } from './students/[id]/DailyClassesPanel';

jest.mock('@/lib/api/client', () => ({ fetchApi: jest.fn() }));

const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const noop = () => undefined;

const item = (over: Partial<ClassItem> = {}): ClassItem => ({
  key: 'as-class-1~2026-11-09~900', sessionId: null, activationId: 'act-1', studentName: 'Synthetic Student A', subjectId: 'sub-en', subjectName: 'English', tutorProfileId: 'tp-1', tutorName: 'Meera Thomas',
  date: '2026-11-09', startMinute: 900, endMinute: 960, scheduledMinutes: 60, moved: false, status: 'SCHEDULED', state: 'SCHEDULED', stateLabel: 'Scheduled', reminder: null, tutorConfirmation: 'NOT_SENT',
  mentorVerification: 'PENDING', update: null,
  checklist: [{ key: 'REMINDER', label: 'Tutor class reminder', done: false, detail: 'Not prepared' }, { key: 'UPDATE', label: 'Class update from the tutor', done: false, detail: 'Not submitted' }],
  mentorRemarks: null, returned: null, verified: null, sla: null, ...over,
});
const submitted = (over: Partial<ClassItem> = {}) => item({
  sessionId: 'sess-1', status: 'AWAITING_MENTOR_VERIFICATION', state: 'AWAITING_MENTOR_VERIFICATION', stateLabel: 'Awaiting Mentor verification',
  update: {
    conducted: true, actualStartMinute: 905, actualEndMinute: 970, actualMinutes: 65, subjectCovered: 'English', topicsCovered: 'Tenses', attendance: 'PRESENT', participation: 'GOOD', classNotes: 'Calm class',
    notConductedReason: null, activities: ['QUIZ', 'OTHER'], otherActivity: 'Role play', evaluationRemarks: 'Attentive, needs practice', coveredRemarks: 'Chapter 3, exercise 2', voice: { sentAt: '2026-11-09T11:30:00.000Z', receivedAt: null, remarks: null }, submittedAt: '2026-11-09T11:35:00.000Z',
  },
  warnings: ['The tutor has not confirmed sharing the voice recording.'], ...over,
});

describe('the Mentor class card', () => {
  const card = (c: ClassItem, canWork = true) => renderToStaticMarkup(React.createElement(ClassCard, { c, canWork, onPrepare: noop, onSend: noop, onReschedule: noop, onReview: noop }));

  it("shows the student, subject, tutor, date, times, scheduled duration, tutor confirmation, class status and Mentor verification", () => {
    const t = text(card(item()));
    for (const part of ['English', '3:00 PM to 4:00 PM', 'Synthetic Student A', 'Meera Thomas', 'Monday, 9 November 2026', '1 h', 'No reminder sent', 'Not verified', 'Scheduled']) expect(t).toContain(part);
  });

  it("lists the checklist with each item pending until it is really done", () => {
    const markup = card(item({ checklist: [{ key: 'REMINDER', label: 'Tutor class reminder', done: true, detail: 'Sent' }, { key: 'UPDATE', label: 'Class update from the tutor', done: false, detail: '' }] }));
    expect(text(markup)).toContain('Tutor class reminder: done');
    expect(text(markup)).toContain('Class update from the tutor: pending');
  });

  it('offers reminder and reschedule actions to the Mentor for a class not yet reported, and nothing to verify', () => {
    const markup = text(card(item()));
    for (const a of ['Prepare reminder', 'Send reminder', 'Reschedule']) expect(markup).toContain(a);
    expect(markup).not.toContain('Review and verify');
  });

  it('offers the review once the tutor has submitted, and no reminder or reschedule any more', () => {
    const markup = text(card(submitted()));
    expect(markup).toContain('Review and verify');
    expect(markup).not.toContain('Send reminder');
    expect(markup).not.toContain('Reschedule');
  });

  it('shows someone who may not work the class no actions except viewing the update', () => {
    const markup = text(card(submitted(), false));
    expect(markup).not.toContain('Prepare reminder');
    expect(markup).not.toContain('Review and verify');
    expect(markup).toContain('View update');
    expect(text(card(item(), false))).not.toContain('Prepare reminder');
  });

  it('shows the response clock, how late it is, and why a class was returned', () => {
    const markup = text(card(submitted({ sla: { state: 'BREACHED', label: 'SLA breached', dueAt: '2026-11-10T04:30:00.000Z', overdueMinutes: 45 }, returned: { reason: 'Add the topics', kind: 'CORRECTION' } })));
    expect(markup).toContain('SLA breached, 45 min overdue');
    expect(markup).toContain('Returned to the tutor: Add the topics');
  });

  it('marks a moved class and names every state', () => {
    expect(text(card(item({ moved: true, status: 'RESCHEDULED', state: 'RESCHEDULED', stateLabel: 'Rescheduled' })))).toContain('Moved');
    expect(STATE_CHOICES.map((s) => s[1])).toEqual(['Scheduled', 'Reminder pending', 'Reminder sent', 'Awaiting tutor update', 'Awaiting Mentor verification', 'Returned for correction', 'Verified', 'Not conducted', 'Rescheduled', 'Cancelled']);
    expect(Object.keys(STATE_TONE)).toHaveLength(10);
    expect(TUTOR_CONFIRMATION_LABELS.ACKNOWLEDGED).toBe('Acknowledged by the tutor');
    expect(VERIFICATION_LABELS.VERIFIED).toBe('Verified');
  });
});

describe('the Mentor review of a class', () => {
  const review = (c: ClassItem, canWork = true) => renderToStaticMarkup(React.createElement(ClassReview, { c, canWork, onClose: noop, onNotes: noop, onVerify: noop, onReturn: noop, onAdjust: noop }));

  it("shows the tutor's update, the activities, and the remarks an older update kept apart", () => {
    const t = text(review(submitted()));
    for (const part of ['Class conducted Yes', 'Actual time 3:05 PM to 4:10 PM (1 h 5 min)', 'Topics covered Tenses', 'Attendance Present', 'Participation Good', 'Quiz, Other: Role play', 'Remarks Attentive, needs practice', 'Topics covered remarks Chapter 3, exercise 2', 'Additional remarks Calm class']) expect(t).toContain(part);
  });

  it('shows the checklist, the warnings before verifying, and every decision the Mentor can make', () => {
    const t = text(review(submitted()));
    expect(t).toContain('Before you verify');
    expect(t).toContain('The tutor has not confirmed sharing the voice recording.');
    for (const a of ['Verify class', 'Return to tutor for correction', 'Mark incomplete', 'Save remarks', 'Confirm the voice update arrived', 'Verified minutes']) expect(t).toContain(a);
  });

  it('says plainly when the tutor has submitted nothing, and still lets the Mentor decide', () => {
    const t = text(review(item({ sessionId: 's' })));
    expect(t).toContain('The tutor has not submitted an update for this class.');
    expect(t).toContain('The tutor has not reported this class.');
    expect(t).toContain('Did the class take place?');
    expect(t).toContain('Verify class');
  });

  it('a class that was not conducted is confirmed, not verified for pay', () => {
    const c = submitted({ update: { ...submitted().update!, conducted: false, notConductedReason: 'Student unwell', actualStartMinute: null, actualEndMinute: null, actualMinutes: null, activities: [] } });
    const t = text(review(c));
    expect(t).toContain('Reason not conducted Student unwell');
    expect(t).toContain('Confirm class not conducted');
    expect(t).not.toContain('Verified minutes');
  });

  it('a verified class can be corrected only with a reason, and says payroll history is kept', () => {
    const c = submitted({ status: 'VERIFIED', state: 'VERIFIED', stateLabel: 'Verified', verified: { at: '2026-11-09T12:30:00.000Z', minutes: 65 }, warnings: [] });
    const t = text(review(c));
    expect(t).toContain('Verified for 1 h 5 min.');
    expect(t).toContain('Record correction');
    expect(t).not.toContain('Verify class');
    expect(t).not.toContain('Return to tutor');
  });

  it('shows no decision to someone who may not work the class', () => {
    const t = text(review(submitted(), false));
    expect(t).not.toContain('Verify class');
    expect(t).not.toContain('Save remarks');
    expect(t).toContain('Topics covered Tenses');
  });
});

describe('the reschedule form', () => {
  it('asks for the new date, times and a reason, and says what is checked and kept', () => {
    const t = text(renderToStaticMarkup(React.createElement(RescheduleForm, { c: item(), onSubmit: noop, onCancel: noop })));
    for (const part of ['Reschedule English on Monday, 9 November 2026, 3:00 PM to 4:00 PM', 'New date', 'New start', 'New end', 'Reason required', 'The tutor is told in the app']) expect(t.toLowerCase()).toContain(part.toLowerCase());
    expect(renderToStaticMarkup(React.createElement(RescheduleForm, { c: item(), onSubmit: noop, onCancel: noop }))).toMatch(/<button[^>]*\sdisabled=""[^>]*>Move the class/);
  });
});

describe('the tutor class update form', () => {
  const empty = draftFromClass(item());
  const form = (d: UpdateDraft, error: string | null = null) => renderToStaticMarkup(React.createElement(ClassUpdateForm, { c: item(), draft: d, error, onChange: noop, onSubmit: noop, onCancel: noop }));
  const good: UpdateDraft = { ...empty, held: 'OTHER_TIME', actualStart: '15:05', actualEnd: '16:10', topicsCovered: 'Tenses', portionsCompleted: 'Chapter 3', homework: 'Worksheet 4', remarks: 'Did well' };

  it('starts empty and asks first whether the class was held on time, filling nothing in for the tutor', () => {
    expect(empty).toMatchObject({ held: '', actualStart: '', actualEnd: '', topicsCovered: '', activities: [] });
    const markup = form(empty);
    expect(text(markup)).toContain('Was the class held on time? Yes, on time No, at a different time Class did not happen?');
    expect(text(markup)).not.toContain('Actual start time');
    expect(markup).toMatch(/<button[^>]*\sdisabled=""[^>]*>Submit class update/);
    expect(text(markup)).toContain('Still needed: say whether the class was held on time.');
  });

  it('leaves a class that did not happen to the Mentor, who reschedules it', () => {
    const markup = form(empty);
    expect((markup.match(/type="radio"/g) ?? []).length).toBe(2);
    expect(text(markup)).toContain('Ask your Mentor to reschedule it.');
    expect(text(markup)).not.toContain('not conducted');
  });

  it('asks for the times only when the class ran at a different time', () => {
    const t = text(form(good));
    for (const part of ['Actual start time', 'Actual end time', 'Actual teaching duration 1 h 5 min']) expect(t).toContain(part);
    const onTime = { ...good, held: 'ON_TIME' as const, actualStart: '', actualEnd: '' };
    expect(text(form(onTime))).not.toMatch(/Actual (start|end|teaching)/);
    expect(updateProblems(onTime)).toEqual([]);
    expect(form(onTime)).not.toMatch(/<button[^>]*\sdisabled=""[^>]*>Submit class update/);
  });

  it('keeps the form short, with one remark', () => {
    const t = text(form(good));
    for (const part of ['Topics covered', 'Portions completed', 'Homework or assignments given', 'Post-class activities', 'Remarks']) expect(t).toContain(part);
    for (const gone of ['Subject covered', 'Attendance', 'participation', 'Chapters', 'evaluation', 'Additional remarks']) expect(t).not.toContain(gone);
    expect((t.match(/Remarks/g) ?? []).length).toBe(1);
  });

  it('lets several activities be chosen, with all thirteen on offer, and asks for a description when Other is ticked', () => {
    expect(ACTIVITIES).toHaveLength(13);
    const markup = form({ ...good, activities: ['QUIZ', 'REVISION'] });
    expect((markup.match(/type="checkbox"/g) ?? []).length).toBe(13); // thirteen activities
    expect((markup.match(/checked=""/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(text(markup)).not.toContain('Describe the other activity');
    expect(text(form({ ...good, activities: ['OTHER'] }))).toContain('Describe the other activity required');
    expect(updateProblems({ ...good, activities: ['OTHER'] })).toEqual(['a description of the other activity']);
    expect(toggleActivity(['QUIZ'], 'REVISION')).toEqual(['QUIZ', 'REVISION']);
    expect(toggleActivity(['QUIZ', 'REVISION'], 'QUIZ')).toEqual(['REVISION']);
  });

  it('leaves the voice recording to the class workspace, so it is ticked in one place', () => {
    const t = text(form(good));
    expect(t).not.toMatch(/voice/i);
    expect(form(good)).not.toContain('type="file"');
    expect(form(good)).not.toContain('audio');
  });

  it('says what is still missing, and what submitting does and does not do', () => {
    expect(updateProblems({ ...good, actualEnd: '15:00' })).toEqual(['an end time after the start time']);
    expect(updateProblems({ ...good, topicsCovered: ' ', remarks: '' })).toEqual(['the topics covered', 'your remarks']);
    expect(updateProblems({ ...good, actualStart: '' })).toEqual(['the actual start and end times', 'the topics covered'].slice(0, 1));
    expect(text(form(good))).toContain('The Mentor decides whether the class counts. You are paid once it is verified and your steps are done.');
  });

  it('turns the draft into the request the server expects', () => {
    const sent = { conducted: true, topicsCovered: 'Tenses', portionsCompleted: 'Chapter 3', homework: 'Worksheet 4', activities: ['QUIZ', 'OTHER'], otherActivity: 'Role play', evaluationRemarks: 'Did well' };
    const filled = { ...good, activities: ['QUIZ', 'OTHER'], otherActivity: 'Role play' };
    expect(payloadOfUpdate(filled, item())).toEqual({ ...sent, actualStart: '15:05', actualEnd: '16:10' });
    // On time sends the scheduled times, whatever was typed before the answer changed.
    expect(payloadOfUpdate({ ...filled, held: 'ON_TIME' }, item())).toEqual({ ...sent, actualStart: '15:00', actualEnd: '16:00' });
  });

  it('shows a correction of an earlier update with what was submitted', () => {
    const d = draftFromClass(submitted());
    expect(d).toMatchObject({ held: 'OTHER_TIME', actualStart: '15:05', actualEnd: '16:10', topicsCovered: 'Tenses', remarks: 'Attentive, needs practice\nChapter 3, exercise 2\nCalm class', activities: ['QUIZ', 'OTHER'], otherActivity: 'Role play' });
    const update = submitted().update!;
    expect(draftFromClass(item({ update: { ...update, actualStartMinute: 900, actualEndMinute: 960, coveredRemarks: null, classNotes: 'None' } }))).toMatchObject({ held: 'ON_TIME', actualStart: '', actualEnd: '', remarks: 'Attentive, needs practice' });
    expect(draftFromClass(item({ update: { ...update, conducted: false } })).held).toBe('');
  });

  it('shows a server refusal beside the form', () => {
    expect(form(good, 'This class has already been verified, so it cannot be changed here.')).toContain('role="alert"');
  });
});

describe('my classes', () => {
  const card = (c: ClassItem) => renderToStaticMarkup(React.createElement(MyClassCard, { c, onOpen: noop }));
  const step = (c: ClassItem) => renderToStaticMarkup(React.createElement(ClassUpdateStep, { c, onSent: jest.fn() }));

  it('has one button, which opens the class with its update and every other step', () => {
    expect((card(item()).match(/<button/g) ?? []).length).toBe(1);
    expect(text(card(item()))).toContain('Open class');
    expect(card(item({ status: 'CANCELLED', state: 'CANCELLED' }))).not.toContain('<button');
  });

  it('shows the form until the update is sent, then one line with a way to correct it', () => {
    expect(step(item())).toContain('data-testid="update-form"');
    expect(text(step(item()))).not.toContain('Cancel');
    const sent = step(item({ status: 'AWAITING_MENTOR_VERIFICATION', state: 'AWAITING_MENTOR_VERIFICATION', update: submitted().update }));
    expect(sent).not.toContain('data-testid="update-form"');
    expect(text(sent)).toBe('Class update Sent Correct update');
    expect(text(step(item({ status: 'VERIFIED', state: 'VERIFIED', update: submitted().update })))).toBe('Class update Sent');
  });

  it('opens the form again for a class that was returned, with the Mentor\'s reason on the card', () => {
    const returned = card(item({ status: 'RETURNED_FOR_CORRECTION', state: 'RETURNED_FOR_CORRECTION', stateLabel: 'Returned for correction', returned: { reason: 'Add the topics', kind: 'CORRECTION' }, update: submitted().update }));
    expect(text(returned)).toContain('Sent back to you Mentor: Add the topics');
    expect(step(item({ status: 'RETURNED_FOR_CORRECTION', state: 'RETURNED_FOR_CORRECTION', update: submitted().update }))).toContain('What did you change?');
  });

  it('offers no update for a class that is already verified, and shows the verified time', () => {
    const t = text(card(item({ status: 'VERIFIED', state: 'VERIFIED', stateLabel: 'Verified', verified: { at: '2026-11-09T12:00:00.000Z', minutes: 60 } })));
    expect(t).toContain('Mentor verified 1 h');
    expect(step(item({ status: 'VERIFIED', state: 'VERIFIED' }))).not.toContain('<button');
  });
});

describe('when a class is consumed for the tutor', () => {
  const card = (over: Partial<ClassItem>) => text(renderToStaticMarkup(React.createElement(MyClassCard, { c: item({ update: submitted().update, ...over }), onOpen: noop })));
  const verified = { status: 'VERIFIED', state: 'VERIFIED', stateLabel: 'Verified', consumption: 'CONSUMED', verified: { at: '2026-11-09T12:00:00.000Z', minutes: 60 } } as Partial<ClassItem>;

  it('is not consumed while the tutor has steps left, even after the Mentor verified', () => {
    const t = card({ ...verified, tutorPay: 'WAITING_FOR_TUTOR', blockers: ['Sharing the voice recording in the group has not been confirmed.'] });
    expect(t).toContain('Finish your steps');
    expect(t).toContain('Tick voice recording shared');
    expect(t).not.toContain('Consumed');
  });

  it('is consumed once both sides are done', () => {
    expect(card({ ...verified, tutorPay: 'RECORDED', blockers: [] })).toContain('Consumed');
  });

  it('waits for the Mentor when the tutor finished first', () => {
    expect(card({ status: 'AWAITING_MENTOR_VERIFICATION', state: 'AWAITING_MENTOR_VERIFICATION', consumption: 'NOT_CONSUMED', tutorPay: 'WAITING_FOR_MENTOR', blockers: [] })).toContain('With your Mentor');
  });

  it('puts every class state in one group', () => {
    const at = (state: ClassItem['state'], over: Partial<ClassItem> = {}) => classGroup(item({ state, ...over }));
    expect([at('AWAITING_TUTOR_UPDATE'), at('RETURNED_FOR_CORRECTION'), at('AWAITING_MENTOR_VERIFICATION', { blockers: ['x'] })]).toEqual(['YOURS', 'YOURS', 'YOURS']);
    expect([at('SCHEDULED'), at('REMINDER_PENDING'), at('REMINDER_SENT'), at('RESCHEDULED')]).toEqual(Array(4).fill('UPCOMING'));
    expect([at('CANCELLED'), at('NOT_CONDUCTED'), at('VERIFIED', { tutorPay: 'NONE' })]).toEqual(Array(3).fill('CLOSED'));
  });

  it('starts on the reminder until the class is held, and on the steps after class from then on', () => {
    expect([item({ state: 'AWAITING_TUTOR_UPDATE' }), item({ state: 'AWAITING_MENTOR_VERIFICATION' }), item()].map(workspaceTab)).toEqual(['after', 'after', 'before']);
  });

  it('names the update as the step left before the server lists any, and never twice', () => {
    expect(stepsLeft(item({ state: 'AWAITING_TUTOR_UPDATE' }))).toEqual(['Send class update']);
    expect(stepsLeft(item({ state: 'AWAITING_TUTOR_UPDATE', blockers: ['The tutor class update has not been submitted.'] }))).toEqual(['Send class update']);
    expect(stepsLeft(item())).toEqual([]);
    expect(card({ update: null, state: 'AWAITING_TUTOR_UPDATE' })).toContain('Send class update');
  });

  it('opens on the classes that need the tutor, or on all of them', () => {
    const classes = [item({ state: 'AWAITING_TUTOR_UPDATE' }), item({ key: 'b' })];
    expect(openingFilter(classes)).toBe('YOURS');
    expect(openingFilter([classes[1]])).toBe('ALL');
    expect(text(renderToStaticMarkup(React.createElement(ClassFilters, { classes, value: 'YOURS', onChange: noop })))).toBe('Finish your steps 1 With your Mentor 0 Consumed 0 All classes 2');
  });

  it('shortens every step the server can send, and keeps one it does not know', () => {
    // The sentences come from the API itself, so a change of wording there fails here.
    const api = readFileSync(join(__dirname, '../../../../../api/src/modules/mentoring/class-workspace.ts'), 'utf8');
    const steps = [...(api.match(/export function verificationBlockers[\s\S]*?return out;\s*}\s*/)?.[0] ?? '').matchAll(/out\.push\(['`](.+?)['`]\);/g)]
      .map((m) => m[1].replace('${MIN_ACTIVITIES}', '3').replace(/\$\{f\.\w+\}/, '1')).filter((m) => !m.startsWith('The class has not been recorded'));
    expect(steps.map(shortStep)).toEqual(['Send class update', 'Tick voice recording shared', 'Add activities (1 of 3)', 'Confirm activities shared (1 of 3)']);
    expect(shortStep('Something new.')).toBe('Something new.');
  });
});

describe('my completed classes and earnings', () => {
  const data: EarningsData = {
    from: '2026-11-09', to: '2026-11-11',
    verified: [
      { sessionId: 's1', date: '2026-11-09', subject: 'English', scheduledMinutes: 60, actualMinutes: 60, verifiedMinutes: 60, estimatedAmount: 50, currency: 'INR', payroll: null, adjustments: [] },
      { sessionId: 's2', date: '2026-11-10', subject: 'English', scheduledMinutes: 60, actualMinutes: 60, verifiedMinutes: 60, estimatedAmount: null, currency: null,
        payroll: { period: '2026-11-01 to 2026-11-30', runStatus: 'FINALIZED', paymentStatus: 'PAID', amount: 50, currency: 'INR', paidAt: '2026-12-05T00:00:00.000Z' }, adjustments: [{ at: '2026-11-20T00:00:00.000Z', deltaMinutes: -15, reason: 'Ended early', appliedToRecord: false }] },
    ],
    pending: [{ sessionId: 's3', date: '2026-11-11', subject: 'English', scheduledMinutes: 90, actualMinutes: 90, status: 'AWAITING_MENTOR_VERIFICATION', pendingMinutes: 90 }],
    totals: { verifiedMinutes: 120, pendingMinutes: 90, estimatedAmount: 50, classesWithoutRate: 1 },
    note: 'The amount is an estimate from the hourly rate in force on each class date. The amount that is paid comes from the payroll run.',
  };
  const view = text(renderToStaticMarkup(React.createElement(EarningsView, { data })));

  const html = renderToStaticMarkup(React.createElement(EarningsView, { data }));

  it('shows consumed time, time waiting on the tutor and time waiting on the Mentor apart', () => {
    expect(view).toContain('Consumed 2 h INR 50.00');
    expect(view).toContain('Finish your steps 0 min');
    expect(view).toContain('With your Mentor 1 h 30 min');
    expect(view).toContain('Classes with no rate set: 1.');
  });

  it('names each day with a class in words, so colour is never the only sign', () => {
    expect(html).toContain('aria-label="Monday, 9 November 2026: 1 h consumed"');
    expect(html).toContain('aria-label="Wednesday, 11 November 2026: 1 h 30 min with your mentor"');
  });

  it('opens on the latest class when nothing waits on the tutor, and on the first day that does otherwise', () => {
    expect(firstDay(payEntries(data))).toBe('2026-11-11');
    const waiting = { ...data, pending: ['2026-11-12', '2026-11-10'].map((date, n) => ({ ...data.pending[0], sessionId: `w${n}`, date, status: n ? 'WAITING_FOR_TUTOR_STEPS' : 'RETURNED_FOR_CORRECTION' })) };
    expect(firstDay(payEntries(waiting))).toBe('2026-11-10');
    expect(renderToStaticMarkup(React.createElement(EarningsView, { data: waiting }))).toContain('href="/tutor-portal/class-updates?date=2026-11-10"');
    expect(firstDay([])).toBeNull();
  });

  it('shows what payroll did with a class, a missing rate and a correction on the chosen day', () => {
    const day = (i: number) => text(renderToStaticMarkup(React.createElement(EarningsView, { data: { ...data, verified: [data.verified[i]], pending: [] } })));
    expect(day(0)).toContain('INR 50.00 estimate. Not in payroll yet');
    expect(day(1)).toContain('No rate set. Paid Sat 5 Dec, INR 50.00 (2026-11-01 to 2026-11-30)');
    expect(day(1)).toContain('Correction -15 min: Ended early');
  });

  it('says plainly when the month has no classes', () => {
    const none = text(renderToStaticMarkup(React.createElement(EarningsView, { data: { ...data, verified: [], pending: [], totals: { verifiedMinutes: 0, pendingMinutes: 0, estimatedAmount: 0, classesWithoutRate: 0 } } })));
    expect(none).toContain('No classes to show this month.');
  });

  it('moves by whole months, over a year end and a leap February', () => {
    expect(monthOf('2026-12-27')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(monthOf('2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect([shiftMonth('2026-12-01', 1), shiftMonth('2027-01-01', -1), shiftMonth('2027-01-31', 1)]).toEqual(['2027-01-01', '2026-12-01', '2027-02-01']);
    expect([leadingBlanks('2026-12-01'), leadingBlanks('2026-11-01')]).toEqual([1, 6]);
  });
});

describe('the tutor portal bridge', () => {
  const mocked = fetchApi as jest.Mock;
  beforeEach(() => mocked.mockReset());

  it('forwards only the tutor portal routes it knows, and refuses everything else without calling the API', async () => {
    mocked.mockResolvedValue({ ok: 1 });
    await expect(tutorPortalApiAction('/tutor-portal/classes?from=2026-11-09&to=2026-11-15')).resolves.toMatchObject({ ok: true });
    await expect(tutorPortalApiAction('/tutor-portal/earnings?from=2026-11-01&to=2026-11-30')).resolves.toMatchObject({ ok: true });
    await expect(tutorPortalApiAction('/tutor-portal/classes/as-class-1~2026-11-09~900/update', 'PUT', { conducted: false })).resolves.toMatchObject({ ok: true });
    mocked.mockClear();
    for (const bad of ['/mentoring/classes/x/verify', '/tutor-portal/classes?from=2026-11-09&to=2026-11-15&tutor=x', '/tutor-portal/classes/../x/update', '/tutor-portal/classes/x/update', '/tutor-portal/me', 'https://evil.test/tutor-portal/classes?from=2026-11-09&to=2026-11-15']) {
      await expect(tutorPortalApiAction(bad, 'PUT', {})).resolves.toMatchObject({ ok: false });
    }
    await expect(tutorPortalApiAction('/tutor-portal/classes?from=2026-11-09&to=2026-11-15', 'PUT', {})).resolves.toMatchObject({ ok: false }); // a read is never a write
    await expect(tutorPortalApiAction('/tutor-portal/classes/as-class-1~2026-11-09~900/update', 'GET')).resolves.toMatchObject({ ok: false });
    expect(mocked).not.toHaveBeenCalled();
  });
});

describe('the words', () => {
  it('writes no dashes or emoji in its copy, and names durations plainly', () => {
    const all = [text(renderToStaticMarkup(React.createElement(ClassCard, { c: submitted(), canWork: true, onPrepare: noop, onSend: noop, onReschedule: noop, onReview: noop }))), ...STATE_CHOICES.map((s) => s[1]), ...Object.values(TUTOR_CONFIRMATION_LABELS), ...Object.values(VERIFICATION_LABELS), ...ACTIVITIES.map((a) => a[1])].join(' ');
    expect(all).not.toMatch(/[–—]/);
    expect(all).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(hoursText(90)).toBe('1 h 30 min');
    expect(hoursText(45)).toBe('45 min');
    expect(hoursText(120)).toBe('2 h');
  });
});
