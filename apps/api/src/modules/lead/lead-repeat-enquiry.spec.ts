import { LeadService } from './lead.service';

function setup(o: { previous?: string | null; owner?: { status: string; role: string } | null; turn?: string | null } = {}) {
  const prisma: any = {
    $transaction: jest.fn((cb) => cb(prisma)),
    $queryRaw: jest.fn().mockResolvedValue([{ id: 'old' }]),
    lead: {
      findMany: jest.fn().mockResolvedValue([{ id: 'old', businessId: 'LED-OLD', assignedToUserId: 'caro' }]),
      findFirst: jest.fn().mockResolvedValue(o.previous ? { businessId: 'LED-OLD', assignedToUserId: o.previous, assignedToUser: { email: 'c@x', employee: { firstName: 'Caro', lastName: 'M' } } } : null),
      findUniqueOrThrow: jest.fn().mockResolvedValue({
        id: 'l1', primaryPhone: '+971500000001', assignedToUserId: o.owner ? 'own' : null,
        assignedToUser: o.owner ? { status: o.owner.status, userRoles: [{ role: { code: o.owner.role } }] } : null,
      }),
      create: jest.fn(({ data }) => Promise.resolve({ id: 'new', ...data })),
      update: jest.fn(),
    },
    leadStatusHistory: { create: jest.fn() },
    leadAssignmentHistory: { create: jest.fn() },
  };
  const roundRobin = { getNextAssignee: jest.fn().mockResolvedValue({ userId: o.turn === undefined ? 'asha' : o.turn }) };
  const service = new LeadService(prisma, { recordInTx: jest.fn() } as any, { nextIdInTx: jest.fn().mockResolvedValue('LED-2') } as any, roundRobin as any, {} as any);
  const given = () => prisma.leadAssignmentHistory.create.mock.calls.map((c: any) => [c[0].data.newOwnerUserId, c[0].data.assignmentType]);
  return { prisma, roundRobin, service, given };
}
const dto = { firstName: 'Noor', primaryPhone: '+971 50 000 0001', source: 'WEBSITE', continueAnyway: true } as any;

describe('a family that enquires again', () => {
  it('says first who the new lead will go to', async () => {
    const { service, prisma } = setup({ previous: 'caro' });
    const r = await service.create({ ...dto, continueAnyway: false }, 'head', true);
    expect(r).toMatchObject({ duplicateFound: true, warnings: [{ goesTo: 'Caro M' }] });
    expect(prisma.lead.create).not.toHaveBeenCalled();
  });

  it('goes back to the previous counsellor and uses no round robin turn', async () => {
    const { service, roundRobin, given, prisma } = setup({ previous: 'caro' });
    await service.create(dto, 'head', true);
    expect(given()).toEqual([['caro', 'REASSIGNMENT']]);
    expect(roundRobin.getNextAssignee).not.toHaveBeenCalled();
    expect(prisma.lead.findFirst.mock.calls[0][0].where.assignedToUser).toMatchObject({ status: 'ACTIVE' });
  });

  it('takes the next turn when the previous counsellor has left', async () => {
    const { service, given } = setup({ previous: null });
    await service.create(dto, 'head', true);
    expect(given()).toEqual([['asha', 'AUTOMATIC_ROUND_ROBIN']]);
  });

  it('does not treat old leads without a real number as one family', async () => {
    const { service, prisma } = setup({ previous: 'caro' });
    await expect(service.previousCounsellor(prisma, 'hjkl')).resolves.toBeNull();
  });

  it('leaves a lead a counsellor adds, and a referral, as they were', async () => {
    const own = setup({ previous: 'caro' });
    await own.service.create(dto, 'binu', false);
    expect(own.given()).toEqual([['binu', 'COUNSELLOR_SELF_CREATED']]);
    const referral = setup({ previous: 'caro' });
    await referral.service.create({ ...dto, source: 'REFERRAL' }, 'head', true);
    expect(referral.given()).toEqual([]);
  });
});

describe('an advert or website enquiry for a lead we have', () => {
  it('stays with its counsellor', async () => {
    const { service, prisma, given } = setup({ owner: { status: 'ACTIVE', role: 'SALES_COUNSELLOR' }, previous: 'caro' });
    await service.keepOwnerOnRepeat(prisma, 'l1', 'SYSTEM');
    expect(given()).toEqual([]);
    expect(prisma.lead.update).not.toHaveBeenCalled();
  });

  it('gets a counsellor when it has none, or theirs has left', async () => {
    const none = setup({ previous: 'caro' });
    none.prisma.$queryRaw.mockResolvedValue([{ id: 'l1' }, { id: 'old' }]);
    await none.service.keepOwnerOnRepeat(none.prisma, 'l1', 'SYSTEM');
    expect(none.given()).toEqual([['caro', 'REASSIGNMENT']]);
    const left = setup({ owner: { status: 'INACTIVE', role: 'SALES_COUNSELLOR' } });
    await left.service.keepOwnerOnRepeat(left.prisma, 'l1', 'SYSTEM');
    expect(left.given()).toEqual([['asha', 'AUTOMATIC_ROUND_ROBIN']]);
  });
});
