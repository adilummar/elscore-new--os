import { businessMonthRange, INDIA_TIMEZONE } from '../../common/time/business-time';

import { AnalyticsService, paymentDays } from './analytics.service';

const zero = { leads: 57, demosWaiting: 19, demosDone: 25, demosMissed: 0, demosCancelled: 12, enrolled: 15, collected: 5221, collectedInr: 50 };
const overview = {
  figures: zero, funnel: { leads: 57, enrolled: 13 }, pipeline: [{ status: 'NEW', count: 23 }, { status: 'NEGOTIATION', count: 6 }],
  team: [{ id: 'a', name: 'Asha' }], rows: [{ id: 'a', name: 'Asha', openLeads: 9, leads: 4, contacted: 3, leadsWon: 1, enrolled: 2, overdue: 5 }],
  attention: { overdueFollowUps: { count: 25, leads: [{ leadId: 'l', name: 'P', ownerId: null, since: new Date(0) }] } },
};

describe('CEO figures', () => {
  const prisma = {
    collection: { groupBy: jest.fn().mockResolvedValue([{ currency: 'AED', _sum: { amount: 5688 } }, { currency: 'INR', _sum: { amount: 50 } }]) },
    employee: { count: jest.fn().mockResolvedValue(64) }, installment: { count: jest.fn().mockResolvedValue(0) },
  };
  const sales = { getPeriod: jest.fn().mockResolvedValue(overview) };
  const service = new AnalyticsService(prisma as any, sales as any);

  it('takes the Sales figures from the Sales report, and shows fees and rupees apart', async () => {
    expect(await service.getOverview({})).toEqual({
      openLeads: 29, newLeads: 57, enrolled: 15, collected: 5221, collectedWithFees: 5688, collectedInr: 50, conversionRate: '22.8%', activeEmployees: 64,
    });
  });

  it('counts demos that have a tutor but are not done yet', async () => {
    expect(await service.getDemos({})).toMatchObject({ scheduled: 19, completed: 25, cancelled: 12, noShow: 0, total: 56 });
  });

  it('takes the team table and the overdue follow-ups from the same place', async () => {
    const r = await service.getSales({});
    expect(r.performance[0]).toMatchObject({ openLeads: 9, newLeads: 4, contacted: 3, enrolled: 2, overdueFollowups: 5, conversionRate: '25.0%' });
    expect(r.overdue[0]).toMatchObject({ ownerName: 'No owner' });
    expect(await service.getAttention()).toMatchObject({ overdueFollowUps: 25 });
  });

  it('reads payment dates as days on the India calendar', () => {
    // India December starts at 18:30 UTC on 30 November.
    const { from, to } = businessMonthRange(2026, 12, INDIA_TIMEZONE);
    expect(paymentDays({ from: from.toISOString(), to: to.toISOString() })).toEqual({ gte: new Date('2026-12-01'), lte: new Date('2026-12-31') });
  });
});
