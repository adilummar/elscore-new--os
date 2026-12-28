import { DemoStatus, LeadStatus } from '@prisma/client';

import { DemoService } from './demo.service';

/** Owner decision 2026-12-28: what a cancelled, missed or completed demo does to the lead's status. */
function setup(leadStatus: LeadStatus, counts: { open: number; completed: number }, demoStatus: DemoStatus = DemoStatus.ASSIGNED) {
  const demo = {
    id: 'd-1', businessId: 'DMO-1', status: demoStatus, tutorId: 'tutor-1', studentId: 's-1', bookedByUserId: 'x', scheduledAt: new Date(Date.now() - 3600_000),
    student: { leadId: 'lead-1', lead: { assignedToUserId: 'sales-1' } },
  };
  const many = { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findMany: jest.fn().mockResolvedValue([]) };
  const tx: any = {
    demo: {
      findUnique: jest.fn().mockResolvedValue(demo),
      findMany: jest.fn().mockResolvedValue([demo]),
      update: jest.fn().mockResolvedValue(demo),
      count: jest.fn(({ where }: any) => Promise.resolve(where.status === DemoStatus.COMPLETED ? counts.completed : counts.open)),
    },
    demoBooking: { ...many, findFirst: jest.fn().mockResolvedValue({ id: 'b-1', coordinatorId: 'coord-1', operationalStage: 'VALID_DEMO' }) },
    demoSession: many,
    demoRescheduleHistory: { create: jest.fn() },
    student: { findUnique: jest.fn().mockResolvedValue({ leadId: 'lead-1' }) },
    lead: { findUnique: jest.fn().mockResolvedValue({ status: leadStatus }), update: jest.fn() },
    leadStatusHistory: { create: jest.fn() },
  };
  const queue = { add: jest.fn() };
  const audit = { recordInTx: jest.fn(), record: jest.fn() };
  const rbac = { getPermissionsForUser: jest.fn().mockResolvedValue(new Set(['demo.manage_all'])) };
  const prisma: any = { $transaction: (fn: any) => fn(tx), user: { findUnique: jest.fn().mockResolvedValue({ roles: [{ role: { code: 'DEMO_HEAD' } }] }) }, userRole: { findMany: jest.fn().mockResolvedValue([{ role: { code: 'DEMO_HEAD' } }]) } };
  const service = new DemoService(prisma, audit as any, {} as any, rbac as any, queue as any);
  jest.spyOn(service as any, 'checkOverlap').mockResolvedValue(undefined);
  return { service, tx, queue, audit };
}
const user = { id: 'head-1' } as any;
const movedTo = (tx: any) => tx.lead.update.mock.calls.map((c: any) => c[0].data.status);

describe('the lead after its last open demo ends', () => {
  const end = {
    cancelled: (s: DemoService) => s.cancelDemo('d-1', { reason: 'r' }, user),
    missed: (s: DemoService) => s.markNoShow('d-1', { reason: 'r' }, user),
  };

  it.each(Object.entries(end))('goes from Demo booked back to Interested when the only demo was %s', async (_name, act) => {
    const { service, tx } = setup(LeadStatus.DEMO_BOOKED, { open: 0, completed: 0 });
    await act(service);
    expect(movedTo(tx)).toEqual([LeadStatus.INTERESTED]);
    expect(tx.leadStatusHistory.create).toHaveBeenCalledTimes(1);
  });

  it('stays Demo booked while another demo is open, and is Demo completed when an earlier one was completed', async () => {
    const other = setup(LeadStatus.DEMO_BOOKED, { open: 1, completed: 0 });
    await end.cancelled(other.service);
    expect(movedTo(other.tx)).toEqual([]);

    const done = setup(LeadStatus.DEMO_BOOKED, { open: 0, completed: 1 });
    await end.cancelled(done.service);
    expect(movedTo(done.tx)).toEqual([LeadStatus.DEMO_COMPLETED]);
  });

  it.each([LeadStatus.NEGOTIATION, LeadStatus.NURTURE, LeadStatus.LOST])('does not move a lead in %s', async (status) => {
    const { service, tx } = setup(status, { open: 0, completed: 0 });
    await end.cancelled(service);
    expect(movedTo(tx)).toEqual([]);
  });
});

it('a missed demo with a new time makes the lead Demo booked again', async () => {
  const { service, tx } = setup(LeadStatus.INTERESTED, { open: 1, completed: 0 }, DemoStatus.NO_SHOW);
  await service.rescheduleDemo('d-1', { scheduledAt: new Date(Date.now() + 86400_000).toISOString(), durationMinutes: 40, reason: 'r' }, user);
  expect(movedTo(tx)).toEqual([LeadStatus.DEMO_BOOKED]);
});

it.each([LeadStatus.LOST, LeadStatus.NOT_INTERESTED, LeadStatus.JUNK, LeadStatus.NEGOTIATION])('a completed demo never moves a lead in %s', async (status) => {
  const { service, tx } = setup(status, { open: 0, completed: 1 });
  await (service as any).syncLeadDemoStatus(tx, 'lead-1', 'u', 'Demo completed', { currentStatus: status });
  expect(movedTo(tx)).toEqual([]);
});

it('closing a lead cancels its open demos, records why, and tells the tutor and the coordinator', async () => {
  const { service, tx, queue, audit } = setup(LeadStatus.LOST, { open: 1, completed: 0 });
  await expect(service.cancelOpenDemosForLead(tx, 'lead-1', 'sales-1', 'Lead closed: moved away')).resolves.toBe(1);

  expect(tx.demo.findMany.mock.calls[0][0].where).toEqual({ student: { leadId: 'lead-1' }, status: { in: ['SCHEDULED', 'ASSIGNED'] } });
  expect(tx.demo.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'CANCELLED', cancelReason: 'Lead closed: moved away' }) }));
  expect(tx.demoBooking.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'b-1' }, data: expect.objectContaining({ status: 'CANCELLED' }) }));
  expect(audit.recordInTx).toHaveBeenCalledWith(tx, expect.objectContaining({ action: 'DEMO_CANCELLED', actorUserId: 'sales-1' }));
  expect(queue.add.mock.calls.map((c: any) => c[1].recipientUserId)).toEqual(['tutor-1', 'coord-1']);
  expect(movedTo(tx)).toEqual([]);
});
