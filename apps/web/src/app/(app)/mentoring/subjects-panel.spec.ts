import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { scheduleLine, subjectLines, subjectProblem, subjectState, subjectsSummary } from './subjects-panel-view';
import { SubjectsPanel } from './students/[id]/SubjectsPanel';

const lines = [
  { requirementId: 'r1', subjectId: 's-math', subject: 'Mathematics', grade: 'Grade 8', monthlyHours: '12', addedByMentor: false },
  { requirementId: 'r2', subjectId: 's-sci', subject: 'Science', grade: 'Grade 8', monthlyHours: '6', addedByMentor: true, addedByName: 'Maya Mentor', addedAt: '2026-11-20T08:40:00.000Z' },
  { requirementId: 'r3', subjectId: 's-eng', subject: 'English', grade: 'Grade 8', monthlyHours: null, addedByMentor: false },
];

describe('the subject list', () => {
  it('says where each subject came from, and never shows missing hours as 0', () => {
    const l = subjectLines(lines);
    expect(l.map((x) => x.origin)).toEqual(['From Sales', 'Added by Maya Mentor, 20 Nov 2026', 'From Sales']);
    expect(l.map((x) => x.hoursText)).toEqual(['12 h a month', '6 h a month', 'Hours not set']);
    expect(subjectLines(null)).toEqual([]);
    expect(subjectLines([{ subject: '' }, null, 5])).toEqual([]);
  });

  it('explains why a subject cannot be added yet', () => {
    expect(subjectProblem('', '4')).toBe('Choose a subject.');
    expect(subjectProblem('s1', '')).toBe('Enter the hours a month.');
    expect(subjectProblem('s1', '0')).toBe('Enter the hours a month.');
    expect(subjectProblem('s1', '500')).toBe('Hours a month cannot be more than 200.');
    expect(subjectProblem('s1', '4.5')).toBeNull();
  });
});

describe('the Subjects panel', () => {
  const options = [{ id: 's-math', name: 'Mathematics' }, { id: 's-sci', name: 'Science' }, { id: 's-hist', name: 'History' }];
  const assignments: any[] = [{ id: 'a1', subjectId: 's-math', subjectName: 'Mathematics', status: 'ACTIVE', tutorName: 'Priya Nair' }];
  const render = (over: Partial<React.ComponentProps<typeof SubjectsPanel>> = {}) => renderToStaticMarkup(React.createElement(SubjectsPanel, { lines, assignments, schedule: null, options, canAdd: true, onAdd: async () => undefined, ...over }));

  it('lists every subject with its origin, tutor and schedule state', () => {
    const html = render();
    for (const t of ['Subjects (3)', 'Mathematics', 'From Sales', 'Added by Maya Mentor', 'Priya Nair', 'None yet', 'Not set yet', 'Hours not set', 'Needs schedule and tutor', 'Needs a schedule']) expect(html).toContain(t);
    expect(html).toContain('data-origin="mentor"');
  });

  it('offers Add subject to the assigned Mentor, and not to anyone else', () => {
    expect(render()).toContain('Add subject');
    const readOnly = render({ canAdd: false });
    expect(readOnly).not.toContain('Add subject');
    expect(readOnly).not.toContain('Set schedule and tutor');
  });

  it('asks for the subjects when Sales collected none', () => {
    const html = render({ lines: [] });
    expect(html).toContain('Sales did not collect any subjects');
    expect(html).toContain('Subjects (0)');
  });
});

describe('the subject cards say where each subject stands', () => {
  it('needs a schedule before a tutor, and both before it is ready', () => {
    expect(subjectState(false, false)).toEqual({ key: 'needs-both', label: 'Needs schedule and tutor' });
    expect(subjectState(false, true)).toEqual({ key: 'needs-tutor', label: 'Needs a tutor' });
    expect(subjectState(true, false)).toEqual({ key: 'needs-schedule', label: 'Needs a schedule' });
    expect(subjectState(true, true)).toEqual({ key: 'ready', label: 'Ready' });
  });

  it('writes the schedule on one short line without repeating the subject or grade', () => {
    const plan: any = { frequency: 'WEEKLY', totalMinutes: 120, sessions: [{ day: 'Monday', durationMinutes: 60, start: '17:00', end: '18:00' }, { day: 'Wednesday', durationMinutes: 60, start: '17:00', end: '18:00' }] };
    expect(scheduleLine(plan)).toBe('Weekly, 2 hours a week: Monday 17:00 to 18:00, Wednesday 17:00 to 18:00');
  });

  it('sums the hours, says when some are not set, and counts the ready subjects', () => {
    expect(subjectsSummary([{ hours: 12 }, { hours: 8 }, { hours: 0 }], 1)).toBe('20 h a month in total, hours not set for 1. 1 of 3 is ready, with a tutor and a schedule.');
    expect(subjectsSummary([{ hours: 6 }], 1)).toBe('6 h a month in total. 1 of 1 is ready, with a tutor and a schedule.');
  });
});

describe('the tutor card names what stops a tutor', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { blockersOf } = require('./students/[id]/TutorPanel');
  it('lists only the sessions that are not free, by day, with the reason in words', () => {
    const sessions = [
      { label: 'Monday, 5:00 PM to 6:00 PM', status: 'OCCUPIED', statusLabel: 'Occupied' },
      { label: 'Wednesday, 5:00 PM to 6:00 PM', status: 'AVAILABLE', statusLabel: 'Available' },
      { label: 'Thursday, 5:00 PM to 6:00 PM', status: 'NOT_WORKING_DAY', statusLabel: 'Not working this day' },
    ];
    expect(blockersOf(sessions)).toBe('Monday (occupied), Thursday (not working this day)');
    expect(blockersOf([sessions[1]])).toBe('');
  });
});
