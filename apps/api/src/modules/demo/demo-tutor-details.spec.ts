import { NotFoundException } from '@nestjs/common';

import { shiftWeeklyHours } from './demo-tutor-details';
import { DemoService } from './demo.service';

const at = (clock: string) => new Date(`1970-01-01T${clock}:00Z`);

describe('shiftWeeklyHours', () => {
  it('moves UAE hours to India time, past midnight into the next day', () => {
    expect(shiftWeeklyHours([
      { dayOfWeek: 6, startTime: at('23:00'), endTime: at('23:59') },
      { dayOfWeek: 1, startTime: at('17:00'), endTime: at('23:59') },
      { dayOfWeek: 1, startTime: at('09:00'), endTime: at('10:30') },
    ], 90)).toEqual([
      { day: 0, start: '00:30', end: '01:30' },
      { day: 1, start: '10:30', end: '12:00' },
      { day: 1, start: '18:30', end: '01:30' },
    ]);
  });
});

describe('getTutorDetails', () => {
  const build = (user: any) => {
    const prisma: any = { user: { findFirst: jest.fn().mockResolvedValue(user) }, demo: { count: jest.fn().mockResolvedValue(3) } };
    const none = {} as any;
    return { prisma, service: new DemoService(prisma, none, none, none, none, none) };
  };
  const profile = {
    tutorCode: 'TUT-0004', teachingExperience: 5, bio: ' Patient with beginners ',
    subjects: [{ subject: { name: 'Physics' } }], grades: [{ grade: { name: 'Grade 8' } }, { grade: { name: 'Grade 9' } }], curricula: [{ curriculum: { name: 'CBSE' } }],
    qualifications: [{ name: 'BSc', institution: 'Calicut', yearOfCompletion: 2019 }], availability: [], personalDetails: { gender: 'FEMALE' },
    tutorLead: { phone: '9999', phoneNormalized: '919999', languages: [{ language: { name: 'Malayalam' } }] },
  };

  it('gives the contact and teaching details', async () => {
    const { service } = build({ id: 'u1', email: 't@x.test', employee: { firstName: 'Asha', lastName: 'Rao', phone: '+911234567890', tutorProfile: profile } });
    expect(await service.getTutorDetails('u1')).toEqual({
      id: 'u1', name: 'Asha Rao', email: 't@x.test', phone: '+911234567890', tutorCode: 'TUT-0004', gender: 'FEMALE', experienceYears: 5,
      bio: 'Patient with beginners', subjects: ['Physics'], grades: ['Grade 8', 'Grade 9'], curricula: ['CBSE'], languages: ['Malayalam'],
      qualifications: [{ name: 'BSc', institution: 'Calicut', year: 2019 }], weeklyHours: [], demosCompleted: 3,
    });
  });

  it('uses the number from hiring when the employee record has none, and copes with a tutor without a profile', async () => {
    expect(await build({ id: 'u1', email: 'a', employee: { firstName: 'A', lastName: 'B', phone: null, tutorProfile: profile } }).service.getTutorDetails('u1')).toMatchObject({ phone: '+919999' });
    expect(await build({ id: 'u1', email: 'a@x.test', employee: null }).service.getTutorDetails('u1')).toMatchObject({ name: 'a@x.test', phone: null, grades: [], weeklyHours: [] });
  });

  it('answers only for tutors, and never asks for pay, address, bank or emergency contact details', async () => {
    const { prisma, service } = build(null);
    await expect(service.getTutorDetails('hr-1')).rejects.toBeInstanceOf(NotFoundException);
    const query = prisma.user.findFirst.mock.calls[0][0];
    expect(query.where).toEqual({ id: 'hr-1', userRoles: { some: { role: { code: 'TUTOR' } } } });
    expect(query.include).toBeUndefined();
    expect(JSON.stringify(query.select)).not.toMatch(/[rR]ate|[sS]lab|bank|perm[A-Z]|cur[A-Z]|emergency|remarks/);
  });
});
