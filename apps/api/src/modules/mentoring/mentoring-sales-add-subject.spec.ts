/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument */
import { MentoringHandoverService } from './mentoring-handover.service';
import { FakeDb } from './testing/mentoring-fake-db';

const dto = { subjectId: 'sub-fr', curriculumId: 'c1', gradeId: 'g-8', monthlyHours: 8, hoursPeriod: 'WEEKLY' as const };

function world(over: { status?: string; mentor?: string | null; limit?: number } = {}) {
  const db = new FakeDb();
  db.seed('subject', { id: 'sub-fr', name: 'French', isActive: true });
  db.seed('student', { id: 'stu-1', firstName: 'Omar', lastName: 'Test' });
  db.seed('mentoringStaffProfile', { userId: 'mentor-1', role: 'MENTOR', isActive: true, monthlyHourLimit: over.limit ?? 100 });
  db.seed('mentoringActivation', { id: 'act-1', studentId: 'stu-1', status: over.status ?? 'ACTIVATION_IN_PROGRESS', currentMentorUserId: over.mentor === undefined ? 'mentor-1' : over.mentor });
  const service = new MentoringHandoverService(db as any, { recordInTx: jest.fn().mockResolvedValue(undefined) } as any, {} as any);
  return { db, add: (d: object = dto) => service.addSubjectFromSalesInTx(db as any, 'stu-1', d as any, 'RQT-1', 'sales-1') };
}

describe('Sales adds a subject to a student who is with Mentoring', () => {
  it('saves it, writes it in the history as from Sales, and tells the Mentor', async () => {
    const w = world();
    await w.add();
    expect(w.db.rows('requirement')).toEqual([expect.objectContaining({ studentId: 'stu-1', subjectId: 'sub-fr', businessId: 'RQT-1', monthlyHours: 8 })]);
    expect(w.db.rows('mentoringEvent')).toEqual([expect.objectContaining({ type: 'MENTORING_SUBJECT_ADDED', actorUserId: 'sales-1', payload: expect.objectContaining({ source: 'SALES', subjectName: 'French' }) })]);
    expect(w.db.rows('notification')).toEqual([expect.objectContaining({ recipientUserId: 'mentor-1', message: 'Sales added French for Omar Test. Set its schedule and tutor.' })]);
  });

  it('works for an Active student, and before a Mentor is assigned, when nobody is told', async () => {
    await expect(world({ status: 'ACTIVATED' }).add()).resolves.toBeDefined();
    const w = world({ mentor: null, status: 'AWAITING_ALLOCATION' });
    await w.add();
    expect(w.db.rows('notification')).toEqual([]);
  });

  it('needs hours, refuses the same subject twice, and a student who has stopped', async () => {
    await expect(world().add({ ...dto, monthlyHours: null })).rejects.toThrow('Enter the hours agreed with the parent.');
    const w = world();
    await w.add();
    await expect(w.add()).rejects.toThrow("French is already one of this student's subjects.");
    await expect(world({ status: 'STUDENT_STOPPED' }).add()).rejects.toThrow('Ask the Mentor to restart them');
  });

  it("refuses hours over the Mentor's limit and saves nothing", async () => {
    const w = world({ limit: 5 });
    await expect(w.add()).rejects.toThrow("do not fit the Mentor's monthly limit");
    expect(w.db.rows('requirement')).toEqual([]);
  });
});
