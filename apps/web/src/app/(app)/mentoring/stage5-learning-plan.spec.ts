import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { PlanDates, ReviewMeetingCard, SubjectPlanCard } from './students/[id]/LearningPlanPanel';
import { LearningPlanData, LearningPlanSubject, OVERALL_LABELS, draftOf, formatDate, isDirty, payloadOf, saveProblem, subjectDraftOf } from './learning-plan-view';

const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const noop = () => undefined;
const MEETING = '2026-12-10';

const subject = (over: Partial<LearningPlanSubject> = {}): LearningPlanSubject => ({
  subjectId: 'sub-ma', subjectName: 'Mathematics', gradeName: 'Grade 10', status: 'COMPLETE',
  plan: { description: '', objectives: 'Algebra', topics: 'Equations', outcomes: 'Solves Grade 10 problems', startsOn: '2026-11-10', endsOn: MEETING }, ...over,
});
const data = (over: Partial<LearningPlanData> = {}): LearningPlanData => ({
  student: { id: 'stu-1', name: 'Synthetic Student A' }, status: 'DRAFT', planStatus: 'DRAFT', period: { startsOn: '2026-11-10', endsOn: MEETING }, meeting: null,
  problems: [], subjects: [subject()], stageStatus: 'IN_PROGRESS', canEdit: true, ...over,
});

describe('the one start and end date', () => {
  const html = (canEdit: boolean, over: Partial<LearningPlanData> = {}) => renderToStaticMarkup(React.createElement(PlanDates, { draft: draftOf(data(over)), latest: over.meeting?.date, canEdit, onChange: noop }));

  it('are two date fields for the whole plan, and the end cannot pass the review meeting', () => {
    expect(html(true).match(/type="date"/g)).toHaveLength(2);
    expect(text(html(true))).toBe('Start date End date');
    expect(html(true)).toContain('value="2026-11-10"');
    expect(html(true, { meeting: { id: 'm1', date: MEETING } })).toContain(`max="${MEETING}"`);
  });

  it('are plain text for everyone else', () => {
    expect(text(html(false))).toBe('Start date 10 Nov 2026 End date 10 Dec 2026');
    expect(text(html(false, { period: { startsOn: null, endsOn: null } }))).toBe('Start date Not set End date Not set');
  });
});

describe('a subject of the plan', () => {
  const card = (s: LearningPlanSubject, canEdit = true) => renderToStaticMarkup(React.createElement(SubjectPlanCard, { subject: s, draft: subjectDraftOf(s), canEdit, onChange: noop }));

  it('shows the subject, the grade, and only objectives, topics and expected outcome', () => {
    expect(text(card(subject()))).toBe('Mathematics Grade 10 Objectives Algebra Topics Equations Expected outcome Solves Grade 10 problems');
    expect(card(subject())).not.toContain('type="date"');
  });

  it('is read-only for everyone who may not edit', () => {
    expect(card(subject(), false).match(/<textarea[^>]*disabled/g)).toHaveLength(3);
  });

  it('shows an older description with the objectives, so nothing is lost', () => {
    const older = subject({ plan: { ...subject().plan!, description: 'Build confidence' } });
    expect(subjectDraftOf(older).objectives).toBe('Build confidence\nAlgebra');
  });
});

describe('saving', () => {
  it('sends the two dates once and the three texts of each subject', () => {
    expect(payloadOf(draftOf(data()))).toEqual({ startsOn: '2026-11-10', endsOn: MEETING, subjects: [{ subjectId: 'sub-ma', objectives: 'Algebra', topics: 'Equations', outcomes: 'Solves Grade 10 problems' }] });
    expect(payloadOf({ ...draftOf(data()), endsOn: '' }).endsOn).toBeNull();
  });

  it('notices a change, and needs a start date and an end that is not before it', () => {
    const draft = draftOf(data());
    expect(isDirty(draft, data())).toBe(false);
    expect(isDirty({ ...draft, endsOn: '2026-12-01' }, data())).toBe(true);
    expect(saveProblem(draft)).toBeNull();
    expect(saveProblem({ ...draft, startsOn: '' })).toBe('Choose the start date.');
    expect(saveProblem({ ...draft, endsOn: '2026-11-01' })).toBe('The end date is before the start date.');
  });
});

describe('the monthly review meeting section and the words', () => {
  const html = (date: string | null) => renderToStaticMarkup(React.createElement(ReviewMeetingCard, { date, href: '/mentoring/students/a?panel=review' }));

  it('offers to schedule the meeting, and shows its date afterwards', () => {
    expect(text(html(null))).toBe('Schedule the monthly review meeting Schedule the meeting');
    expect(html(null)).toContain('href="/mentoring/students/a?panel=review"');
    expect(text(html(MEETING))).toBe('Monthly review meeting: 10 Dec 2026 Open the meeting');
  });

  it('writes dates and statuses plainly', () => {
    expect(formatDate(null)).toBe('');
    expect(Object.values(OVERALL_LABELS)).toEqual(['Not started', 'Draft', 'End date needed', 'Ready to approve', 'Approved']);
  });
});
