import { FollowUpService } from '../../modules/follow-up/follow-up.service';
import { LeadService } from '../../modules/lead/lead.service';
import { RoundRobinService } from '../../modules/round-robin/round-robin.service';
import { PrismaService } from '../prisma/prisma.service';

import { pageStart } from './paginate.util';

describe('where a list query starts', () => {
  it('skips whole pages for a page number, else follows the cursor', () => {
    expect(pageStart({ page: 1 }, 20)).toEqual({ skip: 0 });
    expect(pageStart({ page: 3 }, 20)).toEqual({ skip: 40 });
    expect(pageStart({ cursor: Buffer.from('x1').toString('base64') }, 20)).toEqual({ cursor: { id: 'x1' }, skip: 1 });
    expect(pageStart({}, 20)).toEqual({});
  });
});

// Runs against a real Postgres when FINANCE_IT_DATABASE_URL is set.
const url = process.env.FINANCE_IT_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb('Numbered pages of the Sales lists (real database)', () => {
  let prisma: PrismaService;
  let owner: string;
  const run = `${Date.now().toString(36)}p`;
  const service = <T>(cls: { prototype: T }): T => Object.assign(Object.create(cls.prototype as object), { prisma, config: { get: () => undefined } });
  const readAll = async (load: (page: number) => Promise<{ data: Array<{ id: string }>; pagination: { total?: number } }>) => {
    const pages = [];
    for (let page = 1; page <= 4; page++) pages.push(await load(page));
    expect(pages.map((p) => p.data.length)).toEqual([10, 10, 5, 0]);
    expect(pages.map((p) => p.pagination.total)).toEqual([25, 25, 25, 25]);
    expect(new Set(pages.flatMap((p) => p.data.map((r) => r.id))).size).toBe(25);
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    owner = (await prisma.user.create({ data: { email: `pages-${run}@it.test`, passwordHash: 'x', status: 'ACTIVE' } })).id;
    const at = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    // All 25 share one time, the case where an unstable order repeats some rows and loses others.
    await prisma.lead.createMany({
      data: Array.from({ length: 25 }, (_, i) => ({ businessId: `LED-${run}-${i}`, firstName: `Parent ${i}`, primaryPhone: `+97150${Date.now()}${i}`, source: 'GOOGLE' as const, creationChannel: 'SALES_HEAD' as const, createdByUserId: owner, assignedToUserId: owner, createdAt: at })),
    });
    const leads = await prisma.lead.findMany({ where: { assignedToUserId: owner }, select: { id: true } });
    await prisma.followUp.createMany({ data: leads.map((l, i) => ({ businessId: `FUP-${run}-${i}`, leadId: l.id, scheduledAt: at, createdByUserId: owner })) });
    await prisma.leadDistributionEvent.createMany({
      data: leads.map((l, i) => ({ leadId: l.id, newOwnerUserId: owner, assignmentMethod: 'ROUND_ROBIN' as const, source: 'GOOGLE', eventDate: at, assignedAt: at, dailyDistributionOrder: i + 1 })),
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('leads: every lead once, with the total on each page', () => readAll((page) => service(LeadService).findAll({ page, limit: 10 }, owner, false)));
  it('leads: the total follows the filters', async () => {
    const res = await service(LeadService).findAll({ page: 1, limit: 10, search: 'Parent 2' }, owner, false);
    expect(res.pagination.total).toBe(await prisma.lead.count({ where: { assignedToUserId: owner, OR: [{ firstName: { contains: 'Parent 2' } }, { AND: [{ firstName: { contains: 'Parent' } }, { OR: [{ firstName: { contains: '2' } }, { primaryPhone: { contains: '2' } }] }] }] } }));
  });
  it('follow-ups: every follow-up once', () => readAll((page) => service(FollowUpService).findAll(owner, false, { view: 'upcoming', page, limit: 10 })));
  it('distribution history: every event once, also with the page sent as text', () =>
    readAll((page) => service(RoundRobinService).getDistributionHistory({ page: String(page), limit: '10' }, owner, false, false)));
});
