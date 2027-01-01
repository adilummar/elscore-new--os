import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { cardDetail, scheduleLine, subjectLines, subjectProblem, subjectState, subjectsSummary } from './subjects-panel-view';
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

  it('says when Sales added a subject after the handover', () => {
    const [l] = subjectLines([{ ...lines[0], addedAt: '2026-12-28T10:00:00.000Z', addedByName: 'Sana Sales' }]);
    expect(l).toMatchObject({ addedByMentor: false, addedLater: true, origin: 'Added by Sales, 28 Dec 2026' });
  });

  it('explains why a subject cannot be added yet', () => {
    expect(subjectProblem('', '4')).toBe('Choose a subject.');
    expect(subjectProblem('s1', '')).toBe('Enter the hours agreed with the parent.');
    expect(subjectProblem('s1', '0')).toBe('Enter the hours agreed with the parent.');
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
    for (const t of ['Subjects (3)', 'Mathematics', 'Added by Maya Mentor', 'Priya Nair', 'None yet', 'Not set yet', 'Hours not set', 'To set up', 'Needs a schedule']) expect(html).toContain(t);
    // A Sales subject carries no origin line: only a subject the Mentor added says who added it.
    expect(html).not.toContain('From Sales');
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
    expect(html).toContain('No subjects yet.');
    expect(html).toContain('Subjects (0)');
  });
});

describe('choosing a tutor from the subject card', () => {
  const schedule = { version: 2, subjects: [
    { subjectId: 's-math', subjectName: 'Mathematics', frequency: 'WEEKLY', totalMinutes: 120, sessions: [{ day: 'SATURDAY', start: '19:00', end: '21:00', durationMinutes: 120 }] },
    { subjectId: 's-eng', subjectName: 'English', frequency: 'WEEKLY', totalMinutes: 120, sessions: [{ day: 'TUESDAY', start: '20:00', end: '22:00', durationMinutes: 120 }] },
  ] };
  const tools = (canAssign: boolean): any => ({ canAssign, assignments: [], candidates: async () => ({}), assign: async () => undefined, remove: async () => undefined });
  const assignments: any[] = [{ id: 'a1', subjectId: 's-math', subjectName: 'Mathematics', status: 'ACTIVE', tutorName: 'Priya Nair' }];
  const render = (over: Partial<React.ComponentProps<typeof SubjectsPanel>> = {}) => renderToStaticMarkup(React.createElement(SubjectsPanel, { lines, assignments, schedule, options: [], canAdd: true, onAdd: async () => undefined, tutorTools: tools(true), ...over }));

  it('names who taught the demo on that subject only', () => {
    const html = render({ tutorTools: { ...tools(true), demoTutors: [{ subjectId: 's-eng', tutorProfileId: null, tutorName: 'Rafsal K' }] } });
    expect(html.match(/data-testid="demo-tutor"/g)).toHaveLength(1);
    expect(html).toContain('Rafsal K');
  });

  it('names the demo coordinator on that subject only', () => {
    const html = render({ tutorTools: { ...tools(true), demoCoordinators: [{ subjectId: 's-eng', coordinatorName: 'Nisha P' }] } });
    expect(html.match(/data-testid="demo-coordinator"/g)).toHaveLength(1);
    expect(html).toContain('Nisha P');
  });

  it('offers Select tutor on a scheduled subject with no tutor, and Change tutor where one is chosen', () => {
    const html = render();
    expect(html).toContain('Select tutor');
    expect(html).toContain('Change tutor');
    expect(html).toContain('Edit schedule');
  });

  it('keeps Set schedule and tutor for a subject with no schedule yet, since tutors are matched against it', () => {
    const html = render({ schedule: null });
    expect(html).not.toContain('Select tutor');
    expect(html).toContain('Set schedule and tutor');
  });

  it('offers no tutor button to someone who cannot assign tutors', () => {
    expect(render({ tutorTools: tools(false) })).not.toContain('Select tutor');
    expect(render({ canAdd: false })).not.toContain('Select tutor');
  });

  it('does not say Hours not set once a schedule is saved: the schedule line gives the hours', () => {
    expect(cardDetail({ grade: 'Grade 6', hours: 0, hoursText: 'Hours not set' }, true)).toBe('Grade 6');
    expect(cardDetail({ grade: 'Grade 6', hours: 0, hoursText: 'Hours not set' }, false)).toBe('Grade 6, Hours not set');
    expect(cardDetail({ grade: 'Grade 6', hours: 8, hoursText: '8 h a month' }, true)).toBe('Grade 6, 8 h a month');
    expect(render()).toContain('Weekly, 2 hours a week');
  });
});

describe('the subject cards say where each subject stands', () => {
  it('needs a schedule before a tutor, and both before it is ready', () => {
    expect(subjectState(false, false)).toEqual({ key: 'needs-both', label: 'To set up' });
    expect(subjectState(false, true)).toEqual({ key: 'needs-tutor', label: 'Needs a tutor' });
    expect(subjectState(true, false)).toEqual({ key: 'needs-schedule', label: 'Needs a schedule' });
    expect(subjectState(true, true)).toEqual({ key: 'ready', label: 'Ready' });
    expect(subjectState(true, true, true)).toEqual({ key: 'needs-review', label: 'Tutor needs review' });
  });

  it('writes the schedule on one short line without repeating the subject or grade', () => {
    const plan: any = { frequency: 'WEEKLY', totalMinutes: 120, sessions: [{ day: 'Monday', durationMinutes: 60, start: '17:00', end: '18:00' }, { day: 'Wednesday', durationMinutes: 60, start: '17:00', end: '18:00' }] };
    expect(scheduleLine(plan)).toBe('Weekly, 2 hours a week: Monday 5:00 PM to 6:00 PM, Wednesday 5:00 PM to 6:00 PM');
  });

  it('counts the ready subjects and sums the hours, leaving out a total of zero', () => {
    expect(subjectsSummary([{ hours: 12 }, { hours: 8 }, { hours: 0 }], 1)).toBe('1 of 3 ready · 20 h a month');
    expect(subjectsSummary([{ hours: 0 }, { hours: 0 }], 0)).toBe('0 of 2 ready');
  });
});

describe('the tutor card names what stops a tutor', () => {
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
