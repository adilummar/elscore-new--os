/* eslint-disable @typescript-eslint/no-explicit-any */
import { ConflictException } from '@nestjs/common';

import { StudentService } from '../student/student.service';

import { MentoringAccessService } from './mentoring-access.service';
import { MentoringHandoverService } from './mentoring-handover.service';
import { MentoringHistoryService } from './mentoring-history.service';
import { MentoringTutorService } from './mentoring-tutor.service';
import { MentoringWorkflowService } from './mentoring-workflow.service';
import { FakeDb } from './testing/mentoring-fake-db';

jest.mock('../../common/lead-access/demo-lead-access', () => ({ demoTeamWorksOnLead: (_db: unknown, _lead: string, userId: string) => Promise.resolve(userId === 'demo-1') }));

/** Sales adds a subject the parent asked for after the enrolment (owner decision 2026-12-28). */
function world({ status = 'ACTIVATED', stage2 = 'COMPLETED', limit = 100 } = {}) {
  const db = new FakeDb();
  const audit = { recordInTx: jest.fn().mockResolvedValue(undefined) } as any;
  const history = new MentoringHistoryService(audit);
  const rbac = { getPermissionsForUser: jest.fn().mockResolvedValue(new Set()) } as any;
  const workflow = new MentoringWorkflowService(db as any, new MentoringAccessService(rbac), history, new MentoringTutorService(db as any, history));
  const handover = Object.create(MentoringHandoverService.prototype) as MentoringHandoverService;
  const students = new StudentService(db as any, audit, {} as any, handover, rbac, undefined, workflow);

  db.seed('lead', { id: 'lead-1', assignedToUserId: 'sales-1', status: 'ENROLLED' });
  db.seed('student', { id: 'stu-1', leadId: 'lead-1', firstName: 'Reon', lastName: 'S', gradeId: 'g-6', curriculumId: 'c-1' });
  db.seed('enrollmentHandover', { id: 'ho-1', studentId: 'stu-1', leadId: 'lead-1', status: 'COMPLETED', transferredFields: [], missingFields: [] });
  db.seed('subject', { id: 'sub-en', name: 'English', isActive: true });
  db.seed('subject', { id: 'sub-ph', name: 'Physics', isActive: true });
  db.seed('requirement', { id: 'req-en', studentId: 'stu-1', subjectId: 'sub-en', monthlyHours: 8, removedAt: null });
  db.seed('mentoringStaffProfile', { userId: 'mentor-1', monthlyHourLimit: limit });
  db.seed('mentoringActivation', { id: 'act-1', studentId: 'stu-1', handoverId: 'ho-1', status, currentStage: 2, currentMentorUserId: 'mentor-1' });
  for (let i = 1; i <= 7; i++) db.seed('mentoringStage', { activationId: 'act-1', stageNumber: i, key: `S${i}`, status: i === 2 ? stage2 : 'NOT_STARTED' });
  const physics = { subjectId: 'sub-ph', curriculumId: 'c-1', gradeId: 'g-6', monthlyHours: 16, hoursPeriod: 'WEEKLY', notes: 'Weak in optics' } as any;
  return { db, students, physics };
}

describe('Sales adds a subject to an enrolled student', () => {
  it('adds it with its hours and note, records who did it, and tells the Mentor', async () => {
    const { db, students, physics } = world();
    await students.createRequirement('stu-1', physics, 'sales-1', false);
    expect(db.rows('requirement').find((r: any) => r.subjectId === 'sub-ph')).toMatchObject({ studentId: 'stu-1', monthlyHours: 16, hoursPeriod: 'WEEKLY', notes: 'Weak in optics', gradeId: 'g-6' });
    expect(db.rows('mentoringEvent')).toEqual([expect.objectContaining({ type: 'MENTORING_SUBJECT_ADDED', actorUserId: 'sales-1', payload: expect.objectContaining({ source: 'SALES' }) })]);
    expect(db.rows('notification')).toEqual([expect.objectContaining({ recipientUserId: 'mentor-1', message: 'Sales added Physics for Reon S. Set its days, time and tutor.' })]);
  });

  it('does not wait for the Meeting with Parents', async () => {
    const { db, students, physics } = world({ status: 'ACTIVATION_IN_PROGRESS', stage2: 'NOT_STARTED' });
    await students.createRequirement('stu-1', physics, 'sales-1', false);
    expect(db.rows('requirement')).toHaveLength(2);
  });

  it('works right after the enrolment, before a Mentor is assigned', async () => {
    const { db, students, physics } = world({ status: 'AWAITING_ALLOCATION', stage2: 'NOT_STARTED' });
    Object.assign(db.rows('mentoringActivation')[0], { currentMentorUserId: null });
    await students.createRequirement('stu-1', physics, 'sales-1', false);
    expect(db.rows('requirement')).toHaveLength(2);
  });

  it('needs the hours, and refuses a subject the student already has', async () => {
    const { students, physics } = world();
    await expect(students.createRequirement('stu-1', { ...physics, monthlyHours: undefined }, 'sales-1', false)).rejects.toThrow(/hours/);
    await expect(students.createRequirement('stu-1', { ...physics, subjectId: 'sub-en' }, 'sales-1', false)).rejects.toThrow(/already one of/);
  });

  it('never goes over the Mentor\'s monthly limit', async () => {
    const { db, students, physics } = world({ limit: 10 });
    await expect(students.createRequirement('stu-1', physics, 'sales-1', false)).rejects.toThrow(/Ask the Mentoring Head/);
    expect(db.rows('requirement')).toHaveLength(1);
  });

  it.each(['STUDENT_PAUSED', 'STUDENT_STOPPED', 'ACTIVATION_ON_HOLD', 'PENDING_FINAL_APPROVAL'])('refuses while the student is %s', async (status) => {
    const { students, physics } = world({ status });
    await expect(students.createRequirement('stu-1', physics, 'sales-1', false)).rejects.toBeInstanceOf(ConflictException);
  });

  it('stays closed to the Demo team after the enrolment', async () => {
    const { db, students, physics } = world();
    await expect(students.createRequirement('stu-1', physics, 'demo-1', false)).rejects.toThrow(/handed over to Mentoring/);
    expect(db.rows('requirement')).toHaveLength(1);
  });
});
