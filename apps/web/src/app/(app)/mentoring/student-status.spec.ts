import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StudentStatus, emptyStatusDraft, periodLine, statusBody, statusDraftProblem } from './student-status-view';
import { profileModeOf, rowHref } from './student-hub-view';
import { StatusForm, StatusSummary } from './students/[id]/StudentStatusCard';
import { SubjectsPanel } from './students/[id]/SubjectsPanel';

jest.mock('./mentoring-client', () => ({ mentoringApi: jest.fn() }));

const period = { id: 'h1', kind: 'PAUSE' as const, reason: 'Travel or vacation', details: null, from: '2026-12-01T05:00:00.000Z', to: null, byName: 'Mina Mentor', endedByName: null, endNote: null, expectedReturnOn: '2027-01-04' };
const data = (over: Partial<StudentStatus> = {}): StudentStatus => ({ status: 'ACTIVATED', current: null, actions: ['PAUSE', 'STOP'], periods: [], today: '2026-12-17', ...over });
const summary = (d: StudentStatus) => renderToStaticMarkup(React.createElement(StatusSummary, { data: d, onAction: () => undefined }));

describe('a student is Active, Paused or Stopped', () => {
  it('offers pause and stop to an active student, and restart to a paused one with the reason', () => {
    expect(summary(data())).toContain('Pause student');
    const html = summary(data({ status: 'STUDENT_PAUSED', current: period, periods: [period], actions: ['RESTART', 'STOP'] }));
    for (const t of ['Paused since 1 Dec 2026 by Mina Mentor', 'Reason: Travel or vacation', 'Expected back on 4 Jan 2027', 'Restart student', 'Stop student']) expect(html).toContain(t);
    expect(html).not.toContain('Pause student');
  });
  it('shows the status without buttons to someone who cannot change it, and keeps earlier pauses', () => {
    const earlier = { ...period, to: '2026-12-05T05:00:00.000Z' };
    const html = summary(data({ actions: [], periods: [earlier] }));
    expect(html).not.toContain('<button');
    expect(html).toContain('Paused 1 Dec 2026 to 5 Dec 2026. Travel or vacation');
    expect(periodLine({ ...period, kind: 'STOP', details: 'x' })).toBe('Stopped 1 Dec 2026, still open. Travel or vacation: x');
  });
  it('shows nothing for an active student when there is nothing to do, because the badge already says Active', () => {
    expect(summary(data({ actions: [] }))).toBe('');
  });
  it('needs a reason, and details for another reason', () => {
    const d = emptyStatusDraft();
    expect(statusDraftProblem('STOP', d, '2026-12-17')).toBe('Choose a reason.');
    expect(statusDraftProblem('STOP', { ...d, reasonCode: 'OTHER' }, '2026-12-17')).toBe('Say what the reason is.');
    expect(statusDraftProblem('PAUSE', { ...d, reasonCode: 'TRAVEL', expectedReturnOn: '2026-12-17' }, '2026-12-17')).toBe('The return date must be after today.');
    expect(statusDraftProblem('RESTART', d, '2026-12-17')).toBeNull();
    expect(statusBody('STOP', { reasonCode: 'RELOCATED', details: ' ', expectedReturnOn: '2027-01-01' })).toEqual({ action: 'STOP', reasonCode: 'RELOCATED' });
  });
  it('says the tutors do not see the reason', () => {
    const html = renderToStaticMarkup(React.createElement(StatusForm, { action: 'PAUSE', data: data(), onCancel: () => undefined, onSubmit: async () => undefined }));
    expect(html).toContain('They do not see the reason.');
  });
  it('opens a paused student on the page that fits', () => {
    expect(profileModeOf('STUDENT_PAUSED', '2026-01-01')).toBe('OPERATIONS');
    expect(profileModeOf('STUDENT_STOPPED', null)).toBe('ACTIVATION');
    expect(rowHref({ activationId: 'a', status: 'STUDENT_STOPPED' })).toBe('/mentoring/students/a');
  });
});

describe('subjects of an active student', () => {
  const lines = [{ subjectId: 's1', subject: 'English', monthlyHours: 4 }, { subjectId: 's2', subject: 'Physics', monthlyHours: 4 }];
  const props = { lines, assignments: [], schedule: null, options: [{ id: 's3', name: 'Chemistry' }], active: true, onAdd: async () => undefined, onRemove: async () => undefined, tutorTools: { lockedSubjectIds: ['s1'], assignments: [], canAssign: true } as never };
  it('offers Add subject, and leaves a subject whose classes have started alone', () => {
    const html = renderToStaticMarkup(React.createElement(SubjectsPanel, { ...props, canAdd: true }));
    expect(html).toContain('Add subject');
    expect(html).toContain('Classes have started.');
    expect(html).not.toContain('Change tutor');
    expect(html.split('Remove subject').length - 1).toBe(1);
  });
  it('lets another tutor be chosen while the schedule stays as it is', () => {
    const session = { day: 'Monday', durationMinutes: 60, start: '16:00', end: '17:00' };
    const schedule = { version: 2, subjects: [{ subjectId: 's1', subjectName: 'English', gradeId: 'g', gradeName: 'Grade 8', frequency: 'WEEKLY', totalMinutes: 60, distribution: 'EQUAL', sessions: [session] }] };
    const assignments = [{ subjectId: 's1', status: 'NEEDS_REVIEW', tutorName: 'Anjali Nair' }] as never;
    const html = renderToStaticMarkup(React.createElement(SubjectsPanel, { ...props, schedule, assignments, canAdd: true }));
    expect(html).toContain('Change tutor');
    expect(html).toContain('Tutor needs review');
    expect(html).not.toContain('Edit schedule<');
    expect(html).toContain('0 of 2 ready');
  });
  it('says to restart a paused student first', () => {
    const html = renderToStaticMarkup(React.createElement(SubjectsPanel, { ...props, canAdd: false, readOnlyNote: 'Restart the student to add or change subjects.' }));
    expect(html).toContain('Restart the student to add or change subjects.');
    expect(html).not.toContain('Add subject');
  });
});
