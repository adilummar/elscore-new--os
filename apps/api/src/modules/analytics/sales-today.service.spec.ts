import { SalesTodayService } from './sales-today.service';

const at = (iso: string) => new Date(iso);
const NOW = at('2026-12-29T10:00:00Z');
const lead = (ownerId: string | null) => ({ assignedToUserId: ownerId });

function setup(over: Record<string, unknown[]> = {}) {
  const many = (key: string) => ({ findMany: jest.fn().mockResolvedValue(over[key] ?? []) });
  const followUp = { findMany: jest.fn(({ where }: any) => Promise.resolve((where.completedAt ? over.done : over.left) ?? [])), count: jest.fn().mockResolvedValue(3) };
  const prisma = {
    user: { findMany: jest.fn().mockResolvedValue([{ id: 'a', email: 'a@x', employee: { firstName: 'Asha', lastName: 'M' } }]) },
    lead: many('leads'), demoBooking: many('demos'), quotation: { ...many('quotations'), count: jest.fn().mockResolvedValue(2) }, leadStatusHistory: many('enrolments'), targetCreditLedger: many('money'), followUp,
  };
  return { prisma, service: new SalesTodayService(prisma as any) };
}

describe('Sales today', () => {
  it('follows the day in India, from midnight to midnight', async () => {
    const { service, prisma } = setup({ leads: [
      { id: '1', createdAt: at('2026-12-28T18:30:00Z'), assignedToUserId: 'a' }, // 12:00 AM on the 29th in India
      { id: '2', createdAt: at('2026-12-28T18:29:00Z'), assignedToUserId: 'a' }, // 11:59 PM on the 28th
    ] });
    const r = await service.getToday(NOW);
    expect(r.date).toBe('2026-12-29');
    expect(r.quotationsToVerify).toBe(2);
    expect([r.figures.leads, r.yesterday.leads]).toEqual([1, 1]);
    expect(prisma.lead.findMany.mock.calls[0][0].where.createdAt).toEqual({ gte: at('2026-12-27T18:30:00Z'), lt: at('2026-12-29T18:30:00Z') });
    expect((await service.getToday(at('2026-12-29T19:00:00Z'))).date).toBe('2026-12-30');
  });

  it('lists the demos and the follow-ups still to do today', async () => {
    const demo = (id: string, status: string, scheduledDate: string) => ({ id, legacyDemoId: `d-${id}`, status, scheduledDate: at(scheduledDate), lead: lead('a'), student: { firstName: 'Jini', lastName: '' }, sessions: [{ subject: { name: 'Maths' } }] });
    const { service } = setup({
      demos: [demo('0', 'COMPLETED', '2026-12-28T08:00:00Z'), demo('1', 'COMPLETED', '2026-12-29T08:00:00Z'), demo('2', 'CANCELLED', '2026-12-29T09:00:00Z'), demo('3', 'ASSIGNED', '2026-12-29T12:00:00Z')],
      left: [{ id: 'f1', scheduledAt: at('2026-12-29T11:00:00Z'), lead: { ...lead(null), id: 'l1', businessId: 'LEAD-1', firstName: 'Omar', lastName: null } }],
      done: [{ completedAt: at('2026-12-29T07:00:00Z'), lead: lead('a') }, { completedAt: at('2026-12-28T07:00:00Z'), lead: lead('a') }],
    });
    const r = await service.getToday(NOW);
    expect(r.demos.list.map((d) => [d.id, d.subject, d.owner])).toEqual([['d-1', 'Maths', 'Asha M'], ['d-2', 'Maths', 'Asha M'], ['d-3', 'Maths', 'Asha M']]);
    expect(r.followUps).toMatchObject({ count: 1, list: [{ leadId: 'l1', name: 'Omar', owner: 'No owner' }] });
    expect(r.figures).toMatchObject({ demosDone: 1, demosCancelled: 1, followUpsDone: 1 });
    expect(r.overdueBefore).toBe(3);
    expect(r.rows.map((x) => [x.name, x.demosToday, x.followUpsDone, x.followUpsLeft])).toEqual([['Asha M', 2, 1, 0], ['Others or no owner', 0, 0, 1]]);
  });

  it('shows money of the day, and leaves out an empty others row', async () => {
    const { service } = setup({ money: [{ salesOwnerId: 'a', amount: '500.50', currency: 'AED', timestamp: at('2026-12-29T06:00:00Z') }, { salesOwnerId: 'a', amount: '-100', currency: 'AED', timestamp: at('2026-12-29T07:00:00Z') }] });
    const r = await service.getToday(NOW);
    expect(r.figures.collected).toBe(400.5);
    expect(r.rows).toHaveLength(1);
  });
});
