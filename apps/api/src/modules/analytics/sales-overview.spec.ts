import { BadRequestException } from '@nestjs/common';

import { businessMonthRange, INDIA_TIMEZONE } from '../../common/time/business-time';

import { buildSalesOverview, LIST_LIMIT, OverviewFacts } from './sales-overview';
import { SalesOverviewService } from './sales-overview.service';

const at = (iso: string) => new Date(iso);
const NOV = { key: '2026-11', ...businessMonthRange(2026, 11, INDIA_TIMEZONE) };
const DEC = { key: '2026-12', ...businessMonthRange(2026, 12, INDIA_TIMEZONE) };
const waiting = (ownerId: string | null, leadId: string, since = '2026-12-05T00:00:00Z') => ({ ownerId, leadId, name: leadId, since: at(since) });

const facts = (over: Partial<OverviewFacts> = {}): OverviewFacts => ({
  months: [NOV, DEC],
  team: [{ id: 'a', name: 'Asha' }, { id: 'b', name: 'Bilal' }],
  leads: [], cohort: [], demos: [], quotations: [], enrolments: [], money: [], rupees: [], targets: [], teamTarget: null, teamTargetInr: null, open: [], lost: [],
  attention: { overdueFollowUps: [], notContacted: [], noFollowUp: [], demoNotQuoted: [], paymentReturned: [], noOwner: [] },
  ...over,
});

describe('Sales report figures', () => {
  it('puts each thing in the India month it happened in and compares with the month before', () => {
    const r = buildSalesOverview(facts({
      // 30 November 19:00 UTC is already 1 December in India.
      leads: [{ id: '1', ownerId: 'a', at: at('2026-11-30T19:00:00Z') }, { id: '2', ownerId: 'a', at: at('2026-11-30T18:00:00Z') }],
      money: [{ ownerId: 'a', amount: 1200.5, at: at('2026-12-10T00:00:00Z') }, { ownerId: 'a', amount: -200, at: at('2026-12-11T00:00:00Z') }, { ownerId: 'a', amount: 300, at: at('2026-11-10T00:00:00Z') }],
    }), null);
    expect(r.figures).toMatchObject({ leads: 1, collected: 1000.5 });
    expect(r.before).toMatchObject({ leads: 1, collected: 300 });
    expect(r.trend.map((t) => [t.month, t.collected])).toEqual([['2026-11', 300], ['2026-12', 1000.5]]);
  });

  it('counts a family once however many quotations or enrolments it has', () => {
    const twice = [{ ownerId: 'a', leadId: 'x', at: at('2026-12-02T00:00:00Z') }, { ownerId: 'a', leadId: 'x', at: at('2026-12-03T00:00:00Z') }];
    expect(buildSalesOverview(facts({ quotations: twice, enrolments: twice }), null).figures).toMatchObject({ quoted: 1, enrolled: 1 });
  });

  it('keeps done, missed and cancelled demos apart', () => {
    const demo = (status: 'COMPLETED' | 'NO_SHOW' | 'CANCELLED' | 'SCHEDULED') => ({ ownerId: 'a', status, at: at('2026-12-02T00:00:00Z') });
    const r = buildSalesOverview(facts({ demos: [demo('COMPLETED'), demo('COMPLETED'), demo('NO_SHOW'), demo('CANCELLED'), demo('SCHEDULED')] }), null);
    expect(r.figures).toMatchObject({ demosDone: 2, demosMissed: 1, demosCancelled: 1, demosWaiting: 1 });
  });

  it('never adds rupees to the AED figure', () => {
    const paid = { ownerId: 'a', at: at('2026-12-02T00:00:00Z') };
    const r = buildSalesOverview(facts({ money: [{ ...paid, amount: 100 }], rupees: [{ ...paid, amount: 5000 }] }), null);
    expect(r.figures).toMatchObject({ collected: 100, collectedInr: 5000 });
  });

  it('shows work of people outside the team, so the rows add up to the total', () => {
    const r = buildSalesOverview(facts({
      money: [{ ownerId: 'a', amount: 100, at: at('2026-12-02T00:00:00Z') }, { ownerId: 'left', amount: 50, at: at('2026-12-02T00:00:00Z') }],
      open: [{ ownerId: null, status: 'NEW', count: 4 }],
    }), null);
    expect(r.rows.map((x) => [x.name, x.collected, x.openLeads])).toEqual([['Asha', 100, 0], ['Bilal', 0, 0], ['Others or no owner', 50, 4]]);
    expect(r.rows.reduce((s, x) => s + x.collected, 0)).toBe(r.figures.collected);
    expect(buildSalesOverview(facts(), null).rows).toHaveLength(2);
  });

  it('limits the figures to one person but keeps the whole team in the table', () => {
    const data = facts({
      leads: [{ id: '1', ownerId: 'a', at: at('2026-12-02T00:00:00Z') }, { id: '2', ownerId: 'b', at: at('2026-12-02T00:00:00Z') }],
      targets: [{ ownerId: 'a', type: 'REVENUE_AED', value: 5000, valueInr: 90000, progress: 0.2 }],
      teamTarget: 9000,
      attention: { ...facts().attention, overdueFollowUps: [waiting('a', 'x'), waiting('b', 'y')], noOwner: [waiting(null, 'z')] },
    });
    const asha = buildSalesOverview(data, 'a');
    expect(asha).toMatchObject({ person: 'a', target: 5000, targetInr: 90000, figures: { leads: 1 }, attention: { overdueFollowUps: { count: 1 }, noOwner: { count: 0 } } });
    expect(asha.rows.map((x) => x.leads)).toEqual([1, 1]);
    // Someone who is not in Sales is not looked up: the whole team is shown.
    expect(buildSalesOverview(data, 'stranger')).toMatchObject({ person: null, target: 9000, figures: { leads: 2 } });
  });

  it('never shows a later step bigger than the one before it', () => {
    const r = buildSalesOverview(facts({ cohort: [
      { ownerId: 'a', source: 'REFERRAL', status: 'ENROLLED', demoDone: false, quoted: false },
      { ownerId: 'a', source: 'REFERRAL', status: 'NEW', demoDone: false, quoted: false },
      { ownerId: 'a', source: 'REFERRAL', status: 'NEW', demoDone: false, quoted: true },
      { ownerId: 'a', source: 'WEBSITE', status: 'DEMO_COMPLETED', demoDone: true, quoted: false },
    ] }), null);
    expect(r.funnel).toEqual({ leads: 4, contacted: 3, demoDone: 3, quoted: 2, enrolled: 1 });
    expect(r.sources).toEqual([{ source: 'REFERRAL', leads: 3, enrolled: 1 }, { source: 'WEBSITE', leads: 1, enrolled: 0 }]);
  });

  it('counts every waiting lead but names only the oldest ones', () => {
    const many = Array.from({ length: 14 }, (_, i) => waiting('a', `lead-${i}`, `2026-12-${String(20 - i).padStart(2, '0')}T00:00:00Z`));
    const { overdueFollowUps } = buildSalesOverview(facts({ attention: { ...facts().attention, overdueFollowUps: many } }), null).attention;
    expect(overdueFollowUps.count).toBe(14);
    expect(overdueFollowUps.leads).toHaveLength(LIST_LIMIT);
    expect(overdueFollowUps.leads[0]!.leadId).toBe('lead-13');
  });
});

describe('Sales report service', () => {
  const none = () => jest.fn().mockResolvedValue([]);
  const prisma = {
    user: { findMany: none() }, lead: { findMany: none(), groupBy: none() }, demoBooking: { findMany: none() }, quotation: { findMany: none() },
    leadStatusHistory: { findMany: none() }, targetCreditLedger: { findMany: none() }, salesTarget: { findMany: none() },
    teamSalesTarget: { findFirst: jest.fn().mockResolvedValue(null) }, followUp: { findMany: none() }, paymentSubmission: { findMany: none() },
  };
  const service = new SalesOverviewService(prisma as any, { getProgress: jest.fn() } as any);

  it('looks at six months ending with the one asked for, across a new year', async () => {
    const r = await service.getOverview({ month: '2027-02' });
    expect(r.trend.map((t) => t.month)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02']);
    expect(prisma.targetCreditLedger.findMany.mock.calls[0][0].where.timestamp).toEqual({ gte: businessMonthRange(2026, 9, INDIA_TIMEZONE).from, lt: businessMonthRange(2027, 2, INDIA_TIMEZONE).to });
  });

  it('lists No Response leads without a follow-up, and never enrolled or closed ones', async () => {
    prisma.lead.findMany.mockClear();
    await service.getOverview({ month: '2026-12' });
    const { status } = prisma.lead.findMany.mock.calls.map((c) => c[0].where).find((w) => w.followUps);
    expect(status.in).toEqual(expect.arrayContaining(['CONTACTED', 'NEGOTIATION', 'NO_RESPONSE']));
    for (const s of ['ENROLLED', 'PAID', 'NOT_INTERESTED', 'LOST', 'JUNK']) expect(status.in).not.toContain(s);
  });

  it('uses this month when none is given and refuses a wrong one', async () => {
    // 18:30 UTC is midnight in India.
    expect((await service.getOverview({}, at('2026-12-31T18:29:00Z'))).month).toBe('2026-12');
    expect((await service.getOverview({}, at('2026-12-31T18:30:00Z'))).month).toBe('2027-01');
    await expect(service.getOverview({ month: '2026-13' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('gives the dashboards the same figures as the report for the same month', async () => {
    const seller = { assignedToUserId: 'a' };
    prisma.user.findMany.mockResolvedValue([{ id: 'a', email: 'a@x.test', employee: null }]);
    prisma.lead.findMany.mockResolvedValue([{ id: '1', createdAt: at('2026-12-02T00:00:00Z'), updatedAt: at('2026-12-02T00:00:00Z'), assignedToUserId: 'a', source: 'DIRECT', status: 'ENROLLED', firstName: 'P', lastName: null, businessId: 'L', demoBookings: [], Quotation: [] }]);
    prisma.leadStatusHistory.findMany.mockResolvedValueOnce([{ leadId: '1', changedAt: at('2026-12-03T00:00:00Z'), lead: seller }]);
    const report = await service.getOverview({ month: '2026-12' });
    prisma.leadStatusHistory.findMany.mockResolvedValueOnce([{ leadId: '1', changedAt: at('2026-12-03T00:00:00Z'), lead: seller }]);
    const period = await service.getPeriod({ from: DEC.from.toISOString(), to: DEC.to.toISOString() });
    expect(period.figures).toEqual(report.figures);
    expect(period.funnel).toEqual(report.funnel);
    expect(period.figures).toMatchObject({ leads: 1, enrolled: 1 });
    expect(period.rows[0]).toMatchObject({ contacted: 1, leadsWon: 1 });

    // Someone outside Sales sees their own leads, never the whole team's.
    expect((await service.getPeriod({ from: DEC.from.toISOString(), to: DEC.to.toISOString() }, 'stranger')).figures).toMatchObject({ leads: 0, enrolled: 0 });
  });

  it('refuses a period that makes no sense', async () => {
    await expect(service.getPeriod({ from: 'x' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.getPeriod({ from: '2026-12-02', to: '2026-12-01' })).rejects.toBeInstanceOf(BadRequestException);
  });
});
