import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

jest.mock('./mentoring-client', () => ({ mentoringApi: jest.fn().mockResolvedValue({}) }));

import { RowCard } from './classes/ClassListClient';

const row = (mentorName: string | null): any => ({ key: 'k', date: '2026-12-22', startMinute: 1140, endMinute: 1200, scheduledMinutes: 60, studentName: 'Reon Sharath', studentId: 'STU-10007', subjectName: 'English', tutorName: 'Anjali Menon', state: 'SCHEDULED', stateLabel: 'Scheduled', status: 'SCHEDULED', update: null, blockers: [], checklist: [], mentorName });
const render = (mentorName: string | null, showMentor: boolean) => renderToStaticMarkup(React.createElement(RowCard, { r: row(mentorName), many: false, showMentor }));

describe("whose class it is, in the Head's class list", () => {
  it('names the Mentor, or says there is none', () => {
    expect(render('Nisha Rao', true)).toContain('Mentor: Nisha Rao');
    expect(render(null, true)).toContain('Mentor: not assigned');
  });

  it('leaves it out for a Mentor, whose list holds only their own classes', () => {
    expect(render('Nisha Rao', false)).not.toContain('row-mentor');
  });
});
