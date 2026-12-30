/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument */
import { ForbiddenException, NotFoundException } from '@nestjs/common';

import { PERMISSIONS_KEY } from '../../common/rbac/require-permissions.decorator';

import { MentoringAccessService, MentoringScope } from './mentoring-access.service';
import { MentoringClassService } from './mentoring-class.service';
import { MentoringHistoryService } from './mentoring-history.service';
import { MentoringPaymentController } from './mentoring-payment.controller';
import { MentoringPaymentService } from './mentoring-payment.service';
import { MentoringReminderJobsService } from './mentoring-reminder-jobs.service';
import { MentoringReminderService } from './mentoring-reminder.service';
import { MentoringSlaService } from './mentoring-sla.service';
import { MentoringTutorService } from './mentoring-tutor.service';
import { FakeDb } from './testing/mentoring-fake-db';
import { verifyWithStagesDone } from './testing/finish-stages';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const at = (date: string, time = '12:00') => new Date(`${date}T${time}:00+04:00`);
const MON = '2026-12-07';
const scope = (userId: string, perms: string[], all = false): MentoringScope => ({ userId, perms: new Set(perms), all, assigned: perms.includes('mentoring.student.read-assigned') });
const MENTOR = scope('mentor-1', ['mentoring.student.read-assigned', 'mentoring.stage.work']);
const OTHER = scope('mentor-2', ['mentoring.student.read-assigned', 'mentoring.stage.work']);
const HEAD = scope('head-1', ['mentoring.student.read-all', 'mentoring.allocation.configure'], true);

/** Asha (mentor-1) and Basil (mentor-2): one hour every weekday, 100 AED an hour, 1,200 AED of tuition paid each, which is 12 classes. */
function world(opts: { enabled?: boolean; verified?: number; paid?: number } = {}) {
  const db = new FakeDb();
  db.seed('subject', { id: 'sub-en', name: 'English' });
  db.seed('user', { id: 'u-meera' });
  db.seed('employee', { id: 'e-meera', userId: 'u-meera', firstName: 'Meera', lastName: 'Thomas' });
  db.seed('employee', { id: 'e-m1', userId: 'mentor-1', firstName: 'Mira', lastName: 'Mentor' });
  db.seed('tutorProfile', { id: 'tp-meera', employeeId: 'e-meera' });
  db.seed('mentoringSetting', { id: 'default', stopUnpaidClasses: opts.enabled ?? false });
  for (const [id, first, mentor] of [['A', 'Asha', 'mentor-1'], ['B', 'Basil', 'mentor-2']] as const) {
    db.seed('student', { id: `stu-${id}`, firstName: first, lastName: 'Menon', businessId: `STU-${id}` });
    db.seed('mentoringActivation', { id: `act-${id}`, studentId: `stu-${id}`, status: 'ACTIVATED', activatedAt: day('2026-11-01'), currentMentorUserId: mentor });
    db.seed('mentoringStage', { activationId: `act-${id}`, stageNumber: 3, status: 'COMPLETED' });
    db.seed('mentoringTutorAssignment', { id: `as-class-${id}`, activationId: `act-${id}`, subjectId: 'sub-en', tutorProfileId: 'tp-meera', status: 'ACTIVE', startDate: day(MON), endDate: null });
    for (const d of [1, 2, 3, 4, 5]) db.seed('mentoringTutorAssignmentSession', { assignmentId: `as-class-${id}`, tutorProfileId: 'tp-meera', dayOfWeek: d, frequency: 'WEEKLY', week: null, occurrences: [], startMinute: 900, endMinute: 960 });
    db.seed('quotation', { id: `q-${id}`, studentId: `stu-${id}`, status: 'GENERATED', quotationNumber: `QUO-${id}`, currency: 'AED', normalMonthlyTotal: '1600', offerMonthlyTotal: null, sentToFinanceAt: day('2026-11-01'), lineItems: [{ subjectName: 'English', monthlyHours: '16', originalHourlyRate: '100', normalMonthlyAmount: '1600' }] });
  }
  const pay = (id: string, amount: number) => db.seed('invoice', { id: `inv-${id}-${amount}-${db.rows('invoice').length}`, businessId: 'INV', studentId: `stu-${id}`, status: 'PAID', total: String(amount), lineItems: [], installments: [], collections: [], payments: [{ id: 'p', businessId: 'PAY', amount: String(amount), status: 'SUCCESS', receivedAt: day('2026-11-01'), refunds: [] }] });
  pay('A', opts.paid ?? 1200);
  pay('B', 1200);
  const verify = (id: string, n: number, from = 0) => { for (let i = from; i < from + n; i++) db.seed('mentoringClassSession', { activationId: `act-${id}`, assignmentId: 'old', subjectId: 'sub-en', tutorProfileId: 'tp-meera', tutorUserId: 'u-meera', date: day(`2026-11-${String(i + 1).padStart(2, '0')}`), originalDate: day(`2026-11-${String(i + 1).padStart(2, '0')}`), originalStartMinute: 600, startMinute: 600, endMinute: 660, status: 'VERIFIED', verifiedMinutes: 60 }); };
  if (opts.verified) verify('A', opts.verified);

  const history = new MentoringHistoryService({ recordInTx: jest.fn() } as any);
  const access = new MentoringAccessService({ getPermissionsForUser: jest.fn() } as any);
  const sla = new MentoringSlaService(db as any, access);
  const reminders = new MentoringReminderService(db as any);
  const classes = new MentoringClassService(db as any, access, history, sla, reminders, { nextIdInTx: jest.fn() } as any, new MentoringTutorService(db as any, history));
  verifyWithStagesDone(classes, db);
  const payments = new MentoringPaymentService(db as any, access, classes, sla);
  const jobs = new MentoringReminderJobsService(db as any, classes, reminders, sla, payments);
  const upcoming = async (id: string, from: string, to: string, now = at(MON)) => (await classes.classesOf([`act-${id}`], from, to, now)).filter((c) => c.status === 'SCHEDULED').map((c) => c.date);
  return { db, payments, classes, jobs, pay, verify, upcoming, stops: () => db.rows('mentoringPaymentStop'), notes: () => db.rows('notification') };
}

describe("a student's paid class balance", () => {
  it('is read from the payments, the quotation and the verified classes', async () => {
    const w = world({ verified: 9 });
    expect(await w.payments.balanceFor('act-A', MENTOR, at(MON))).toMatchObject({ state: 'LOW', paidClasses: 12, usedClasses: 9, leftClasses: 3, stoppedSince: null });
  });

  it('is shown to the assigned Mentor and the department, and to nobody else', async () => {
    const w = world();
    await expect(w.payments.balanceFor('act-A', OTHER, at(MON))).rejects.toBeInstanceOf(NotFoundException);
    w.db.seed('mentoringTask', { activationId: 'act-A', assigneeUserId: 'mentor-2' }); // a task shows the student, not their money
    await expect(w.payments.balanceFor('act-A', OTHER, at(MON))).rejects.toBeInstanceOf(ForbiddenException);
    expect((await w.payments.balanceFor('act-A', HEAD, at(MON))).paidClasses).toBe(12);
  });
});

describe('the list of payments to follow up', () => {
  it('gives a Mentor their own students and the Head the department, leaving out those who are fine', async () => {
    const w = world({ verified: 9 });
    expect((await w.payments.list(MENTOR, at(MON))).rows.map((r) => r.studentName)).toEqual(['Asha Menon']);
    expect((await w.payments.list(OTHER, at(MON))).rows).toEqual([]);
    const head = await w.payments.list(HEAD, at(MON));
    expect(head).toMatchObject({ checked: 2, stopEnabled: false, canConfigure: true });
    expect(head.rows).toHaveLength(1);
  });

  it('puts who would be stopped first', async () => {
    const w = world({ verified: 9 });
    w.verify('B', 15);
    expect((await w.payments.list(HEAD, at(MON))).rows.map((r) => [r.studentName, r.state, r.stoppedSince])).toEqual([['Basil Menon', 'STOPPED', null], ['Asha Menon', 'LOW', null]]);
  });
});

describe('classes already held, for Finance', () => {
  const rows = [{ id: 'act-A', status: 'ACTIVATED', createdAt: day('2026-11-01') }];

  it('gives verified classes and past classes on the timetable nobody reported, but none still to come', async () => {
    const w = world({ verified: 2 });
    const held = (await w.payments.heldClasses(rows, at('2026-12-09', '15:30'))).get('act-A');
    // Classes run 15:00 to 16:00: Monday and Tuesday have passed, Wednesday's is still going on.
    expect(held?.map((c) => [c.date, c.minutes, c.verified])).toEqual([['2026-11-01', 60, true], ['2026-11-02', 60, true], ['2026-12-07', 60, false], ['2026-12-08', 60, false]]);
  });

  it('keeps only the verified classes of a cancelled activation', async () => {
    const w = world({ verified: 1 });
    const held = (await w.payments.heldClasses([{ ...rows[0], status: 'CANCELLED' }], at('2026-12-09'))).get('act-A');
    expect(held).toEqual([{ date: '2026-11-01', minutes: 60, subjectId: 'sub-en', verified: true }]);
  });
});

describe('the alerts', () => {
  it('reach the assigned Mentor once for one payment, however often the check runs', async () => {
    const w = world({ verified: 9 });
    expect((await w.payments.sync(at(MON))).alerts).toBe(1);
    expect((await w.payments.sync(at(MON))).alerts).toBe(0);
    expect(w.notes()).toEqual([expect.objectContaining({ recipientUserId: 'mentor-1', type: 'MENTORING_PAYMENT_LOW', action: '/mentoring/students/act-A?tab=payment' })]);
    w.verify('A', 3, 9);
    await w.payments.sync(at(MON));
    expect(w.notes().map((n) => n.type)).toEqual(['MENTORING_PAYMENT_LOW', 'MENTORING_PAYMENT_PENDING']);
  });
});

describe('stopping classes after 3 extra', () => {
  it('stops nobody while it is switched off', async () => {
    const w = world({ verified: 15 });
    await w.payments.sync(at(MON));
    expect(w.stops()).toHaveLength(0);
    expect(await w.upcoming('A', '2026-12-08', '2026-12-11')).toHaveLength(4);
  });

  it('lets the extra classes go on, then takes the next classes off the timetable, for that student only', async () => {
    const w = world({ enabled: true, verified: 14 });
    await w.payments.sync(at(MON));
    expect(w.stops()).toHaveLength(0);
    w.verify('A', 1, 14);
    expect(await w.payments.sync(at(MON, '16:30'))).toMatchObject({ stopped: 1 });
    expect(await w.payments.sync(at(MON, '16:35'))).toMatchObject({ stopped: 0 });
    expect(w.stops()).toHaveLength(1);
    // Today's class had already started, so it stays and can still be reported and verified.
    expect(await w.upcoming('A', MON, '2026-12-11', at(MON, '16:30'))).toEqual([MON]);
    expect(await w.upcoming('B', '2026-12-08', '2026-12-11')).toHaveLength(4);
    expect((await w.payments.balanceFor('act-A', MENTOR, at(MON, '16:30'))).stoppedSince).toBe(at(MON, '16:30').toISOString());
  });

  it('starts classes again after a payment, without bringing back the ones that were missed', async () => {
    const w = world({ enabled: true, verified: 15 });
    await w.payments.sync(at(MON, '16:30'));
    w.pay('A', 1200);
    expect(await w.payments.sync(at('2026-12-09'))).toMatchObject({ resumed: 1 });
    expect(await w.upcoming('A', '2026-12-08', '2026-12-11', at('2026-12-09'))).toEqual(['2026-12-09', '2026-12-10', '2026-12-11']);
    expect(await w.payments.balanceFor('act-A', MENTOR, at('2026-12-09'))).toMatchObject({ leftClasses: 9, waitingClasses: 1, stoppedSince: null });
    // A second stop later is a new one: the student has at most one open at a time.
    expect(w.stops()[0]).toMatchObject({ openKey: null });
  });

  it('never stops a student with no payment on record', async () => {
    const w = world({ enabled: true, verified: 20 });
    w.db.rows('invoice').splice(0, 1);
    await w.payments.sync(at(MON));
    expect(w.stops()).toHaveLength(0);
    expect((await w.payments.list(MENTOR, at(MON))).rows[0]).toMatchObject({ state: 'UNKNOWN', unknownReason: 'NO_PAYMENT' });
  });

  it('applies the switch at once both ways and records who did it', async () => {
    const w = world({ verified: 15 });
    expect(await w.payments.setStopEnabled(true, 'head-1', at(MON))).toMatchObject({ stopEnabled: true, stopped: 1 });
    expect(await w.payments.setStopEnabled(false, 'head-1', at(MON))).toMatchObject({ stopEnabled: false, resumed: 1 });
    expect(w.db.rows('auditEvent').map((e) => [e.actorUserId, e.newValue])).toEqual([['head-1', { stopUnpaidClasses: true }], ['head-1', { stopUnpaidClasses: false }]]);
  });

  it('only someone who configures the department can use the switch', () => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, MentoringPaymentController.prototype.setStop)).toEqual(['mentoring.allocation.configure']);
  });

  it('runs with the reminder job, so a stopped class gets no reminder, and a failure never holds the reminders back', async () => {
    const w = world({ enabled: true, verified: 15 });
    await w.jobs.run(at(MON, '16:30'));
    expect(w.stops()).toHaveLength(1);
    expect(w.db.rows('mentoringReminder').filter((r) => r.activationId === 'act-A' && String(r.kind).startsWith('CLASS_REMINDER'))).toHaveLength(0);
    expect(w.db.rows('mentoringReminder').filter((r) => r.activationId === 'act-B' && String(r.kind).startsWith('CLASS_REMINDER')).length).toBeGreaterThan(0);
    const broken = world({ enabled: true });
    jest.spyOn(broken.payments, 'sync').mockRejectedValue(new Error('down'));
    expect((await broken.jobs.run(at(MON, '10:00'))).prepared).toBeGreaterThan(0);
  });
});

describe('a student enrolled before any payment', () => {
  /** Basil has no payment at all and is marked; Asha has none either but was enrolled before this rule. The stop switch stays off. */
  const setup = (verified: number) => {
    const w = world({ paid: 0, verified });
    w.db.rows('invoice').splice(0);
    w.db.rows('mentoringActivation').forEach((a: any) => { a.createdAt = day('2026-11-01'); });
    w.db.seed('enrollmentHandover', { id: 'ho-B', studentId: 'stu-B', leadId: 'lead-B', enrolledUnpaidAt: day('2026-11-01') });
    w.db.rows('student').forEach((s: any) => { s.leadId = s.id.replace('stu', 'lead'); });
    w.db.seed('lead', { id: 'lead-B', assignedToUserId: 'sales-1' });
    w.verify('B', verified);
    return w;
  };

  it('pauses after 3 hours with the switch off, tells the Mentor and Sales, and leaves the older student alone', async () => {
    const w = setup(3);
    expect(await w.payments.sync(at(MON, '08:00'))).toMatchObject({ stopped: 1 });
    expect(w.stops().map((s: any) => s.activationId)).toEqual(['act-B']);
    expect(await w.upcoming('B', MON, '2026-12-11', at(MON, '08:05'))).toEqual([]);
    expect(await w.upcoming('A', MON, '2026-12-11', at(MON, '08:05'))).toHaveLength(5);
    const paused = w.notes().filter((n: any) => /paused: payment pending/.test(n.message));
    expect(paused.map((n: any) => n.recipientUserId).sort()).toEqual(['mentor-2', 'sales-1']);
    expect(await w.payments.sync(at(MON, '08:10'))).toEqual({ alerts: 0, stopped: 0, resumed: 0 });
  });

  it('counts a held class nobody has verified yet, and lets classes run under 3 hours', async () => {
    const w = setup(2);
    expect(await w.payments.sync(at(MON, '08:00'))).toMatchObject({ stopped: 0 });
    // The Monday class (15:00 to 16:00) is over and waits for the tutor: that is the third hour.
    expect((await w.payments.balanceFor('act-B', HEAD, at(MON, '17:00'))).unpaidStart).toEqual({ usedMinutes: 180, limitMinutes: 180 });
    expect(await w.payments.sync(at(MON, '17:00'))).toMatchObject({ stopped: 1 });
    // The pause itself never adds hours, however long it lasts.
    expect((await w.payments.balanceFor('act-B', HEAD, at('2027-02-20'))).unpaidStart?.usedMinutes).toBe(180);
  });

  it('starts again when any payment is verified, and pauses again when that payment is reversed', async () => {
    const w = setup(3);
    await w.payments.sync(at(MON, '08:00'));
    w.pay('B', 100);
    expect(await w.payments.sync(at(MON, '09:00'))).toEqual({ alerts: 0, stopped: 0, resumed: 1 });
    expect((await w.payments.balanceFor('act-B', HEAD, at(MON, '09:00'))).unpaidStart).toBeNull();
    w.db.rows('invoice')[0].payments[0].status = 'REVERSED';
    expect(await w.payments.sync(at(MON, '10:00'))).toMatchObject({ stopped: 1 });
  });

  it('gives Sales the hours used and since when classes are paused', async () => {
    const w = setup(3);
    const rows = [{ id: 'act-B', studentId: 'stu-B' }, { id: 'act-A', studentId: 'stu-A' }];
    await w.payments.sync(at(MON, '08:00'));
    const out = await w.payments.unpaidStarts(rows, at(MON, '09:00'));
    expect([...out]).toEqual([['act-B', { usedMinutes: 180, limitMinutes: 180, stoppedSince: at(MON, '08:00').toISOString() }]]);
  });
});
