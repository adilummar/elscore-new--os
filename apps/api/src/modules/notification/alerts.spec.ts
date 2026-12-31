import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

import { AttendanceAutoCheckoutProcessor } from '../attendance/attendance-auto-checkout.processor';
import { DeadlineWorker } from '../follow-up/deadline.worker';
import { FollowUpOverdueProcessor } from '../follow-up/processors/follow-up-overdue.processor';
import { FollowUpReminderProcessor } from '../follow-up/processors/follow-up-reminder.processor';
import { HousekeepingWorker } from '../../common/queue/housekeeping.worker';
import { JOBS } from '../../common/queue/queue.constants';

import { AlertsService, dateRange } from './alerts.service';
import { DemoAlertsService } from './demo-alerts.service';
import { LateWorkService } from './late-work.service';
import { MAX_ALERT_AGE_MS, NotificationsWorker } from './notifications.worker';

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? sources(p) : p.endsWith('.ts') && !p.endsWith('.spec.ts') ? [p] : [];
  });

function alertsWith(prisma: any) {
  prisma.notification = { createMany: jest.fn(async ({ data }: any) => ({ count: data.length })) };
  prisma.user = prisma.user ?? { findMany: jest.fn().mockResolvedValue([{ id: 'head' }]) };
  return new AlertsService(prisma);
}
const sent = (prisma: any) => prisma.notification.createMany.mock.calls.flatMap((c: any) => c[0].data);

describe('queues', () => {
  it('every queue has exactly one reader, so no job is lost to a worker that ignores it', () => {
    const readers = sources(join(__dirname, '../..')).flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/^@Processor\(QUEUES\.(\w+)\)/gm)].map((m) => m[1]));
    expect(readers.sort()).toEqual([...new Set(readers)].sort());
    expect(readers).toEqual(expect.arrayContaining(['NOTIFICATIONS', 'DEADLINE_MONITOR', 'HOUSEKEEPING']));
  });

  it('housekeeping sends each job to its own handler', async () => {
    const [tokens, rr, out] = [0, 0, 0].map(() => ({ process: jest.fn() }));
    const w = new HousekeepingWorker(tokens as any, rr as any, out as any);
    await w.process({ name: JOBS.ATTENDANCE_AUTO_CHECKOUT } as any);
    await w.process({ name: JOBS.ROUND_ROBIN_DAILY_RESET } as any);
    await w.process({ name: JOBS.TOKEN_CLEANUP } as any);
    expect([tokens, rr, out].map((h) => h.process.mock.calls.length)).toEqual([1, 1, 1]);
  });

  it('the deadline worker runs both follow-up jobs, and the scan catches lost ones', async () => {
    const prisma: any = { followUp: { findMany: jest.fn().mockResolvedValue([{ id: 'a' }, { id: 'b' }]) } };
    const reminder = { process: jest.fn() };
    const overdue = { process: jest.fn(), markOverdue: jest.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(undefined) };
    const late = { run: jest.fn(), salesHeadSummary: jest.fn() };
    const w = new DeadlineWorker(prisma, reminder as any, overdue as any, late as any);
    await w.process({ name: JOBS.FOLLOWUP_REMINDER } as any);
    await w.process({ name: JOBS.FOLLOWUP_OVERDUE } as any);
    await w.process({ name: JOBS.LATE_WORK_SCAN } as any);
    await w.process({ name: JOBS.SALES_DAILY_SUMMARY } as any);
    expect(reminder.process).toHaveBeenCalledTimes(1);
    expect(overdue.process).toHaveBeenCalledTimes(1);
    expect(overdue.markOverdue).toHaveBeenCalledTimes(2);
    expect(late.run).toHaveBeenCalledTimes(1);
    expect(late.salesHeadSummary).toHaveBeenCalledTimes(1);
  });
});

describe('NotificationsWorker', () => {
  const job = (o: any) => ({ id: '7', name: 'send', timestamp: Date.now(), data: { type: 'DEMO_BOOKED', entityId: 'd1' }, ...o }) as any;
  it('writes a fresh demo alert and drops one that waited too long', async () => {
    const demos = { send: jest.fn() };
    const w = new NotificationsWorker({} as any, {} as any, demos as any);
    await w.process(job({}));
    await w.process(job({ timestamp: Date.now() - MAX_ALERT_AGE_MS - 1000 }));
    expect(demos.send).toHaveBeenCalledTimes(1);
  });
  it('tells the Sales Head who checked out with follow-ups open', async () => {
    const prisma: any = { user: { findUnique: jest.fn().mockResolvedValue({ email: 'r@x', employee: { firstName: 'Rafsal', lastName: 'k' } }) } };
    const alerts = alertsWith(prisma);
    await new NotificationsWorker(prisma, alerts, {} as any).process(job({ name: JOBS.FOLLOWUP_CHECKOUT_NOTIFY, data: { idempotencyKey: 'k', employeeUserId: 'e', salesHeadUserId: 'head', incompleteFupCount: 2 } }));
    expect(sent(prisma)[0]).toMatchObject({ recipientUserId: 'head', action: '/follow-ups', message: 'Rafsal k checked out with 2 follow-ups still open today.' });
  });
});

describe('demo alerts', () => {
  const at = new Date('2026-12-30T06:30:00Z');
  function build(demo: any = {}, booking: any = { coordinatorId: 'coord' }) {
    const prisma: any = {
      demo: { findUnique: jest.fn().mockResolvedValue({
        id: 'd1', status: 'SCHEDULED', scheduledAt: at, tutorId: null, bookedByUserId: 'sales', studentId: 's1', subject: { name: 'Maths' }, ...demo,
        student: { firstName: 'Jini', lastName: null, lead: { id: 'l1', assignedToUserId: 'owner' }, enrollmentHandover: null, Quotation: [], ...demo.student },
      }) },
      demoBooking: { findFirst: jest.fn().mockResolvedValue(booking) },
    };
    return { prisma, svc: new DemoAlertsService(prisma, alertsWith(prisma)) };
  }
  it('a booked demo goes to its coordinator, or to the Demo Head when it has none', async () => {
    const a = build();
    await a.svc.send({ type: 'DEMO_BOOKED', entityId: 'd1' }, 'j');
    expect(sent(a.prisma)).toEqual([expect.objectContaining({ recipientUserId: 'coord', action: '/demos/d1', message: 'New demo: Jini, Maths, Wed, 30 Dec, 12:00 PM IST. Choose a tutor.' })]);
    const b = build({}, { coordinatorId: null });
    await b.svc.send({ type: 'DEMO_BOOKED', entityId: 'd1' }, 'j');
    expect(sent(b.prisma)[0].recipientUserId).toBe('head');
  });
  it('what the parent said, and a no-show marked by Sales, go to the Demo team', async () => {
    const a = build({}, { coordinatorId: 'coord', parentReply: 'NEW_TIME', parentReplyBy: 'sales' });
    await a.svc.send({ type: 'DEMO_PARENT_REPLY', entityId: 'd1' }, 'j');
    expect(sent(a.prisma)).toEqual([expect.objectContaining({ recipientUserId: 'coord', action: '/demos/d1', message: 'The parent wants another time: Jini, Maths, Wed, 30 Dec, 12:00 PM IST.' })]);
    const own = build({}, { coordinatorId: 'coord', parentReply: 'NOT_COMING', parentReplyBy: 'coord' });
    expect(await own.svc.send({ type: 'DEMO_PARENT_REPLY', entityId: 'd1' }, 'j')).toBe(0);
    const confirmedSince = build({}, { coordinatorId: 'coord', parentReply: null });
    expect(await confirmedSince.svc.send({ type: 'DEMO_PARENT_REPLY', entityId: 'd1' }, 'j')).toBe(0);
    const missed = build({ status: 'NO_SHOW' });
    await missed.svc.send({ type: 'DEMO_NO_SHOW_BY_SALES', entityId: 'd1' }, 'j');
    expect(sent(missed.prisma)[0]).toMatchObject({ recipientUserId: 'coord', message: expect.stringContaining('Sales marked the demo missed: Jini') });
  });
  it('a completed demo tells the lead owner, not the person who booked it, once', async () => {
    const { prisma, svc } = build({ status: 'COMPLETED' });
    await svc.send({ type: 'DEMO_COMPLETED', entityId: 'd1', recipientUserId: 'sales' }, 'j');
    expect(sent(prisma)).toEqual([expect.objectContaining({ recipientUserId: 'owner', type: 'DEMO_COMPLETED', action: '/leads/l1', dedupeKey: 'demo-completed:d1:owner', message: 'Demo complete: Jini, Maths. Send the quotation.' })]);
  });
  it('does not ask for a quotation the family already has', async () => {
    const { prisma, svc } = build({ status: 'COMPLETED', student: { Quotation: [{ id: 'q' }] } });
    await svc.send({ type: 'DEMO_COMPLETED', entityId: 'd1' }, 'j');
    expect(sent(prisma)[0]).toMatchObject({ type: 'DEMO_DONE', message: 'Demo complete: Jini, Maths.' });
  });
  it('sends nothing for a change that did not stay', async () => {
    const { prisma, svc } = build({ tutorId: 'other' });
    await svc.send({ type: 'DEMO_COMPLETED', entityId: 'd1' }, 'j');
    await svc.send({ type: 'DEMO_CANCELLED', entityId: 'd1', recipientUserId: 't' }, 'j');
    await svc.send({ type: 'DEMO_ASSIGNED', entityId: 'd1', recipientUserId: 't' }, 'j');
    expect(sent(prisma)).toEqual([]);
  });
  it('is tried again when the demo is not saved yet', async () => {
    const { prisma, svc } = build();
    prisma.demo.findUnique.mockResolvedValue(null);
    await expect(svc.send({ type: 'DEMO_BOOKED', entityId: 'd1' }, 'j')).rejects.toThrow('not found');
  });
});

describe('lead and leave alerts', () => {
  const lead = (o: any) => ({ lead: { findUnique: jest.fn().mockResolvedValue({ firstName: 'Silsiya', lastName: '', businessId: 'LED-1', status: 'NEW', assignedToUserId: 'c1', ...o }) } }) as any;
  it('tells the new owner, never about their own action', async () => {
    const p = lead({});
    await alertsWith(p).leadOwned('l1', 'head');
    expect(sent(p)).toEqual([expect.objectContaining({ type: 'LEAD_NEW', recipientUserId: 'c1', action: '/leads/l1', message: 'New lead: Silsiya. Contact the family.' })]);
    const own = lead({});
    await alertsWith(own).leadOwned('l1', 'c1');
    expect(sent(own)).toEqual([]);
  });
  it('a lead with no owner goes to the Sales Head; a moved older lead is an update', async () => {
    const p = lead({ assignedToUserId: null });
    await alertsWith(p).leadOwned('l1', 'SYSTEM');
    expect(sent(p)[0]).toMatchObject({ type: 'LEAD_NO_OWNER', recipientUserId: 'head' });
    const q = lead({ status: 'NEGOTIATION' });
    await alertsWith(q).leadOwned('l1', 'head');
    expect(sent(q)[0].type).toBe('LEAD_ASSIGNED');
  });
  it('tells the counsellor when the family enquires again', async () => {
    const p = lead({ status: 'NEGOTIATION' });
    await alertsWith(p).leadEnquiredAgain('l1');
    expect(sent(p)).toEqual([expect.objectContaining({ type: 'LEAD_ENQUIRED_AGAIN', recipientUserId: 'c1', message: 'Silsiya enquired again. Contact the family.' })]);
  });
  it('a failed alert never fails the work', async () => {
    const p = lead({});
    const a = alertsWith(p);
    p.notification.createMany.mockRejectedValue(new Error('down'));
    await expect(a.leadOwned('l1', 'x')).resolves.toBeUndefined();
  });
  it('leave goes to HR, to the CEO only when nobody else can approve, and never shows the reason', async () => {
    const roles = (code: string) => [{ role: { code } }];
    const p: any = {
      employeeLeaveRequest: { findUnique: jest.fn().mockResolvedValue({ startDate: '2027-01-02', endDate: '2027-01-04', employee: { firstName: 'Rafsal', lastName: 'k' } }) },
      user: { findMany: jest.fn().mockResolvedValue([{ id: 'ceo', userRoles: roles('CEO') }, { id: 'hr', userRoles: roles('HR_MANAGER') }]) },
    };
    const a = alertsWith(p);
    await a.leaveRequested('r1', 'u1');
    expect(sent(p)).toEqual([expect.objectContaining({ recipientUserId: 'hr', message: 'Rafsal k asked for leave: 2 Jan 2027 to 4 Jan 2027.' })]);
    p.user.findMany.mockResolvedValue([{ id: 'ceo', userRoles: roles('CEO') }]);
    await a.leaveRequested('r1', 'u1');
    expect(sent(p)[1].recipientUserId).toBe('ceo');
    expect(dateRange('2027-01-02', '2027-01-02')).toBe('2 Jan 2027');
  });
  it('the employee hears the decision', async () => {
    const p: any = { employeeLeaveRequest: { findUnique: jest.fn().mockResolvedValue({ startDate: '2027-01-02', endDate: '2027-01-02', status: 'REJECTED', employee: { userId: 'u1' } }) } };
    await alertsWith(p).leaveDecided('r1', 'hr');
    expect(sent(p)[0]).toMatchObject({ recipientUserId: 'u1', message: 'Your leave for 2 Jan 2027 was rejected.' });
  });
});

describe('many leads at once', () => {
  it('sends each person one alert with the number of leads, not one per lead', async () => {
    const createMany = jest.fn().mockResolvedValue({ count: 1 });
    const a = new AlertsService({ notification: { createMany } } as any);
    await a.leadsOwned([{ leadId: '1', userId: 'asha' }, { leadId: '2', userId: 'asha' }, { leadId: '3', userId: 'head' }, { leadId: '4', userId: 'head' }], 'head');
    expect(createMany).toHaveBeenCalledTimes(1);
    expect(createMany.mock.calls[0][0].data).toEqual([expect.objectContaining({ recipientUserId: 'asha', message: '2 leads are now yours.', action: '/leads' })]);
  });
});

describe('follow-up alerts', () => {
  const now = new Date('2026-12-29T08:00:00Z');
  function build(minutes: number, o: any = {}) {
    const prisma: any = {
      followUp: { findUnique: jest.fn().mockResolvedValue({ id: 'f1', businessId: 'FUP-1', status: 'SCHEDULED', leadId: 'l1', scheduledAt: new Date(now.getTime() + minutes * 60_000), lead: { firstName: 'Silsiya', businessId: 'LED-1', assignedToUserId: 'c1' }, ...o }), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      $transaction: jest.fn((cb: any) => cb(prisma)),
    };
    const alerts = alertsWith(prisma);
    return { prisma, reminder: new FollowUpReminderProcessor(prisma, alerts), overdue: new FollowUpOverdueProcessor(prisma, { recordInTx: jest.fn() } as any, alerts) };
  }
  it('reminds before the time, and not for one that was moved later', async () => {
    const a = build(10);
    await a.reminder.remind('f1', now);
    expect(sent(a.prisma)[0]).toMatchObject({ recipientUserId: 'c1', action: '/leads/l1', message: 'Follow-up soon: Silsiya, 1:40 PM IST.' });
    const b = build(300);
    await b.reminder.remind('f1', now);
    expect(sent(b.prisma)).toEqual([]);
  });
  it('marks overdue and alerts; an old lost one is marked without an alert', async () => {
    const a = build(-5);
    await a.overdue.markOverdue('f1', now);
    expect(sent(a.prisma)[0]).toMatchObject({ type: 'FOLLOWUP_OVERDUE', recipientUserId: 'c1' });
    const old = build(-3 * 24 * 60);
    await old.overdue.markOverdue('f1', now);
    expect(old.prisma.followUp.updateMany).toHaveBeenCalled();
    expect(sent(old.prisma)).toEqual([]);
  });
  it('says nothing about an archived lead', async () => {
    const lead = { firstName: 'Silsiya', businessId: 'LED-1', assignedToUserId: 'c1', isArchived: true };
    const a = build(-5, { lead });
    await a.overdue.markOverdue('f1', now);
    const b = build(10, { lead });
    await b.reminder.remind('f1', now);
    expect([...sent(a.prisma), ...sent(b.prisma)]).toEqual([]);
  });
  it('says nothing when it was completed at the same moment', async () => {
    const a = build(-5);
    a.prisma.followUp.updateMany.mockResolvedValue({ count: 0 });
    await a.overdue.markOverdue('f1', now);
    expect(sent(a.prisma)).toEqual([]);
  });
});

describe('late work', () => {
  const now = new Date('2026-12-29T08:00:00Z');
  function build(o: any = {}) {
    const prisma: any = {
      lead: { findMany: jest.fn().mockResolvedValue(o.leads ?? []), count: jest.fn().mockResolvedValue(0) },
      quotation: { count: jest.fn().mockResolvedValue(o.toVerify ?? 0) },
      leadStatusHistory: { findMany: jest.fn().mockResolvedValue(o.moves ?? []) },
      demoBooking: { findMany: jest.fn().mockResolvedValue(o.bookings ?? []) },
      demo: { findMany: jest.fn().mockResolvedValue(o.demos ?? []) },
      mentoringActivation: { findMany: jest.fn().mockResolvedValue(o.activations ?? []) },
    };
    return { prisma, svc: new LateWorkService(prisma, alertsWith(prisma)) };
  }
  it('reminds each person about the work that stopped with them', async () => {
    const { prisma, svc } = build({
      leads: [{ id: 'l1', firstName: 'Numan', assignedToUserId: 'c1' }],
      moves: [{ lead: { id: 'l2', assignedToUserId: 'c2', students: [{ firstName: 'Jini', demos: [{ id: 'd9' }] }, { firstName: 'NoDemo', demos: [] }] } }],
      bookings: [
        { id: 'b1', legacyDemoId: 'b1', scheduledDate: new Date('2026-12-29T09:00:00Z'), coordinatorId: 'coord', linkSharedAt: null, student: { firstName: 'Noor' } },
        { id: 'b2', legacyDemoId: 'b2', scheduledDate: new Date('2026-12-29T09:00:00Z'), coordinatorId: 'coord', linkSharedAt: now, student: { firstName: 'Ready' } },
      ],
      demos: [{ id: 'b1', tutorId: 't', status: 'ASSIGNED' }, { id: 'b2', tutorId: 't', status: 'ASSIGNED' }],
      activations: [{ id: 'a1', currentMentorUserId: 'm1', student: { firstName: 'Omar' } }],
    });
    await svc.run(now);
    expect(sent(prisma).map((n: any) => [n.type, n.recipientUserId])).toEqual([
      ['LEAD_NOT_CONTACTED', 'c1'], ['QUOTATION_LATE', 'c2'], ['DEMO_NOT_READY', 'coord'], ['DEMO_NOT_READY', 'head'], ['MENTOR_NOT_STARTED', 'm1'], ['MENTOR_NOT_STARTED', 'head'],
    ]);
    expect(sent(prisma)[2].message).toBe('The demo of Noor at Tue, 29 Dec, 2:30 PM IST has no meeting link sent.');
  });
  it('one failing check does not stop the others', async () => {
    const { prisma, svc } = build({ activations: [{ id: 'a1', currentMentorUserId: 'm1', student: { firstName: 'Omar' } }] });
    prisma.lead.findMany.mockRejectedValue(new Error('x'));
    await svc.run(now);
    expect(sent(prisma)).toHaveLength(2);
  });
  it('gives the Sales Head one summary, and none when nothing is late', async () => {
    const { prisma, svc } = build();
    await svc.salesHeadSummary(now);
    expect(sent(prisma)).toEqual([]);
    prisma.lead.count.mockResolvedValueOnce(22).mockResolvedValueOnce(1).mockResolvedValueOnce(0).mockResolvedValueOnce(5);
    await svc.salesHeadSummary(now);
    const waiting = build({ toVerify: 3 });
    await waiting.svc.salesHeadSummary(now);
    expect(sent(waiting.prisma)[0].message).toBe('Late in Sales today: 3 quotations to verify.');
    expect(sent(prisma)).toEqual([expect.objectContaining({ recipientUserId: 'head', action: '/reports', dedupeKey: 'sales-summary:2026-12-29:head', message: 'Late in Sales today: 22 overdue follow-ups, 1 new lead not contacted for a day, 5 leads with no owner.' })]);
  });
});

describe('automatic check-out', () => {
  it('ends a session on its own day, also when earlier runs were missed', async () => {
    const update = jest.fn();
    const prisma: any = {
      employeeAttendanceSession: { findMany: jest.fn().mockResolvedValue([{ id: 's', calendarDate: '2026-12-14', status: 'ACTIVE', breakDurationMinutes: 0, events: [{ eventType: 'CHECK_IN', timestamp: new Date('2026-12-14T06:00:00Z') }] }]), update },
      $executeRaw: jest.fn(),
      $transaction: jest.fn((cb: any) => cb(prisma)),
    };
    await new AttendanceAutoCheckoutProcessor(prisma).process({ name: JOBS.ATTENDANCE_AUTO_CHECKOUT } as any);
    expect(update.mock.calls[0][0].data.netDurationMinutes).toBe(839);
  });
});
