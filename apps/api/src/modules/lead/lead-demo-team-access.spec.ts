import { ForbiddenException } from '@nestjs/common';

import { LeadService } from './lead.service';

/** Sales and the Demo team both keep a family's details up to date until handover (owner decision 2026-12-10). */
describe('LeadService: Demo team access to the families it works on', () => {
  const build = (permissions: string[], worksOnLead: boolean, family = { students: 2, handedOver: 0 }) => {
    const prisma: any = {
      $transaction: jest.fn((cb: (tx: any) => unknown) => cb(prisma)),
      $executeRaw: jest.fn(),
      student: { count: jest.fn().mockResolvedValue(family.students) },
      enrollmentHandover: { count: jest.fn().mockResolvedValue(family.handedOver) },
      lead: {
        findUnique: jest.fn().mockResolvedValue({ id: 'lead-1', assignedToUserId: 'sales-1', firstName: 'Old' }),
        count: jest.fn().mockResolvedValue(worksOnLead ? 1 : 0),
        update: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'lead-1', ...data })),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const audit = { recordInTx: jest.fn() };
    const rbac = { getPermissionsForUser: jest.fn().mockResolvedValue(new Set(permissions)) };
    const service = new LeadService(prisma, audit as any, {} as any, {} as any, {} as any, rbac as any);
    return { service, prisma, audit };
  };

  it('lets the coordinator of the family update the parent details, and records who did it', async () => {
    const { service, prisma, audit } = build(['lead.work.demo', 'lead.update'], true);

    await service.update('lead-1', { firstName: 'New', whatsappNumber: '+971500000000' }, 'coord-1', false);

    expect(prisma.lead.update).toHaveBeenCalledWith({ where: { id: 'lead-1' }, data: { firstName: 'New', whatsappNumber: '+971500000000' } });
    expect(audit.recordInTx).toHaveBeenCalledWith(prisma, expect.objectContaining({ action: 'UPDATE', actorUserId: 'coord-1' }));
  });

  it('keeps the lead source with Sales', async () => {
    const { service, prisma } = build(['lead.work.demo', 'lead.update'], true);

    await expect(service.update('lead-1', { source: 'GOOGLE' as any }, 'coord-1', false)).rejects.toThrow('Only Sales can change where a lead came from');
    expect(prisma.lead.update).not.toHaveBeenCalled();
  });

  it('refuses a family the coordinator does not handle', async () => {
    const { service } = build(['lead.work.demo', 'lead.update'], false);

    await expect(service.update('lead-1', { firstName: 'New' }, 'coord-1', false)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('still lets the lead owner change the source', async () => {
    const { service, prisma } = build(['lead.update'], false);

    await service.update('lead-1', { source: 'GOOGLE' as any }, 'sales-1', false);
    expect(prisma.lead.update).toHaveBeenCalled();
  });

  it('keeps the family details editable while a sibling is not yet handed over', async () => {
    const { service, prisma } = build(['lead.update'], false, { students: 2, handedOver: 1 });

    await service.update('lead-1', { primaryPhone: '+971500000001' }, 'sales-1', false);
    expect(prisma.lead.update).toHaveBeenCalled();
  });

  it('locks the family details once every child is handed over to Mentoring', async () => {
    const { service, prisma } = build(['lead.update'], false, { students: 2, handedOver: 2 });

    await expect(service.update('lead-1', { primaryPhone: '+971500000001' }, 'sales-1', false)).rejects.toThrow(/handed over to Mentoring/);
    expect(prisma.lead.update).not.toHaveBeenCalled();
  });

  it('shows the Demo team the family and its demos, without invoices, sales notes, follow-ups or marketing', async () => {
    const { service, prisma } = build(['lead.work.demo', 'lead.read'], true);
    prisma.lead.findUnique
      .mockResolvedValueOnce({ assignedToUserId: 'sales-1' })
      .mockResolvedValueOnce({ id: 'lead-1', students: [{ id: 's1' }], invoices: [{ id: 'inv' }], salesNotes: [{ id: 'n' }], followUps: [{ id: 'f' }], marketingAttribution: { id: 'm' }, marketingInteractions: [{ id: 'mi' }] });

    const lead: any = await service.findOne('lead-1', 'coord-1', false);

    expect(lead.students).toEqual([{ id: 's1' }]);
    expect(lead).toMatchObject({ invoices: [], salesNotes: [], followUps: [], marketingAttribution: null, marketingInteractions: [] });
  });

  it('still shows Sales everything on their own lead', async () => {
    const { service, prisma } = build(['lead.read'], false);
    prisma.lead.findUnique
      .mockResolvedValueOnce({ assignedToUserId: 'sales-1' })
      .mockResolvedValueOnce({ id: 'lead-1', invoices: [{ id: 'inv' }], salesNotes: [{ id: 'n' }] });

    const lead: any = await service.findOne('lead-1', 'sales-1', false);

    expect(lead.invoices).toEqual([{ id: 'inv' }]);
    expect(lead.salesNotes).toEqual([{ id: 'n' }]);
  });

  it('lists the families the Demo team works on next to their own leads', async () => {
    const { service, prisma } = build(['lead.work.demo', 'lead.read'], true);

    await service.findAll({} as any, 'coord-1', false);

    const where = prisma.lead.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([{ assignedToUserId: 'coord-1' }, { demoBookings: { some: { coordinatorId: 'coord-1' } } }]);
    expect(where.assignedToUserId).toBeUndefined();
  });

  it('filters by the India day, so the 1st starts at India midnight', async () => {
    const { service, prisma } = build(['lead.read'], false);

    await service.findAll({ dateFrom: '2026-12-01', dateTo: '2026-12-05' } as any, 'sales-1', false);

    const { gte, lte } = prisma.lead.findMany.mock.calls[0][0].where.createdAt;
    expect(gte.toISOString()).toBe('2026-11-30T18:30:00.000Z');
    expect(lte.toISOString()).toBe('2026-12-05T18:29:59.999Z');
  });

  it('lists only their own leads for Sales counsellors', async () => {
    const { service, prisma } = build(['lead.read'], false);

    await service.findAll({} as any, 'sales-1', false);

    const where = prisma.lead.findMany.mock.calls[0][0].where;
    expect(where.assignedToUserId).toBe('sales-1');
    expect(where.OR).toBeUndefined();
  });
});
