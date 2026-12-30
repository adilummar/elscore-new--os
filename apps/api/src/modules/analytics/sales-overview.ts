import { DemoBookingStatus, LeadStatus } from '@prisma/client';

/**
 * The Sales figures behind Reports, the Sales dashboard and the CEO dashboard. One set of rules, so the three always agree.
 * Pure, so every rule below can be tested without a database.
 */

export const CLOSED_STATUSES: LeadStatus[] = [LeadStatus.NOT_INTERESTED, LeadStatus.NO_RESPONSE, LeadStatus.LOST, LeadStatus.JUNK];
export const WON_STATUSES: LeadStatus[] = [LeadStatus.ENROLLED, LeadStatus.PAID];
export const OPEN_STATUSES: LeadStatus[] = [
  LeadStatus.NEW, LeadStatus.CONTACTED, LeadStatus.INTERESTED, LeadStatus.DEMO_BOOKED, LeadStatus.DEMO_COMPLETED, LeadStatus.NEGOTIATION, LeadStatus.NURTURE,
];
/** Contacted at least once and not won or closed. No Response counts as lost in the report, but Sales keeps trying (owner decision 2026-12-30). */
export const FOLLOW_UP_STATUSES: LeadStatus[] = [...OPEN_STATUSES.filter((s) => s !== LeadStatus.NEW), LeadStatus.NO_RESPONSE];
/** Booked, and not done, missed or cancelled yet. */
const WAITING_DEMOS: DemoBookingStatus[] = [DemoBookingStatus.SCHEDULED, DemoBookingStatus.ASSIGNED, DemoBookingStatus.IN_PROGRESS];
/** How many leads a "needs attention" list or the lost list names. The count is always complete. */
export const LIST_LIMIT = 10;

type Owned = { ownerId: string | null };
export interface AttentionLead extends Owned { leadId: string; name: string; since: Date }

export interface MonthWindow { key: string; from: Date; to: Date }

export interface OverviewFacts {
  /** Oldest first; the last one is the month being looked at. */
  months: MonthWindow[];
  team: Array<{ id: string; name: string }>;
  leads: Array<Owned & { id: string; at: Date }>;
  /** Leads that came in during the month being looked at, with how far each has got since. */
  cohort: Array<Owned & { source: string; status: LeadStatus; demoDone: boolean; quoted: boolean }>;
  demos: Array<Owned & { status: DemoBookingStatus; at: Date }>;
  quotations: Array<Owned & { leadId: string; at: Date }>;
  enrolments: Array<Owned & { leadId: string; at: Date }>;
  money: Array<Owned & { amount: number; at: Date }>;
  /** The same money paid in rupees. Never added to the AED figures. */
  rupees: Array<Owned & { amount: number; at: Date }>;
  targets: Array<{ ownerId: string; type: string; value: number; valueInr: number | null; progress: number | null }>;
  teamTarget: number | null;
  teamTargetInr: number | null;
  open: Array<Owned & { status: LeadStatus; count: number }>;
  lost: Array<AttentionLead & { status: LeadStatus; reason: string }>;
  attention: {
    overdueFollowUps: AttentionLead[];
    notContacted: AttentionLead[];
    noFollowUp: AttentionLead[];
    demoNotQuoted: AttentionLead[];
    paymentReturned: AttentionLead[];
    noOwner: AttentionLead[];
  };
}

const round = (n: number) => Math.round(n * 100) / 100;
const won = (r: { status: LeadStatus }) => WON_STATUSES.includes(r.status);
const contacted = (l: { status: LeadStatus; demoDone: boolean; quoted: boolean }) => l.status !== LeadStatus.NEW || l.demoDone || l.quoted;
const distinct = <T extends { leadId: string }>(rows: T[]) => new Set(rows.map((r) => r.leadId)).size;

/** What happened in one period, for the leads that `owns` accepts. The report and today's overview count the same way. */
export function periodFigures(facts: Pick<OverviewFacts, 'leads' | 'demos' | 'quotations' | 'enrolments' | 'money' | 'rupees'>, period: Pick<MonthWindow, 'from' | 'to'>, owns: (r: Owned) => boolean) {
  const pick = <T extends Owned & { at: Date }>(rows: T[]) => rows.filter((r) => owns(r) && r.at >= period.from && r.at < period.to);
  const demos = pick(facts.demos);
  return {
    leads: pick(facts.leads).length,
    demosWaiting: demos.filter((d) => WAITING_DEMOS.includes(d.status)).length,
    demosDone: demos.filter((d) => d.status === DemoBookingStatus.COMPLETED).length,
    demosMissed: demos.filter((d) => d.status === DemoBookingStatus.NO_SHOW).length,
    demosCancelled: demos.filter((d) => d.status === DemoBookingStatus.CANCELLED).length,
    quoted: distinct(pick(facts.quotations)),
    enrolled: distinct(pick(facts.enrolments)),
    collected: round(pick(facts.money).reduce((sum, r) => sum + r.amount, 0)),
    collectedInr: round(pick(facts.rupees).reduce((sum, r) => sum + r.amount, 0)),
  };
}

/** personId limits every figure except the team table, so a person can be read next to the others. */
export function buildSalesOverview(facts: OverviewFacts, personId: string | null) {
  const { months, team } = facts;
  const current = months[months.length - 1]!;
  const figures = (m: MonthWindow, owns: (r: Owned) => boolean) => periodFigures(facts, m, owns);

  const teamIds = new Set(team.map((t) => t.id));
  const row = (id: string | null, name: string, owns: (r: Owned) => boolean) => ({
    id,
    name,
    ...figures(current, owns),
    collectedBefore: figures(months[months.length - 2] ?? current, owns).collected,
    openLeads: facts.open.filter(owns).reduce((sum, r) => sum + r.count, 0),
    overdue: facts.attention.overdueFollowUps.filter(owns).length,
    // Of the leads that came in during the period: how many were contacted, and how many have enrolled since.
    contacted: facts.cohort.filter((l) => owns(l) && contacted(l)).length,
    leadsWon: facts.cohort.filter((l) => owns(l) && won(l)).length,
    target: facts.targets.find((t) => t.ownerId === id) ?? null,
  });
  const rows = team
    .map((t) => row(t.id, t.name, (r) => r.ownerId === t.id))
    .sort((a, b) => b.collected - a.collected || b.enrolled - a.enrolled || a.name.localeCompare(b.name));
  // Work owned by nobody, or by someone who left Sales, still counts in the totals, so the table shows it.
  const others = row(null, 'Others or no owner', (r) => !r.ownerId || !teamIds.has(r.ownerId));
  if (others.leads || others.demosDone || others.demosMissed || others.quoted || others.enrolled || others.collected || others.collectedInr || others.openLeads || others.overdue) rows.push(others);

  const person = personId && teamIds.has(personId) ? personId : null;
  const mine = (r: Owned) => !person || r.ownerId === person;
  const cohort = facts.cohort.filter(mine);

  const sources = [...new Set(cohort.map((l) => l.source))]
    .map((source) => {
      const from = cohort.filter((l) => l.source === source);
      return { source, leads: from.length, enrolled: from.filter(won).length };
    })
    .sort((a, b) => b.leads - a.leads);

  const list = (items: AttentionLead[]) => {
    const own = items.filter(mine).sort((a, b) => a.since.getTime() - b.since.getTime());
    return { count: own.length, leads: own.slice(0, LIST_LIMIT) };
  };
  const lost = facts.lost.filter(mine).sort((a, b) => b.since.getTime() - a.since.getTime());
  const personTarget = facts.targets.find((t) => t.ownerId === person);

  return {
    month: current.key,
    person,
    team,
    figures: figures(current, mine),
    before: figures(months[months.length - 2] ?? current, mine),
    target: person ? (personTarget?.type === 'REVENUE_AED' ? personTarget.value || null : null) : facts.teamTarget,
    targetInr: person ? personTarget?.valueInr ?? null : facts.teamTargetInr,
    rows,
    trend: months.map((m) => ({ month: m.key, ...figures(m, mine) })),
    // Each step counts the later ones too. A lead that enrolled went through the steps before it, even when one was skipped (second child, fee paid directly).
    funnel: {
      leads: cohort.length,
      contacted: cohort.filter(contacted).length,
      demoDone: cohort.filter((l) => l.demoDone || l.quoted || won(l)).length,
      quoted: cohort.filter((l) => l.quoted || won(l)).length,
      enrolled: cohort.filter(won).length,
    },
    sources,
    pipeline: OPEN_STATUSES.map((status) => ({ status, count: facts.open.filter((r) => mine(r) && r.status === status).reduce((s, r) => s + r.count, 0) })),
    lost: {
      count: lost.length,
      byStatus: CLOSED_STATUSES.map((status) => ({ status, count: lost.filter((l) => l.status === status).length })).filter((s) => s.count > 0),
      leads: lost.slice(0, LIST_LIMIT),
    },
    attention: {
      overdueFollowUps: list(facts.attention.overdueFollowUps),
      notContacted: list(facts.attention.notContacted),
      noFollowUp: list(facts.attention.noFollowUp),
      demoNotQuoted: list(facts.attention.demoNotQuoted),
      paymentReturned: list(facts.attention.paymentReturned),
      noOwner: list(facts.attention.noOwner),
    },
  };
}

export type SalesOverview = ReturnType<typeof buildSalesOverview>;
