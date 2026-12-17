/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access */
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';

import { classEligibility, operationalAt, studentEligibility } from './class-eligibility';
import { MentoringAccessService } from './mentoring-access.service';
import { MentoringCapacityService } from './mentoring-capacity.service';
import { MentoringHistoryService } from './mentoring-history.service';
import { MentoringStudentStatusService } from './mentoring-student-status.service';
import { MentoringTutorService } from './mentoring-tutor.service';
import { MentoringWorkflowService } from './mentoring-workflow.service';
import { checkStatusChange } from './student-status';
import { FakeDb } from './testing/mentoring-fake-db';

const PERMS: Record<string, string[]> = {
  'mentor-1': ['mentoring.student.read-assigned', 'mentoring.stage.work', 'mentoring.workflow.pause'],
  'mentor-2': ['mentoring.student.read-assigned', 'mentoring.stage.work', 'mentoring.workflow.pause'],
  'head-1': ['mentoring.student.read-all', 'mentoring.allocation.manage', 'mentoring.workflow.pause'],
  'ceo-1': ['mentoring.student.read-all'],
};
const KEY = 'timetable.schedule';
const at = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00Z`);
const subject = (id: string, name: string, day: string, start = '15:00', end = '16:00', extra: object = {}) => ({
  subjectId: id, subjectName: name, gradeId: 'g-8', gradeName: 'Grade 8', frequency: 'WEEKLY', totalMinutes: 60, distribution: 'EQUAL', sessions: [{ day, durationMinutes: 60, start, end }], ...extra,
});
const plan = (...subjects: object[]) => ({ version: 2, subjects });
const ENGLISH = subject('sub-en', 'English', 'Monday');
const MATHS = subject('sub-ma', 'Mathematics', 'Tuesday');

function world(status = 'ACTIVATED', activatedAt: Date | null = new Date('2026-01-01T00:00:00Z')) {
  const db = new FakeDb();
  const history = new MentoringHistoryService({ recordInTx: jest.fn().mockResolvedValue(undefined) } as any);
  const access = new MentoringAccessService({ getPermissionsForUser: jest.fn((id: string) => Promise.resolve(new Set(PERMS[id] ?? []))) } as any);
  const tutors = new MentoringTutorService(db as any, history);
  const workflow = new MentoringWorkflowService(db as any, access, history, tutors);
  const capacity = { assertCanTake: jest.fn().mockResolvedValue({}) };
  const statuses = new MentoringStudentStatusService(db as any, access, history, tutors, capacity as unknown as MentoringCapacityService);
  for (const [id, name] of [['sub-en', 'English'], ['sub-ma', 'Mathematics']]) db.seed('subject', { id, name, isActive: true });
  db.seed('grade', { id: 'g-8', name: 'Grade 8', sortOrder: 8, isActive: true });
  for (const id of [...Object.keys(PERMS), 'u-t']) db.seed('user', { id, status: 'ACTIVE' });
  db.seed('student', { id: 'stu-1', businessId: 'STU-1', firstName: 'Reon', lastName: 'S', gradeId: 'g-8', curriculumId: 'c-1', grade: { name: 'Grade 8' } });
  db.seed('enrollmentHandover', { id: 'ho-1', status: 'COMPLETED', transferredFields: [], missingFields: [], sourceSnapshot: {} });
  db.seed('requirement', { id: 'req-en', studentId: 'stu-1', subjectId: 'sub-en', monthlyHours: 4, removedAt: null, subject: { name: 'English' } });
  db.seed('enrollmentHandoverField', { handoverId: 'ho-1', fieldKey: KEY, value: plan(ENGLISH), origin: 'MENTOR_COLLECTED', salesValue: null, createdByUserId: 'mentor-1', updatedByUserId: 'mentor-1' });
  db.seed('mentoringActivation', { id: 'act-1', studentId: 'stu-1', handoverId: 'ho-1', leadId: 'lead-1', status, currentStage: 7, currentMentorUserId: 'mentor-1', activatedAt });
  for (let i = 1; i <= 7; i++) db.seed('mentoringStage', { activationId: 'act-1', stageNumber: i, key: `S${i}`, status: 'COMPLETED' });
  db.seed('employee', { id: 'e-t', userId: 'u-t', firstName: 'Anjali', lastName: 'Nair', employmentStatus: 'ACTIVE' });
  db.seed('tutorProfile', { id: 'tp-t', employeeId: 'e-t', tutorOperationalStatus: 'ACTIVE', profilePhotoUrl: null });
  for (const s of ['sub-en', 'sub-ma']) db.seed('tutorSubject', { tutorProfileId: 'tp-t', subjectId: s, isActive: true });
  db.seed('tutorGrade', { tutorProfileId: 'tp-t', gradeId: 'g-8', isActive: true });
  for (const d of [1, 2, 3]) db.seed('tutorAvailabilitySlot', { tutorProfileId: 'tp-t', dayOfWeek: d, startTime: at('14:00'), endTime: at('18:00'), isActive: true });
  db.seed('mentoringTutorAssignment', { id: 'as-en', activationId: 'act-1', subjectId: 'sub-en', tutorProfileId: 'tp-t', status: 'ACTIVE', startDate: null, scheduleSnapshot: {}, reviewDetail: null });
  const row = () => db.rows('mentoringActivation')[0];
  return { db, statuses, workflow, tutors, capacity, row, scope: (id: string) => access.scopeFor(id), perms: (id: string) => new Set(PERMS[id]) };
}

describe('what a status change must say', () => {
  const ok = (b: unknown) => checkStatusChange(b, '2026-12-17');
  it('needs a reason from the list to pause or stop, and details for another reason', () => {
    expect(ok({ action: 'PAUSE' })).toMatchObject({ ok: false });
    expect(ok({ action: 'PAUSE', reasonCode: 'COMPLETED' })).toMatchObject({ ok: false }); // a stop reason
    expect(ok({ action: 'STOP', reasonCode: 'constructor' })).toMatchObject({ ok: false });
    expect(ok({ action: 'STOP', reasonCode: 'OTHER', details: '  ' })).toMatchObject({ ok: false });
    expect(ok({ action: 'STOP', reasonCode: 'OTHER', details: ' Moved school ' })).toMatchObject({ ok: true, value: { details: 'Moved school' } });
  });
  it('takes a return date only after today, and only for a pause', () => {
    expect(ok({ action: 'PAUSE', reasonCode: 'TRAVEL', expectedReturnOn: '2026-12-17' })).toMatchObject({ ok: false });
    expect(ok({ action: 'PAUSE', reasonCode: 'TRAVEL', expectedReturnOn: '2026-13-40' })).toMatchObject({ ok: false });
    expect(ok({ action: 'PAUSE', reasonCode: 'TRAVEL', expectedReturnOn: '2027-01-04' })).toMatchObject({ ok: true, value: { expectedReturnOn: '2027-01-04' } });
    expect(ok({ action: 'STOP', reasonCode: 'RELOCATED', expectedReturnOn: '2027-01-04' })).toMatchObject({ ok: true, value: { expectedReturnOn: null } });
  });
});

describe('pausing, stopping and restarting', () => {
  const pause = { action: 'PAUSE', reasonCode: 'NOT_A_REASON' };
  it('pauses with the reason and restarts to Active', async () => {
    const w = world();
    const mentor = await w.scope('mentor-1');
    await expect(w.statuses.change('act-1', pause, mentor)).rejects.toBeInstanceOf(BadRequestException);
    await w.statuses.change('act-1', { action: 'PAUSE', reasonCode: 'TRAVEL', details: 'Back after the holidays' }, mentor);
    expect(w.row().status).toBe('STUDENT_PAUSED');
    const view = await w.statuses.view('act-1', mentor);
    expect(view.current).toMatchObject({ kind: 'PAUSE', reason: 'Travel or vacation', details: 'Back after the holidays', to: null });
    expect(view.actions).toEqual(['RESTART', 'STOP']);
    await w.statuses.change('act-1', { action: 'RESTART' }, mentor);
    expect(w.row().status).toBe('ACTIVATED');
    const after = await w.statuses.view('act-1', mentor);
    expect(after.current).toBeNull();
    expect(after.periods).toHaveLength(1);
    expect(w.capacity.assertCanTake).not.toHaveBeenCalled();
    expect(w.db.rows('mentoringEvent').map((e: any) => e.type)).toEqual(expect.arrayContaining(['STUDENT_PAUSED', 'STUDENT_RESTARTED']));
  });

  it('can stop a paused student, and a restart then goes back to Active and checks the Mentor and the tutors', async () => {
    const w = world();
    const head = await w.scope('head-1');
    await w.statuses.change('act-1', { action: 'PAUSE', reasonCode: 'PAYMENT' }, head);
    await w.statuses.change('act-1', { action: 'STOP', reasonCode: 'NO_RESPONSE' }, head);
    expect(w.row().status).toBe('STUDENT_STOPPED');
    expect(w.db.rows('workflowHold').filter((h: any) => !h.resolvedAt)).toHaveLength(1);
    const recheck = jest.spyOn(w.tutors, 'recheckAfterRestart');
    await w.statuses.change('act-1', { action: 'RESTART' }, head);
    expect(w.row().status).toBe('ACTIVATED');
    expect(w.capacity.assertCanTake).toHaveBeenCalledTimes(1);
    expect(recheck).toHaveBeenCalledTimes(1);
  });

  it('returns a student still being set up to the same place', async () => {
    const w = world('ACTIVATION_IN_PROGRESS', null);
    const mentor = await w.scope('mentor-1');
    await w.statuses.change('act-1', { action: 'STOP', reasonCode: 'PARENT_REQUEST' }, mentor);
    await w.statuses.change('act-1', { action: 'RESTART' }, mentor);
    expect(w.row().status).toBe('ACTIVATION_IN_PROGRESS');
    expect(w.db.rows('notification').some((n: any) => n.recipientUserId === 'u-t')).toBe(false);
  });

  it('is for the assigned Mentor and the Mentoring Head only, and only where it makes sense', async () => {
    const w = world();
    const body = { action: 'PAUSE', reasonCode: 'TRAVEL' };
    for (const who of ['mentor-2', 'ceo-1']) await expect(w.statuses.change('act-1', body, await w.scope(who))).rejects.toBeInstanceOf(ForbiddenException);
    expect((await w.statuses.view('act-1', await w.scope('ceo-1'))).actions).toEqual([]);
    await expect(w.statuses.change('act-1', { action: 'RESTART' }, await w.scope('mentor-1'))).rejects.toBeInstanceOf(ConflictException);
  });

  it('tells the tutor that classes are paused, never why', async () => {
    const w = world();
    await w.statuses.change('act-1', { action: 'PAUSE', reasonCode: 'OTHER', details: 'Unhappy with the tutor' }, await w.scope('mentor-1'));
    const mine = w.db.rows('notification').filter((n: any) => n.recipientUserId === 'u-t');
    expect(mine).toHaveLength(1);
    expect(JSON.stringify(mine)).not.toMatch(/Unhappy|reason/i);
    expect(mine[0].message).toContain('paused');
  });
});

describe('what a pause does to the work', () => {
  const stages = [{ stageNumber: 3, status: 'COMPLETED' }];
  it('keeps earlier classes open for verification and leaves out everything from the pause on', () => {
    expect(classEligibility({ status: 'STUDENT_PAUSED' }, stages).eligible).toBe(true);
    expect(classEligibility({ status: 'STUDENT_STOPPED' }, stages).eligible).toBe(true);
    const boundary = { activatedAt: new Date('2026-01-01'), holds: [{ from: new Date('2026-06-10'), to: new Date('2026-06-20') }] };
    expect([new Date('2026-06-09'), new Date('2026-06-12'), new Date('2026-06-21')].map((d) => operationalAt(boundary, d))).toEqual([true, false, true]);
  });
  it('stops exams and meetings', () => {
    expect(studentEligibility({ status: 'STUDENT_PAUSED' })).toEqual({ eligible: false, reason: 'PAUSED' });
    expect(studentEligibility({ status: 'STUDENT_STOPPED' })).toEqual({ eligible: false, reason: 'STOPPED' });
  });
});

describe('adding a subject for an Active student', () => {
  it('adds it, saves its schedule and chooses its tutor, with classes from tomorrow at the earliest', async () => {
    const w = world();
    await w.workflow.addSubject('act-1', 'mentor-1', { subjectId: 'sub-ma', monthlyHours: 4, hoursPeriod: 'WEEKLY' }, w.perms('mentor-1'));
    expect(w.db.rows('requirement').some((r: any) => r.subjectId === 'sub-ma')).toBe(true);
    await w.workflow.updateHandoverField('act-1', KEY, plan(ENGLISH, MATHS), 'mentor-1', plan(ENGLISH), w.perms('mentor-1'));
    await w.tutors.assign('act-1', 'sub-ma', 'tp-t', 'mentor-1', w.perms('mentor-1'));
    const maths = w.db.rows('mentoringTutorAssignment').find((a: any) => a.subjectId === 'sub-ma')!;
    expect(maths.startDate.getTime()).toBeGreaterThan(Date.now() - 24 * 3600_000);
    expect(maths.startDate.toISOString().slice(0, 10) > new Date(Date.now() - 12 * 3600_000).toISOString().slice(0, 10)).toBe(true);
  });

  it('leaves a subject whose classes have started as it is', async () => {
    const w = world();
    const moved = subject('sub-en', 'English', 'Wednesday');
    await expect(w.workflow.updateHandoverField('act-1', KEY, plan(moved), 'mentor-1', plan(ENGLISH), w.perms('mentor-1'))).rejects.toThrow(/classes that already started/);
    await expect(w.workflow.removeSubject('act-1', 'sub-en', 'mentor-1', { reason: 'Dropped' }, w.perms('mentor-1'))).rejects.toThrow(/classes that already started/);
    await expect(w.tutors.unassign('act-1', 'sub-en', 'x', 'mentor-1', w.perms('mentor-1'))).rejects.toThrow(/classes that already started/);
  });

  it('asks for a restart first when the student is paused', async () => {
    const w = world('STUDENT_PAUSED');
    await expect(w.workflow.addSubject('act-1', 'mentor-1', { subjectId: 'sub-ma', monthlyHours: 4 } as any, w.perms('mentor-1'))).rejects.toThrow(/Restart the student first/);
  });
});
