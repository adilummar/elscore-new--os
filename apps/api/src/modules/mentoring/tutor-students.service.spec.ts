/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access */
import { NotFoundException } from '@nestjs/common';

import { PERMISSIONS_KEY } from '../../common/rbac/require-permissions.decorator';

import { MentoringAccessService } from './mentoring-access.service';
import { MentoringClassService } from './mentoring-class.service';
import { MentoringHistoryService } from './mentoring-history.service';
import { MentoringLearningPlanService } from './mentoring-learning-plan.service';
import { MentoringReminderService } from './mentoring-reminder.service';
import { MentoringSlaService } from './mentoring-sla.service';
import { MentoringTutorService } from './mentoring-tutor.service';
import { FakeDb } from './testing/mentoring-fake-db';
import { TutorStudentsController } from './tutor-students.controller';
import { TutorStudentsService } from './tutor-students.service';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const NOW = new Date('2026-11-09T12:00:00+04:00'); // a Monday

const scheduled = (subjectId: string, subjectName: string) => ({
  subjectId, subjectName, gradeId: 'g-8', gradeName: 'Grade 8', frequency: 'WEEKLY', totalMinutes: 60, distribution: 'EQUAL', startDate: '2026-11-09',
  sessions: [{ day: 'Monday', start: '15:00', end: '16:00', durationMinutes: 60 }],
});

function world(planStatus: string | null = 'APPROVED') {
  const db = new FakeDb();
  db.seed('subject', { id: 'sub-en', name: 'English' });
  db.seed('subject', { id: 'sub-ma', name: 'Mathematics' });
  db.seed('grade', { id: 'g-8', name: 'Grade 8' });
  db.seed('curriculum', { id: 'cbse', name: 'CBSE' });
  db.seed('employee', { id: 'e-mentor', userId: 'mentor-1', firstName: 'Mira', lastName: 'Mentor' });
  for (const key of ['meera', 'rahul']) {
    db.seed('employee', { id: `e-${key}`, userId: `u-${key}`, firstName: key, lastName: 'Tutor' });
    db.seed('tutorProfile', { id: `tp-${key}`, employeeId: `e-${key}`, tutorOperationalStatus: 'ACTIVE' });
  }
  for (const k of ['A', 'B']) {
    db.seed('student', { id: `stu-${k}`, firstName: 'Student', lastName: k, gradeId: 'g-8', curriculumId: 'cbse', schoolName: 'Synthetic School', teachingLanguage: 'English', notes: 'PRIVATE NOTE' });
    db.seed('mentoringActivation', { id: `act-${k}`, leadId: `lead-${k}`, studentId: `stu-${k}`, handoverId: `ho-${k}`, status: 'ACTIVATED', activatedAt: day('2026-11-01'), currentMentorUserId: 'mentor-1' });
    db.seed('mentoringStage', { activationId: `act-${k}`, stageNumber: 3, key: 'TIMETABLE_CREATION', status: 'COMPLETED' });
    db.seed('enrollmentHandoverField', { handoverId: `ho-${k}`, fieldKey: 'timetable.schedule', value: { version: 2, subjects: [scheduled('sub-en', 'English'), scheduled('sub-ma', 'Mathematics')] } });
  }
  const book = (id: string, activationId: string, subjectId: string, tutorProfileId: string, startMinute: number, status = 'ACTIVE') => {
    db.seed('mentoringTutorAssignment', { id, activationId, subjectId, tutorProfileId, status, startDate: day('2026-11-09'), endDate: null });
    db.seed('mentoringTutorAssignmentSession', { assignmentId: id, tutorProfileId, dayOfWeek: 1, frequency: 'WEEKLY', week: null, occurrences: [], startMinute, endMinute: startMinute + 60 });
  };
  book('as-meera-a', 'act-A', 'sub-en', 'tp-meera', 900);
  book('as-rahul-a', 'act-A', 'sub-ma', 'tp-rahul', 1020);
  book('as-rahul-b', 'act-B', 'sub-ma', 'tp-rahul', 1140);
  book('as-meera-b', 'act-B', 'sub-en', 'tp-meera', 600, 'ENDED');
  if (planStatus) {
    db.seed('mentoringLearningPlan', { id: 'plan-A', activationId: 'act-A', status: planStatus });
    for (const [subjectId, description] of [['sub-en', 'ENGLISH PLAN'], ['sub-ma', 'MATHS PLAN']]) {
      db.seed('mentoringLearningPlanSubject', { planId: 'plan-A', subjectId, description, objectives: 'Read well', topics: 'Tenses\nArticles', outcomes: '', startsOn: day('2026-11-09'), endsOn: day('2026-12-08'), createdByUserId: 'mentor-1' });
    }
  }
  db.seed('mentoringReviewMeeting', { activationId: 'act-A', kind: 'MONTHLY_REVIEW', status: 'SCHEDULED', scheduledFor: day('2026-12-08') });
  const history = new MentoringHistoryService({ recordInTx: jest.fn() } as any);
  const access = new MentoringAccessService({ getPermissionsForUser: jest.fn() } as any);
  const classes = new MentoringClassService(db as any, access, history, new MentoringSlaService(db as any, access), new MentoringReminderService(db as any), {} as any, new MentoringTutorService(db as any, history));
  return { db, service: new TutorStudentsService(db as any, classes, new MentoringLearningPlanService(db as any, access, history)) };
}

describe("the tutor's students", () => {
  it('lists only the students the tutor teaches now, with their own subjects and next class', async () => {
    const w = world();
    await expect(w.service.list('u-meera', NOW)).resolves.toEqual([{
      id: 'act-A', name: 'Student A', grade: 'Grade 8', curriculum: 'CBSE', status: 'ACTIVE', subjects: [{ id: 'sub-en', name: 'English' }],
      nextClass: { subjectId: 'sub-en', subjectName: 'English', date: '2026-11-09', startMinute: 900, endMinute: 960 },
    }]);
    expect((await w.service.list('u-rahul', NOW)).map((s) => s.name)).toEqual(['Student A', 'Student B']);
  });

  it('moves on to the next week once the class is over', async () => {
    const [s] = await world().service.list('u-meera', new Date('2026-11-09T16:30:00+04:00'));
    expect(s.nextClass?.date).toBe('2026-11-16');
  });

  it("shows the tutor's subject and its monthly plan, and nothing of the other tutor's subject", async () => {
    const p = await world().service.profile('u-meera', 'act-A', NOW);
    expect(p).toMatchObject({ mentorName: 'Mira Mentor', school: 'Synthetic School', reviewDate: '2026-12-08' });
    expect(p.subjectDetails).toEqual([expect.objectContaining({
      name: 'English', grade: 'Grade 8', startDate: '2026-11-09', sessions: [{ dayOfWeek: 1, frequency: 'WEEKLY', week: null, occurrences: [], startMinute: 900, endMinute: 960 }],
      plan: { description: 'ENGLISH PLAN', objectives: 'Read well', topics: 'Tenses\nArticles', outcomes: '', startsOn: '2026-11-09', endsOn: '2026-12-08', updating: false },
    })]);
    const text = JSON.stringify(p);
    for (const hidden of ['MATHS PLAN', 'Mathematics', 'PRIVATE NOTE', 'lead-A', 'tp-rahul']) expect(text).not.toContain(hidden);
  });

  it("refuses another tutor's student, a student no longer taught, and someone who is not a tutor", async () => {
    const w = world();
    await expect(w.service.profile('u-meera', 'act-B', NOW)).rejects.toBeInstanceOf(NotFoundException);
    await expect(w.service.profile('u-meera', 'nothing', NOW)).rejects.toBeInstanceOf(NotFoundException);
    await expect(w.service.list('mentor-1', NOW)).rejects.toThrow('You do not have a tutor profile.');
  });

  it('never shows a draft: there is no plan yet, or the last approved version stays', async () => {
    const w = world('DRAFT');
    expect((await w.service.profile('u-meera', 'act-A', NOW)).subjectDetails[0].plan).toBeNull();
    const old = { subjectId: 'sub-en', description: 'APPROVED BEFORE', objectives: '', topics: '', outcomes: '', startsOn: '2026-11-09', endsOn: '2026-12-08' };
    w.db.seed('mentoringLearningPlanRevision', { planId: 'plan-A', version: 1, kind: 'APPROVED', snapshot: { status: 'APPROVED', endsOn: '2026-12-08', reviewMeetingId: null, subjects: [old] } });
    w.db.seed('mentoringLearningPlanRevision', { planId: 'plan-A', version: 2, kind: 'REOPENED', snapshot: { status: 'DRAFT', endsOn: null, reviewMeetingId: null, subjects: [] } });
    expect((await w.service.profile('u-meera', 'act-A', NOW)).subjectDetails[0].plan).toMatchObject({ description: 'APPROVED BEFORE', updating: true });
    expect((await world('READY_FOR_REVIEW').service.profile('u-meera', 'act-A', NOW)).subjectDetails[0].plan?.description).toBe('ENGLISH PLAN');
    expect((await world(null).service.profile('u-meera', 'act-A', NOW)).subjectDetails[0].plan).toBeNull();
  });

  it('says paused without a reason, and leaves out a cancelled student', async () => {
    const w = world();
    const row = w.db.rows('mentoringActivation').find((a) => a.id === 'act-A')!;
    row.status = 'STUDENT_PAUSED';
    expect((await w.service.list('u-meera', NOW))[0].status).toBe('PAUSED');
    row.status = 'CANCELLED';
    await expect(w.service.list('u-meera', NOW)).resolves.toEqual([]);
  });

  it('needs the tutor portal permission on both routes', () => {
    const proto = TutorStudentsController.prototype as any;
    for (const name of ['list', 'profile']) expect(Reflect.getMetadata(PERMISSIONS_KEY, proto[name])).toEqual(['tutor.portal.read']);
  });
});
