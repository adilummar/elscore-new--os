import { DemoService } from './demo.service';

/** What the parent said about a demo, saved by the lead's counsellor (owner request 2026-12-29). */
function setup(opts: { role?: string; owner?: string | null; booking?: object } = {}) {
  const demo = { id: 'd-1', status: 'ASSIGNED', tutorId: 'tutor-1', studentId: 's-1', bookedByUserId: 'x', scheduledAt: new Date(Date.now() - 3_600_000) };
  const owner = opts.owner === undefined ? 'sales-1' : opts.owner;
  const booking = { id: 'b-1', legacyDemoId: 'd-1', status: 'ASSIGNED', operationalStage: 'PARENT_CONFIRMATION', parentConfirmedAt: new Date(), parentReply: null, coordinatorId: 'coord-1', bookedByUserId: 'x', lead: { assignedToUserId: owner }, ...opts.booking };
  const many = { updateMany: jest.fn(), findMany: jest.fn().mockResolvedValue([]) };
  const tx: any = {
    demo: { findUnique: jest.fn().mockResolvedValue(demo), update: jest.fn().mockResolvedValue(demo), count: jest.fn().mockResolvedValue(0) },
    demoBooking: { ...many, findFirst: jest.fn().mockResolvedValue(booking), update: jest.fn().mockResolvedValue(booking) },
    demoSession: many,
    student: { findUnique: jest.fn().mockResolvedValue({ leadId: 'l-1', lead: { assignedToUserId: owner } }) },
    lead: { findUnique: jest.fn().mockResolvedValue({ status: 'DEMO_BOOKED' }), update: jest.fn() },
    leadStatusHistory: { create: jest.fn() },
  };
  const queue = { add: jest.fn() };
  const audit = { recordInTx: jest.fn() };
  const prisma: any = { $transaction: (fn: any) => fn(tx), userRole: { findMany: jest.fn().mockResolvedValue([{ role: { code: opts.role ?? 'SALES_COUNSELLOR' } }]) } };
  const rbac = { getPermissionsForUser: jest.fn().mockResolvedValue(new Set(['demo.read_own'])) };
  return { service: new DemoService(prisma, audit as any, {} as any, rbac as any, queue as any), tx, queue, audit };
}
const sales = { id: 'sales-1' } as any;
const jobs = (queue: any) => queue.add.mock.calls.map((c: any) => c[1].type);

describe('parent reply', () => {
  it('another time: saves it, removes the confirmation and tells the Demo team', async () => {
    const { service, tx, queue, audit } = setup();
    await service.recordParentReply('d-1', { reply: 'NEW_TIME', note: ' Friday 6 PM ' }, sales);
    expect(tx.demoBooking.update.mock.calls[0][0].data).toMatchObject({ parentReply: 'NEW_TIME', parentReplyNote: 'Friday 6 PM', parentReplyBy: 'sales-1', parentConfirmedAt: null, operationalStage: 'LINK_SHARED' });
    expect(audit.recordInTx.mock.calls[0][1]).toMatchObject({ entityId: 'd-1', action: 'DEMO_PARENT_NEW_TIME', reason: 'Friday 6 PM' });
    expect(jobs(queue)).toEqual(['DEMO_PARENT_REPLY']);
  });

  it('no answer: saved quietly, before any step, and never over a confirmation', async () => {
    const early = setup({ booking: { operationalStage: 'VALID_DEMO', parentConfirmedAt: null } });
    await early.service.recordParentReply('d-1', { reply: 'NO_ANSWER' }, sales);
    expect(early.tx.demoBooking.update.mock.calls[0][0].data).not.toHaveProperty('operationalStage');
    expect(jobs(early.queue)).toEqual([]);
    await expect(setup().service.recordParentReply('d-1', { reply: 'NO_ANSWER' }, sales)).rejects.toThrow('already confirmed');
  });

  it.each(['COMPLETED', 'CANCELLED', 'NO_SHOW'])('is refused on a demo that is %s', async (status) => {
    await expect(setup({ booking: { status } }).service.recordParentReply('d-1', { reply: 'NOT_COMING' }, sales)).rejects.toThrow('already completed, missed or cancelled');
  });

  it('is refused to another counsellor , to the Sales Head and to the Demo team, and allowed to the CEO', async () => {
    await expect(setup({ owner: 'other' }).service.recordParentReply('d-1', { reply: 'NOT_COMING' }, sales)).rejects.toThrow("Only the lead's Sales Counsellor");
    await expect(setup({ role: 'SALES_HEAD' }).service.recordParentReply('d-1', { reply: 'NOT_COMING' }, sales)).rejects.toThrow('Sales Head can view');
    for (const role of ['DEMO_COORDINATOR', 'DEMO_ADMIN', 'DEMO_HEAD']) {
      const team = setup({ role });
      await expect(team.service.recordParentReply('d-1', { reply: 'NOT_COMING' }, { id: 'coord-1' } as any)).rejects.toThrow("Only the lead's Sales Counsellor");
      await expect(team.service.confirmParentMeeting('d-1', { confirmationChannel: 'PHONE_CALL' } as any, { id: 'coord-1' } as any)).rejects.toThrow("Only the lead's Sales Counsellor");
      expect(team.tx.demoBooking.update).not.toHaveBeenCalled();
    }
    await setup({ role: 'CEO' }).service.recordParentReply('d-1', { reply: 'NOT_COMING' }, { id: 'ceo-1' } as any);
  });
});

describe('no-show by Sales', () => {
  it('the lead owner marks it and the Demo team is told', async () => {
    const { service, tx, queue } = setup();
    await service.markNoShow('d-1', { reason: 'Student did not join' }, sales);
    expect(tx.demo.update).toHaveBeenCalledWith({ where: { id: 'd-1' }, data: { status: 'NO_SHOW' } });
    expect(tx.lead.update.mock.calls[0][0].data.status).toBe('INTERESTED');
    expect(jobs(queue)).toEqual(['DEMO_NO_SHOW', 'DEMO_NO_SHOW_BY_SALES']);
  });

  it('the coordinator still marks it', async () => {
    const { service, tx } = setup({ role: 'DEMO_COORDINATOR' });
    await service.markNoShow('d-1', { reason: 'Student did not join' }, { id: 'coord-1' } as any);
    expect(tx.demo.update).toHaveBeenCalledWith({ where: { id: 'd-1' }, data: { status: 'NO_SHOW' } });
  });

  it('another counsellor cannot', async () => {
    await expect(setup({ owner: 'other' }).service.markNoShow('d-1', { reason: 'r' }, sales)).rejects.toThrow('permission to mark demos');
  });
});
