/* eslint-disable @typescript-eslint/no-explicit-any */
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { MentoringAccessService } from './mentoring-access.service';
import { MentoringHistoryService } from './mentoring-history.service';
import { MentoringTutorService } from './mentoring-tutor.service';
import { MentoringWorkflowService } from './mentoring-workflow.service';
import { FakeDb } from './testing/mentoring-fake-db';

const PERMS: Record<string, string[]> = {
  'mentor-1': ['mentoring.student.read-assigned', 'mentoring.stage.work'],
  'mentor-2': ['mentoring.student.read-assigned', 'mentoring.stage.work'],
  'head-1': ['mentoring.student.read-all', 'mentoring.allocation.manage'],
};

const schedule = (...ids: string[]) => ({
  version: 2,
  subjects: ids.map((id) => ({ subjectId: id, subjectName: id, gradeId: 'g-6', gradeName: 'Grade 6', frequency: 'WEEKLY', totalMinutes: 120, sessions: [{ day: 'Saturday', start: '19:00', end: '21:00', durationMinutes: 120 }] })),
});

function world(stage2 = true) {
  const db = new FakeDb();
  const history = new MentoringHistoryService({ recordInTx: jest.fn().mockResolvedValue(undefined) } as any);
  const access = new MentoringAccessService({ getPermissionsForUser: jest.fn((id: string) => Promise.resolve(new Set(PERMS[id] ?? []))) } as any);
  const workflow = new MentoringWorkflowService(db as any, access, history, new MentoringTutorService(db as any, history));
  db.seed('student', { id: 'stu-1', firstName: 'Reon', lastName: 'S' });
  db.seed('enrollmentHandover', { id: 'ho-1', status: 'COMPLETED', transferredFields: [], missingFields: [] });
  db.seed('subject', { id: 'sub-ec', name: 'Economics', isActive: true });
  db.seed('subject', { id: 'sub-en', name: 'English', isActive: true });
  db.seed('requirement', { id: 'req-ec', studentId: 'stu-1', subjectId: 'sub-ec', monthlyHours: 8, removedAt: null, subject: { name: 'Economics' } });
  db.seed('requirement', { id: 'req-en', studentId: 'stu-1', subjectId: 'sub-en', monthlyHours: 8, removedAt: null, subject: { name: 'English' } });
  db.seed('enrollmentHandoverField', { id: 'f-tt', handoverId: 'ho-1', fieldKey: 'timetable.schedule', value: schedule('sub-ec', 'sub-en'), origin: 'MENTOR_COLLECTED', updatedByUserId: 'mentor-1' });
  db.seed('mentoringActivation', { id: 'act-1', studentId: 'stu-1', handoverId: 'ho-1', status: 'ACTIVATION_IN_PROGRESS', currentStage: 2, currentMentorUserId: 'mentor-1' });
  for (let i = 1; i <= 7; i++) db.seed('mentoringStage', { activationId: 'act-1', stageNumber: i, key: `S${i}`, status: i === 1 ? 'COMPLETED' : i === 2 && stage2 ? 'IN_PROGRESS' : 'NOT_STARTED' });
  const perms = (id: string) => new Set(PERMS[id] ?? []);
  return { db, workflow, perms };
}

describe('Removing a subject the student no longer takes', () => {
  it('marks the subject removed with who and why, and takes it out of the schedule', async () => {
    const { db, workflow, perms } = world();
    const r = await workflow.removeSubject('act-1', 'sub-ec', 'mentor-1', { reason: ' Parent dropped Economics ' }, perms('mentor-1'));
    expect(r.subjectName).toBe('Economics');
    const req = db.rows('requirement').find((x: any) => x.id === 'req-ec')!;
    expect(req.removedAt).toBeInstanceOf(Date);
    expect(req.removedByUserId).toBe('mentor-1');
    expect(req.removedReason).toBe('Parent dropped Economics');
    expect(db.rows('requirement').length).toBe(2); // kept, not deleted
    const tt = db.rows('enrollmentHandoverField').find((f: any) => f.fieldKey === 'timetable.schedule')!;
    expect(tt.value.subjects.map((s: any) => s.subjectId)).toEqual(['sub-en']);
    expect(db.rows('requirement').find((x: any) => x.id === 'req-en')!.removedAt).toBeNull();
  });

  it('needs a reason', async () => {
    const { workflow, perms } = world();
    await expect(workflow.removeSubject('act-1', 'sub-ec', 'mentor-1', { reason: '  ' }, perms('mentor-1'))).rejects.toBeInstanceOf(BadRequestException);
    await expect(workflow.removeSubject('act-1', 'sub-ec', 'mentor-1', {}, perms('mentor-1'))).rejects.toBeInstanceOf(BadRequestException);
  });

  it('is for the assigned Mentor or the Mentoring Head only', async () => {
    const { workflow, perms } = world();
    await expect(workflow.removeSubject('act-1', 'sub-ec', 'mentor-2', { reason: 'x' }, perms('mentor-2'))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(workflow.removeSubject('act-1', 'sub-ec', 'head-1', { reason: 'Parent asked' }, perms('head-1'))).resolves.toMatchObject({ subjectName: 'Economics' });
  });

  it('refuses a subject that is not, or no longer, one of the student\'s subjects', async () => {
    const { workflow, perms } = world();
    await workflow.removeSubject('act-1', 'sub-ec', 'mentor-1', { reason: 'Dropped' }, perms('mentor-1'));
    await expect(workflow.removeSubject('act-1', 'sub-ec', 'mentor-1', { reason: 'Again' }, perms('mentor-1'))).rejects.toBeInstanceOf(NotFoundException);
    await expect(workflow.removeSubject('act-1', 'sub-xx', 'mentor-1', { reason: 'x' }, perms('mentor-1'))).rejects.toBeInstanceOf(NotFoundException);
  });

  it('waits for the Meeting with Parents stage, like adding a subject', async () => {
    const { workflow, perms } = world(false);
    await expect(workflow.removeSubject('act-1', 'sub-ec', 'mentor-1', { reason: 'Dropped' }, perms('mentor-1'))).rejects.toThrow(/Meeting with Parents/);
  });
});
