/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access */
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { PERMISSIONS_KEY } from '../../common/rbac/require-permissions.decorator';

import { MentoringAccessService, MentoringScope } from './mentoring-access.service';
import { MentoringHistoryService } from './mentoring-history.service';
import { MentoringLearningPlanService, learningPlanProblems } from './mentoring-learning-plan.service';
import { MentoringWorkflowController } from './mentoring-workflow.controller';
import { FakeDb } from './testing/mentoring-fake-db';

const scope = (userId: string, perms: string[], all = false): MentoringScope => ({ userId, perms: new Set(perms), all, assigned: perms.includes('mentoring.student.read-assigned') });
const MENTOR = scope('mentor-1', ['mentoring.student.read-assigned', 'mentoring.stage.work']);
const OTHER = scope('mentor-2', ['mentoring.student.read-assigned', 'mentoring.stage.work']);
const HEAD = scope('head-1', ['mentoring.student.read-all'], true);
const NOBODY = scope('nobody', []);

const MEETING = '2026-12-10';
const timed = (d: string) => ({ day: d, durationMinutes: 60, start: '16:00', end: '17:00' });
const subject = (id: string, name: string, day: string) => ({ subjectId: id, subjectName: name, gradeId: 'g-10', gradeName: 'Grade 10', frequency: 'WEEKLY', totalMinutes: 60, distribution: 'EQUAL', sessions: [timed(day)], startDate: '2026-11-10' });
const SCHEDULE = { version: 2, subjects: [subject('sub-ma', 'Mathematics', 'Tuesday'), subject('sub-en', 'English', 'Wednesday'), subject('sub-sc', 'Science', 'Thursday')] };
const SUBJECTS: Array<[string, string]> = [['sub-ma', 'Mathematics'], ['sub-en', 'English'], ['sub-sc', 'Science']];
const texts = (id: string, name: string, over: object = {}) => ({ subjectId: id, objectives: `${name} objectives`, topics: `${name} topics`, outcomes: `${name} outcome`, ...over });
const whole = (over: object = {}) => ({ startsOn: '2026-11-10', endsOn: null, subjects: SUBJECTS.map(([id, name]) => texts(id, name)), ...over });

function world(stageStatus = 'IN_PROGRESS') {
  const db = new FakeDb();
  db.seed('lead', { id: 'lead-1' });
  db.seed('student', { id: 'stu-1', firstName: 'Synthetic', lastName: 'Student A' });
  db.seed('enrollmentHandover', { id: 'ho-1', status: 'COMPLETED' });
  db.seed('mentoringActivation', { id: 'act-1', leadId: 'lead-1', studentId: 'stu-1', handoverId: 'ho-1', status: 'ACTIVATION_IN_PROGRESS', currentStage: 5, currentMentorUserId: 'mentor-1' });
  db.seed('mentoringStage', { activationId: 'act-1', stageNumber: 5, key: 'INDIVIDUAL_LEARNING_PLAN', status: stageStatus });
  db.seed('enrollmentHandoverField', { handoverId: 'ho-1', fieldKey: 'timetable.schedule', value: SCHEDULE, origin: 'MENTOR_COLLECTED', updatedByUserId: 'mentor-1' });
  db.seed('employee', { id: 'e-1', userId: 'mentor-1', firstName: 'Mira', lastName: 'Mentor' });
  const history = new MentoringHistoryService({ recordInTx: jest.fn().mockResolvedValue(undefined) } as any);
  const access = new MentoringAccessService({ getPermissionsForUser: jest.fn() } as any);
  const service = new MentoringLearningPlanService(db as any, access, history);
  const save = (over: object = {}, userId = 'mentor-1') => service.savePlan('act-1', whole(over), userId);
  const approve = async () => { await service.markReady('act-1', 'mentor-1'); await service.approve('act-1', 'mentor-1'); };
  const events = (type: string) => db.rows('mentoringEvent').filter((e) => e.type === type);
  const problems = () => learningPlanProblems(db as any, db.rows('mentoringActivation')[0] as any);
  return { db, service, save, approve, events, problems };
}

describe('one plan for the student', () => {
  it('lists every subject of the saved schedule and suggests one start date', async () => {
    const v = await world().service.get('act-1', MENTOR);
    expect(v).toMatchObject({ student: { name: 'Synthetic Student A' }, status: 'NOT_STARTED', period: { startsOn: '2026-11-10', endsOn: null }, canEdit: true });
    expect(v.subjects.map((s) => [s.subjectName, s.gradeName, s.status])).toEqual([['Mathematics', 'Grade 10', 'NOT_STARTED'], ['English', 'Grade 10', 'NOT_STARTED'], ['Science', 'Grade 10', 'NOT_STARTED']]);
  });

  it('saves the same start and end date for every subject, without a review meeting', async () => {
    const w = world();
    const v = await w.save({ startsOn: '2026-11-12', endsOn: '2026-12-12' });
    expect(v.period).toEqual({ startsOn: '2026-11-12', endsOn: '2026-12-12' });
    expect(v.subjects.map((s) => [s.plan?.objectives, s.plan?.startsOn, s.plan?.endsOn])).toEqual(SUBJECTS.map(([, name]) => [`${name} objectives`, '2026-11-12', '2026-12-12']));
    expect(w.db.rows('mentoringLearningPlan')).toHaveLength(1);
    expect(w.db.rows('mentoringLearningPlan')[0]).toMatchObject({ endsOn: new Date('2026-12-12T00:00:00Z') });
  });

  it('keeps unfinished work, and saving again updates the same rows', async () => {
    const w = world();
    const v = await w.save({ subjects: [texts('sub-ma', 'Mathematics', { topics: '' })] });
    expect(v.subjects.map((s) => s.status)).toEqual(['DRAFT', 'NOT_STARTED', 'NOT_STARTED']);
    expect(v.status).toBe('DRAFT');
    await w.save();
    expect(w.db.rows('mentoringLearningPlanSubject')).toHaveLength(3);
    const revisions = w.db.rows('mentoringLearningPlanRevision').length;
    await w.save();
    expect(w.db.rows('mentoringLearningPlanRevision')).toHaveLength(revisions); // nothing changed, nothing written
  });

  it('replaces an older description with the texts that are sent', async () => {
    const w = world();
    await w.save();
    w.db.rows('mentoringLearningPlanSubject')[0].description = 'Older plan';
    expect((await w.save()).subjects[0].plan?.description).toBe('');
  });

  it('refuses a subject outside the schedule and a missing start date, and writes nothing', async () => {
    const w = world();
    await expect(w.save({ subjects: [texts('sub-history', 'History')] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(w.save({ startsOn: '' })).rejects.toThrow('start date');
    expect(w.db.rows('mentoringLearningPlan')).toHaveLength(0);
  });
});

describe('the monthly review meeting and the end date', () => {
  it('gives the plan its end date when none was chosen, and records it', async () => {
    const w = world();
    await w.save();
    expect((await w.service.get('act-1', MENTOR)).status).toBe('PENDING_REVIEW_DATE');
    await expect(w.service.markReady('act-1', 'mentor-1')).rejects.toThrow('Set the end date.');
    await expect(w.service.scheduleMonthlyReview('act-1', MEETING, 'next-phase-user')).resolves.toMatchObject({ date: MEETING, plansUpdated: 1 });
    const v = await w.service.get('act-1', MENTOR);
    expect(v.period.endsOn).toBe(MEETING);
    expect(v.status).toBe('DRAFT');
    expect(w.db.rows('mentoringLearningPlanRevision').pop()).toMatchObject({ kind: 'REVIEW_DATE_SYNCED', changedByUserId: 'next-phase-user', reason: `The monthly review meeting was scheduled for ${MEETING}.` });
    expect(w.events('MENTORING_LEARNING_PLAN_DATES_SYNCED')).toHaveLength(1);
  });

  it('keeps an earlier end date the Mentor chose, and refuses a later one', async () => {
    const w = world();
    await w.save({ endsOn: '2026-12-01' });
    await w.approve();
    await w.service.scheduleMonthlyReview('act-1', MEETING, 'u');
    expect(await w.service.get('act-1', MENTOR)).toMatchObject({ status: 'APPROVED', period: { endsOn: '2026-12-01' } });
    await expect(w.save({ endsOn: '2026-12-11' })).rejects.toThrow('cannot end after the monthly review meeting');
  });

  it('scheduling the same date again changes nothing; a bad date or one before the plan starts is refused', async () => {
    const w = world();
    await w.save();
    await w.service.scheduleMonthlyReview('act-1', MEETING, 'u');
    await expect(w.service.scheduleMonthlyReview('act-1', MEETING, 'u')).resolves.toMatchObject({ plansUpdated: 0 });
    expect(w.db.rows('mentoringReviewMeeting')).toHaveLength(1);
    await expect(w.service.scheduleMonthlyReview('act-1', 'soon', 'u')).rejects.toBeInstanceOf(BadRequestException);
    await expect(w.service.scheduleMonthlyReview('act-1', '2026-11-09', 'u')).rejects.toThrow('cannot be before 2026-11-10');
  });

  it('moves the end date with the meeting, asks for approval again, and keeps the approved version', async () => {
    const w = world();
    await w.save();
    await w.service.scheduleMonthlyReview('act-1', MEETING, 'u');
    await w.approve();
    await w.service.scheduleMonthlyReview('act-1', '2026-12-17', 'u');
    expect(await w.service.get('act-1', MENTOR)).toMatchObject({ status: 'READY_FOR_REVIEW', period: { endsOn: '2026-12-17' } });
    expect(w.db.rows('mentoringLearningPlanRevision').find((r) => r.kind === 'APPROVED')!.snapshot.endsOn).toBe(MEETING);
  });

  it('cancelling the meeting keeps the dates of the plan', async () => {
    const w = world();
    await w.save();
    await w.service.scheduleMonthlyReview('act-1', MEETING, 'u');
    await expect(w.service.cancelMonthlyReview('act-1', 'Parent unavailable', 'u')).resolves.toEqual({ cancelled: true });
    expect(await w.service.get('act-1', MENTOR)).toMatchObject({ period: { endsOn: MEETING }, meeting: null });
    await expect(w.service.cancelMonthlyReview('act-1', 'again', 'u')).resolves.toEqual({ cancelled: false });
  });
});

describe('approving, and what still stands in the way', () => {
  it('names what is missing until the plan is approved', async () => {
    const w = world();
    expect(await w.problems()).toEqual(['Mathematics: no learning plan yet.', 'English: no learning plan yet.', 'Science: no learning plan yet.', 'Set the end date.']);
    await w.save({ endsOn: '2026-12-12', subjects: SUBJECTS.slice(0, 2).map(([id, name]) => texts(id, name)) });
    expect(await w.problems()).toEqual(['Science: no learning plan yet.']);
    await expect(w.service.markReady('act-1', 'mentor-1')).rejects.toThrow('Science: no learning plan yet.');
    await expect(w.service.approve('act-1', 'mentor-1')).rejects.toBeInstanceOf(ConflictException);
    await w.save({ endsOn: '2026-12-12' });
    expect(await w.problems()).toEqual(['Approve the plan.']);
    await w.approve();
    expect(await w.problems()).toEqual([]);
    expect(w.db.rows('mentoringLearningPlan')[0]).toMatchObject({ status: 'APPROVED', approvedByUserId: 'mentor-1' });
    expect(w.events('MENTORING_LEARNING_PLAN_APPROVED')).toHaveLength(1);
  });

  it.each([['the stage is completed', 'ACTIVATION_IN_PROGRESS'], ['the student is Active', 'ACTIVATED']])('an approved plan can be changed after %s, and the approved version stays', async (_when, status) => {
    const w = world();
    await w.save({ endsOn: '2026-12-12' });
    await w.approve();
    w.db.rows('mentoringStage')[0].status = 'COMPLETED';
    w.db.rows('mentoringActivation')[0].status = status;
    expect((await w.service.get('act-1', MENTOR)).canEdit).toBe(true);
    const v = await w.save({ endsOn: '2026-12-15', subjects: [texts('sub-ma', 'Mathematics', { topics: 'Geometry' })] });
    expect(v).toMatchObject({ status: 'DRAFT', period: { endsOn: '2026-12-15' } });
    expect(v.subjects.map((s) => s.plan?.topics)).toEqual(['Geometry', 'English topics', 'Science topics']);
    const approved = w.db.rows('mentoringLearningPlanRevision').find((r) => r.kind === 'APPROVED')!.snapshot;
    expect(approved.subjects.find((s: any) => s.subjectId === 'sub-ma').topics).toBe('Mathematics topics');
    expect(w.db.rows('mentoringLearningPlanRevision').pop()).toMatchObject({ kind: 'REOPENED', changedByUserId: 'mentor-1' });
    await w.approve();
    expect((await w.service.get('act-1', MENTOR)).status).toBe('APPROVED');
  });
});

describe('who may read and change it', () => {
  it('the assigned Mentor and the Head can read; another Mentor and someone with no access cannot', async () => {
    const w = world();
    await expect(w.service.get('act-1', MENTOR)).resolves.toBeDefined();
    await expect(w.service.get('act-1', HEAD)).resolves.toBeDefined();
    await expect(w.service.get('act-1', OTHER)).rejects.toBeInstanceOf(NotFoundException);
    await expect(w.service.get('act-1', NOBODY)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('only the assigned Mentor can edit; the Head and another Mentor are refused, and nothing is written', async () => {
    const w = world();
    expect((await w.service.get('act-1', HEAD)).canEdit).toBe(false);
    expect((await w.service.get('act-1', MENTOR)).canEdit).toBe(true);
    await expect(w.save({}, 'mentor-2')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(w.save({}, 'head-1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(w.service.markReady('act-1', 'mentor-2')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(w.service.approve('act-1', 'mentor-2')).rejects.toBeInstanceOf(ForbiddenException);
    expect(w.db.rows('mentoringLearningPlan')).toHaveLength(0);
  });

  it('cannot be edited before the stage is started, or while the workflow is on hold', async () => {
    const notStarted = world('NOT_STARTED');
    await expect(notStarted.save()).rejects.toThrow('Start the Individual Learning Plan stage first');
    expect((await notStarted.service.get('act-1', MENTOR)).canEdit).toBe(false);
    const held = world();
    held.db.rows('mentoringActivation')[0].status = 'ACTIVATION_ON_HOLD';
    await expect(held.save()).rejects.toBeInstanceOf(ConflictException);
    held.db.rows('mentoringActivation')[0].status = 'STUDENT_STOPPED';
    await expect(held.save()).rejects.toThrow('stopped');
  });

  it('every write route needs the work permission, and the read route is scoped in the query', () => {
    const proto = MentoringWorkflowController.prototype as any;
    for (const name of ['saveLearningPlan', 'markLearningPlanReady', 'approveLearningPlan']) expect(Reflect.getMetadata(PERMISSIONS_KEY, proto[name])).toEqual(['mentoring.stage.work']);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, proto.learningPlan)).toBeUndefined();
    expect(proto.scheduleMonthlyReview).toBeUndefined(); // the meeting is scheduled by the next phase, not from this stage
  });

  it('does not touch the stage checklist: saving and approving tick nothing', async () => {
    const w = world();
    await w.save({ endsOn: '2026-12-12' });
    await w.approve();
    expect(w.db.rows('stageChecklistResponse')).toHaveLength(0);
    expect(w.db.rows('mentoringStage')[0].status).toBe('IN_PROGRESS');
  });
});
