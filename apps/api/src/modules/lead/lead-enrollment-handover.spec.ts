import { ConflictException } from '@nestjs/common';

import { LeadService } from './lead.service';

function setup(oldStatus: string, completedDemos = 1) {
  const tx = {
    demo: { count: jest.fn().mockResolvedValue(completedDemos) },
    lead: {
      findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'lead-1', status: oldStatus, assignedToUserId: 'u-1' }),
      update: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'lead-1', ...data })),
    },
    leadStatusHistory: { create: jest.fn().mockResolvedValue({}) },
    leadAssignmentHistory: { create: jest.fn() },
  };
  const prisma = {
    lead: { findUnique: jest.fn().mockResolvedValue({ assignedToUserId: 'u-1' }) },
    $transaction: jest.fn().mockImplementation((fn: (t: unknown) => unknown) => Promise.resolve(fn(tx))),
  };
  const audit = { recordInTx: jest.fn().mockResolvedValue(undefined) };
  const handover = {
    assertCanLeaveEnrolled: jest.fn().mockResolvedValue(undefined),
    ensureHandoverInTx: jest.fn().mockResolvedValue({ created: [] }),
  };
  const demos = { cancelOpenDemosForLead: jest.fn().mockResolvedValue(1) };
  const service = new LeadService(prisma as any, audit as any, {} as any, {} as any, handover as any, undefined, demos as any);
  return { service, tx, handover, demos };
}

const dto = (status: string) => ({ status, reason: 'test' }) as any;

describe('LeadService.updateStatus Mentoring handover', () => {
  it('hands over inside the transaction when the lead becomes ENROLLED', async () => {
    const { service, tx, handover } = setup('NEGOTIATION');

    await service.updateStatus('lead-1', dto('ENROLLED'), 'u-1', false);

    expect(handover.ensureHandoverInTx).toHaveBeenCalledWith(tx, 'lead-1', 'u-1', { allowUnpaid: true });
    expect(handover.assertCanLeaveEnrolled).not.toHaveBeenCalled();
  });

  it('does NOT hand over when a lead reaches PAID, even without a prior ENROLLED', async () => {
    const { service, handover } = setup('NEGOTIATION');

    await service.updateStatus('lead-1', dto('PAID'), 'u-1', false);

    expect(handover.ensureHandoverInTx).not.toHaveBeenCalled();
  });

  it('moving ENROLLED to PAID creates no further handover and is not blocked', async () => {
    const { service, handover } = setup('ENROLLED');

    await service.updateStatus('lead-1', dto('PAID'), 'u-1', false);

    expect(handover.assertCanLeaveEnrolled).toHaveBeenCalledWith(expect.anything(), 'lead-1', 'PAID');
    expect(handover.ensureHandoverInTx).not.toHaveBeenCalled();
  });

  it('repeating ENROLLED calls the idempotent handover again, not a second creation path', async () => {
    const { service, handover } = setup('ENROLLED');

    await service.updateStatus('lead-1', dto('ENROLLED'), 'u-1', false);

    expect(handover.assertCanLeaveEnrolled).toHaveBeenCalledWith(expect.anything(), 'lead-1', 'ENROLLED');
    expect(handover.ensureHandoverInTx).toHaveBeenCalledTimes(1);
  });

  it('does not hand over for other statuses', async () => {
    const { service, handover } = setup('NEW');

    await service.updateStatus('lead-1', dto('CONTACTED'), 'u-1', false);

    expect(handover.ensureHandoverInTx).not.toHaveBeenCalled();
  });

  it('rejects leaving ENROLLED while an activation is open and writes no status history', async () => {
    const { service, tx, handover } = setup('ENROLLED');
    handover.assertCanLeaveEnrolled.mockRejectedValue(new ConflictException('open activation'));

    await expect(service.updateStatus('lead-1', dto('LOST'), 'u-1', false)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(tx.lead.update).not.toHaveBeenCalled();
    expect(tx.leadStatusHistory.create).not.toHaveBeenCalled();
  });

  it('propagates a handover failure so the status change rolls back', async () => {
    const { service, handover } = setup('NEGOTIATION');
    handover.ensureHandoverInTx.mockRejectedValue(new Error('transfer failed'));

    await expect(service.updateStatus('lead-1', dto('ENROLLED'), 'u-1', false)).rejects.toThrow('transfer failed');
  });
});

describe('LeadService.updateStatus owner rules (staging walk-through 2026-12-12)', () => {
  it('refuses Enrolled until one of the family demos is completed, and hands nothing over', async () => {
    const { service, tx, handover } = setup('NEW', 0);

    await expect(service.updateStatus('lead-1', dto('ENROLLED'), 'u-1', false)).rejects.toThrow(/at least one of its demos is completed/);
    expect(tx.demo.count).toHaveBeenCalledWith({ where: { student: { leadId: 'lead-1' }, status: 'COMPLETED' } });
    expect(tx.lead.update).not.toHaveBeenCalled();
    expect(handover.ensureHandoverInTx).not.toHaveBeenCalled();
  });

  it('allows Enrolled once a demo is completed', async () => {
    const { service, handover } = setup('DEMO_COMPLETED', 1);

    await service.updateStatus('lead-1', dto('ENROLLED'), 'u-1', false);
    expect(handover.ensureHandoverInTx).toHaveBeenCalled();
  });

  it.each(['DEMO_BOOKED', 'DEMO_COMPLETED'])('refuses %s picked by hand', async (status) => {
    const { service, tx } = setup('NEW');

    await expect(service.updateStatus('lead-1', dto(status), 'u-1', false)).rejects.toThrow(/set automatically/);
    expect(tx.lead.update).not.toHaveBeenCalled();
  });
});

describe('LeadService.updateStatus closing a lead with open demos (owner decision 2026-12-28)', () => {
  it.each(['LOST', 'NOT_INTERESTED', 'JUNK'])('cancels the open demos in the same transaction when asked (%s)', async (status) => {
    const { service, tx, demos } = setup('DEMO_BOOKED');

    await service.updateStatus('lead-1', { ...dto(status), cancelOpenDemos: true }, 'u-1', false);
    expect(demos.cancelOpenDemosForLead).toHaveBeenCalledWith(tx, 'lead-1', 'u-1', 'Lead closed: test');
  });

  it('leaves the demos alone when not asked', async () => {
    const { service, demos } = setup('DEMO_BOOKED');

    await service.updateStatus('lead-1', dto('LOST'), 'u-1', false);
    expect(demos.cancelOpenDemosForLead).not.toHaveBeenCalled();
  });

  it('refuses to cancel demos with a status that keeps the lead open', async () => {
    const { service, tx, demos } = setup('DEMO_BOOKED');

    await expect(service.updateStatus('lead-1', { ...dto('NEGOTIATION'), cancelOpenDemos: true }, 'u-1', false)).rejects.toThrow(/only when it is closed/);
    expect(demos.cancelOpenDemosForLead).not.toHaveBeenCalled();
    expect(tx.lead.update).not.toHaveBeenCalled();
  });
});
