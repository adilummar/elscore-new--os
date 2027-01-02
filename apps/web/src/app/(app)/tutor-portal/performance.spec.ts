import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ClassItem } from '../mentoring/class-view';
import type { ExamItem } from '../mentoring/exam-view';
import { performanceOf } from './performance-view';

jest.mock('./actions', () => ({ tutorPortalApiAction: jest.fn() }));
import { PerformanceView } from './TutorPerformance';
import { askedRange } from './DateRangePage';

const cls = (over: Partial<ClassItem>) => ({ activationId: 'a1', subjectId: 'ma', studentName: 'Sample Alpha', subjectName: 'Mathematics', state: 'VERIFIED', status: 'VERIFIED', update: { conducted: true }, verified: { at: '', minutes: 60 }, consumption: 'CONSUMED', tutorPay: 'RECORDED', blockers: [], ...over }) as unknown as ClassItem;
const exam = (conducted: boolean | null, status: string) => ({ conducted, happened: conducted !== null, marks: status === 'DONE' ? { obtained: 8, max: 10, percentage: 80 } : null }) as unknown as ExamItem;
const waiting = { verified: null, consumption: 'NOT_CONSUMED', tutorPay: 'WAITING_FOR_MENTOR' } as Partial<ClassItem>;

const month = { from: '2026-11-01', to: '2026-11-30' };

describe('my performance', () => {
  const p = performanceOf([
    cls({}),
    cls({ verified: { at: '', minutes: 90 }, tutorPay: 'WAITING_FOR_TUTOR', update: null, blockers: ['The tutor class update has not been submitted.'] }),
    cls({ activationId: 'a2', studentName: 'Sample Beta' }),
    cls({ ...waiting, state: 'AWAITING_TUTOR_UPDATE', update: null }),
    cls({ ...waiting, state: 'RETURNED_FOR_CORRECTION' }),
    cls({ ...waiting, state: 'AWAITING_MENTOR_VERIFICATION' }),
    // None of these is work the tutor owes.
    cls({ ...waiting, state: 'SCHEDULED', update: null }), cls({ ...waiting, state: 'CANCELLED', update: null }), cls({ ...waiting, state: 'NOT_CONDUCTED' }),
    cls({ ...waiting, state: 'AWAITING_MENTOR_VERIFICATION', update: { conducted: false } as ClassItem['update'] }),
  ], [exam(true, 'DONE'), exam(true, 'PENDING'), exam(null, 'PENDING'), exam(false, 'PENDING')]);

  it('counts only verified classes as taught, and leaves out classes that were not held', () => {
    expect(p).toMatchObject({ classes: 3, minutes: 210, updates: { done: 3, of: 6 }, steps: { done: 3, of: 6 }, exams: { done: 1, of: 2 } });
  });

  it('adds the classes up by student and subject', () => {
    expect(p.students.map((s) => [s.student, s.classes, s.minutes])).toEqual([['Sample Alpha', 2, 150], ['Sample Beta', 1, 60]]);
  });

  it('shows what is left with a way to it, and says so when there is nothing yet', () => {
    const html = renderToStaticMarkup(React.createElement(PerformanceView, { p, ...month }));
    expect(html).toContain('3 of 6');
    expect(html).toContain('href="/tutor-portal/class-updates?from=2026-11-01&amp;to=2026-11-30"');
    const empty = renderToStaticMarkup(React.createElement(PerformanceView, { p: performanceOf([], []), ...month }));
    expect(empty).toContain('No classes yet');
    expect(empty).not.toContain(' left');
    expect(`${html}${empty}`).not.toMatch(/complaint|review/i);
  });

  it('opens a list on the dates in its link, and ignores dates that make no sense', () => {
    expect(askedRange(month)).toEqual(month);
    expect(askedRange({ date: '2026-11-09' })).toEqual({ from: '2026-11-09', to: '2026-11-09' });
    expect(askedRange({ from: '2026-11-30', to: '2026-11-01' })).toBeNull();
    expect(askedRange({ from: 'x', to: '2026-11-01' })).toBeNull();
    expect(askedRange()).toBeNull();
  });
});
