import { DemoBookingStatus, DemoOperationalStage } from '@prisma/client';

import { DemoService } from './demo.service';

/**
 * The Demo Management cards and stage counts cover only the demos the person may see, like the list. They used to count every
 * booking in the company, so a Sales Counsellor saw the company's "Overdue 12" beside a list of their own few demos.
 */
describe('DemoService.getSummary counts only visible demos', () => {
  const past = new Date('2026-10-20T10:00:00Z');
  const build = (actor: Record<string, unknown>) => {
    const prisma: any = {
      demo: {
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([{ id: 'demo-mine' }]),
      },
      demoBooking: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'bk-mine', legacyDemoId: 'demo-mine', operationalStage: DemoOperationalStage.VALID_DEMO, status: DemoBookingStatus.SCHEDULED, coordinatorId: null, parentConfirmedAt: null, scheduledDate: past, bookedByUserId: 'sales-1', lead: { assignedToUserId: 'sales-1' } },
        ]),
      },
    };
    const service = new DemoService(prisma, {} as any, {} as any, {} as any, {} as any, {} as any);
    jest.spyOn(service, 'getDemoActorContext').mockResolvedValue({ isCompanyWide: false, isSalesHead: false, isCoordinator: false, isTutor: false, ...actor } as any);
    return { service, prisma };
  };

  it('limits a Sales Counsellor to the bookings of demos on their own leads', async () => {
    const { service, prisma } = build({});
    const summary: any = await service.getSummary({ id: 'sales-1' } as any);
    expect(prisma.demo.findMany).toHaveBeenCalledWith({ where: { student: { lead: { assignedToUserId: 'sales-1' } } }, select: { id: true } });
    expect(prisma.demoBooking.findMany.mock.calls[0][0].where).toEqual({ OR: [{ id: { in: ['demo-mine'] } }, { legacyDemoId: { in: ['demo-mine'] } }] });
    expect(summary).toMatchObject({ overdue: 1, unassigned: 1 });
  });

  it('keeps the company-wide count for the demo staff', async () => {
    const { service, prisma } = build({ isCompanyWide: true });
    await service.getSummary({ id: 'head-1' } as any);
    expect(prisma.demo.findMany).not.toHaveBeenCalled();
    expect(prisma.demoBooking.findMany.mock.calls[0][0].where).toEqual({});
  });
});
