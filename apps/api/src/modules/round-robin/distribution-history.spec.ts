import { ForbiddenException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { LeadDistributionHistoryQueryDto } from './dto/lead-distribution-history-query.dto';
import { RoundRobinController } from './round-robin.controller';
import { RoundRobinService } from './round-robin.service';

const person = (firstName: string) => ({ id: firstName, email: `${firstName}@x.test`, employee: { firstName, lastName: 'T' } });
const row = (id: string, over: object = {}) => ({
  id, assignedAt: new Date('2026-12-29T10:00:00Z'), assignmentType: 'AUTOMATIC_ROUND_ROBIN', reason: 'Auto-assigned on creation',
  lead: { id: `l-${id}`, businessId: `LED-${id}`, firstName: 'Noor', lastName: null }, oldOwner: null, newOwner: person('Asha'), assignedByUser: person('Head'), ...over,
});

function setup(rows: object[] = []) {
  const prisma = { leadAssignmentHistory: { findMany: jest.fn().mockResolvedValue(rows), count: jest.fn().mockResolvedValue(45) }, employee: { findFirst: jest.fn().mockResolvedValue({ departmentId: 'sales' }) } };
  return { prisma, service: new RoundRobinService(prisma as any, {} as any) };
}

describe('distribution history', () => {
  it('reads the assignments that were really made, newest first, with no day filter by default', async () => {
    const { prisma, service } = setup([row('1'), row('2', { oldOwner: person('Binu'), newOwner: null })]);
    const res = await service.getDistributionHistory({}, 'head', true);
    expect(res.data[0]).toMatchObject({ method: 'AUTOMATIC_ROUND_ROBIN', lead: { name: 'Noor', businessId: 'LED-1' }, from: null, to: 'Asha T', by: 'Head T' });
    expect(res.data[1]).toMatchObject({ from: 'Binu T', to: null });
    expect(prisma.leadAssignmentHistory.findMany.mock.calls[0][0]).toMatchObject({ where: { AND: [] }, orderBy: [{ assignedAt: 'desc' }, { id: 'desc' }] });
  });

  it('filters by the India day', async () => {
    const { prisma, service } = setup();
    await service.getDistributionHistory({ date: '2026-12-30' }, 'head', true);
    expect(prisma.leadAssignmentHistory.findMany.mock.calls[0][0].where.AND).toEqual([
      { assignedAt: { gte: new Date('2026-12-29T18:30:00Z'), lt: new Date('2026-12-30T18:30:00Z') } },
    ]);
  });

  it('gives a cursor only when there is another page', async () => {
    const { service } = setup([row('1'), row('2')]);
    const res = await service.getDistributionHistory({ limit: 1 }, 'head', true);
    expect(res.data).toHaveLength(1);
    expect(res.pagination).toMatchObject({ hasNextPage: true, nextCursor: Buffer.from('1').toString('base64') });
  });

  it('opens a numbered page and gives the total', async () => {
    const { prisma, service } = setup();
    const res = await service.getDistributionHistory({ page: 3, limit: 20 }, 'head', true);
    expect(prisma.leadAssignmentHistory.findMany.mock.calls[0][0].skip).toBe(40);
    expect(res.pagination.total).toBe(45);
  });

  it('keeps a team viewer to their own department', async () => {
    const { prisma, service } = setup();
    await service.getDistributionHistory({ counsellorId: 'someone' }, 'lead', false);
    expect(prisma.leadAssignmentHistory.findMany.mock.calls[0][0].where.AND).toEqual([
      { newOwnerUserId: 'someone' }, { newOwner: { employee: { departmentId: 'sales' } } },
    ]);
  });

  it.each([[[], false], [['roundrobin.history.read.own'], false], [['roundrobin.history.read.team'], true], [['roundrobin.history.read.all'], true]])(
    'with %j, access is %s',
    async (perms, allowed) => {
      const service = { getDistributionHistory: jest.fn().mockResolvedValue('ok') };
      const controller = new RoundRobinController(service as any, { getPermissionsForUser: () => Promise.resolve(new Set(perms)) } as any);
      const call = controller.getHistory({}, { id: 'u' } as any);
      if (allowed) await expect(call).resolves.toBe('ok');
      else await expect(call).rejects.toBeInstanceOf(ForbiddenException);
    },
  );

  it('refuses a wrong date or method', () => {
    const errors = (q: object) => validateSync(plainToInstance(LeadDistributionHistoryQueryDto, q)).map((e) => e.property);
    expect(errors({ date: '30-12-2026' })).toEqual(['date']);
    expect(errors({ method: 'ROUND_ROBIN' })).toEqual(['method']);
    expect(errors({ date: '2026-12-30', method: 'REOPENED', limit: '20' })).toEqual([]);
  });
});
