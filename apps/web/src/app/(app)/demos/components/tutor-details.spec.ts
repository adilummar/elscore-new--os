import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

jest.mock('@/components/providers/AuthProvider', () => ({ usePermissions: () => ({ hasPermission: () => false }) }));
jest.mock('@/components/tutor/tutor-record-actions', () => ({ getTutorComplaints: jest.fn() }));
jest.mock('../actions', () => ({ getTutorDetails: jest.fn() }));

import { TutorDetailsView, hoursByDay } from './TutorDetailsButton';

const tutor = {
  id: 't', name: 'Asha Rao', email: 'asha@x.test', phone: '+911234567890', tutorCode: 'TUT-0004', gender: 'FEMALE', experienceYears: 1, bio: null,
  subjects: ['Physics'], grades: ['Grade 8', 'Grade 9'], curricula: [], languages: ['Malayalam'], qualifications: [], weeklyHours: [], demosCompleted: 3,
};

describe('tutor details', () => {
  it('shows the number, the grades and what is missing', () => {
    const html = renderToStaticMarkup(React.createElement(TutorDetailsView, { tutor }));
    for (const part of ['tel:+911234567890', 'Grade 8', 'Grade 9', 'Physics', 'Malayalam', '1 year<', 'Female', 'Not added']) expect(html).toContain(part);
    expect(html).not.toContain('Qualifications');
  });

  it('puts days with the same hours on one line, Monday first', () => {
    const h = (day: number, start = '18:30', end = '22:30') => ({ day, start, end });
    expect(hoursByDay([h(0, '10:00', '12:00'), h(1), h(3)])).toEqual([
      { days: 'Mon, Wed', hours: '6:30 PM to 10:30 PM' },
      { days: 'Sun', hours: '10:00 AM to 12:00 PM' },
    ]);
  });
});
