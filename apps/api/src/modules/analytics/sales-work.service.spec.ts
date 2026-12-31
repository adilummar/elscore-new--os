import { SalesWorkService } from './sales-work.service';

const at = (iso: string) => new Date(iso);
const NOW = at('2026-12-29T10:00:00Z'); // 3:30 PM in India
const lead = (id: string, ownerId: string | null = 'a') => ({ id, businessId: `LED-${id}`, firstName: id, lastName: null, assignedToUserId: ownerId });
const child = { firstName: 'Jini', lastName: '' };
const maths = [{ subject: { name: 'Maths' } }];

function work(over: Record<string, unknown[]> = {}) {
  const pick = (key: string) => Promise.resolve(over[key] ?? []);
  const prisma = {
    user: { findMany: jest.fn().mockResolvedValue([{ id: 'a', email: 'a@x', employee: { firstName: 'Asha', lastName: 'M' } }]) },
    followUp: { findMany: jest.fn(({ where }: any) => pick(where.completedAt ? 'followUpsDone' : 'followUps')) },
    demoBooking: { findMany: jest.fn(({ where }: any) => pick(where.status === 'NO_SHOW' ? 'missed' : 'demos')) },
    lead: { findMany: jest.fn(({ where }: any) => pick(where.OR ? 'leads' : 'toQuote')) },
    quotation: { findMany: jest.fn(({ where }: any) => pick(where.headCheck === 'PENDING' ? 'toVerify' : where.headCheck === 'REJECTED' ? 'rejected' : 'quoted')) },
    paymentSubmission: { findMany: jest.fn(() => pick('returned')) },
    leadStatusHistory: { findMany: jest.fn(() => pick('moves')) },
    invoice: { findMany: jest.fn((_: any) => pick('rest')) },
    collectionFollowUp: { findMany: jest.fn((_: any) => pick('contacted')) },
  };
  return { prisma, run: (ownerId?: string) => new SalesWorkService(prisma as any).getWork(ownerId, NOW) };
}
const brief = (items: Array<{ task: string; name: string; state: string }>) => items.map((i) => [i.task, i.name, i.state]);

describe('Sales work of the day', () => {
  it('uses the day in India, and puts times first and the longest wait first', async () => {
    const { run, prisma } = work({
      followUps: [{ id: '1', scheduledAt: at('2026-12-29T12:00:00Z'), lead: lead('Later') }, { id: '2', scheduledAt: at('2026-12-29T09:00:00Z'), lead: lead('Passed') }, { id: '3', scheduledAt: at('2026-12-20T09:00:00Z'), lead: lead('Old') }],
      leads: [{ ...lead('Fresh'), createdAt: at('2026-12-28T18:30:00Z') }, { ...lead('Waiting'), createdAt: at('2026-12-28T18:29:00Z') }],
    });
    const r = await run();
    expect(r.date).toBe('2026-12-29');
    expect(brief(r.items)).toEqual([['Follow up', 'Old', 'late'], ['Follow up', 'Passed', 'late'], ['Follow up', 'Later', 'today'], ['First contact', 'Waiting', 'late'], ['First contact', 'Fresh', 'today']]);
    expect(prisma.followUp.findMany.mock.calls[0][0].where.scheduledAt).toEqual({ lt: at('2026-12-29T18:30:00Z') });
  });

  it('shows a new lead once: with its follow-up, or as a lead without a counsellor', async () => {
    const { run } = work({
      followUps: [{ id: '1', scheduledAt: at('2026-12-29T12:00:00Z'), lead: lead('Called') }],
      leads: [{ ...lead('Called'), createdAt: NOW }, { ...lead('Nobody', null), createdAt: NOW }],
    });
    const { items } = await run();
    expect(brief(items)).toEqual([['Follow up', 'Called', 'today'], ['Choose a counsellor', 'Nobody', 'today']]);
    expect(items[1]).toMatchObject({ owner: 'No owner', ownerId: null, href: '/leads/Nobody' });
  });

  it('asks for a new time after a missed demo, until a later one is booked or done', async () => {
    const missed = (id: string, studentId: string, day: string, later: string[]) => ({ id, legacyDemoId: `d-${id}`, studentId, scheduledDate: at(day), sessions: maths, lead: lead('Omar'), student: { ...child, demoBookings: later.map((s) => ({ scheduledDate: at(s) })) } });
    const { run } = work({
      demos: [{ id: '9', legacyDemoId: null, status: 'ASSIGNED', scheduledDate: at('2026-12-29T07:00:00Z'), student: child, sessions: maths, lead: lead('Omar') }],
      missed: [missed('1', 's1', '2026-12-27T08:00:00Z', ['2026-12-20T08:00:00Z']), missed('2', 's1', '2026-12-25T08:00:00Z', []), missed('3', 's2', '2026-12-26T08:00:00Z', ['2026-12-30T08:00:00Z'])],
    });
    const { items } = await run();
    expect(items.map((i) => [i.task, i.detail, i.href])).toEqual([['Demo', 'Maths, Tutor assigned', '/demos/9'], ['Missed demo, book a new time', 'Maths', '/demos/d-1']]);
  });

  it('lists quotations to make, verify and correct, and payments sent back', async () => {
    const quote = (id: string, over = {}) => ({ id, quotationNumber: `Q-${id}`, studentName: 'Jini', createdAt: at('2026-12-28T08:00:00Z'), headCheckAt: null, lead: lead('Omar'), student: { Quotation: [] }, ...over });
    const { run } = work({
      toQuote: [{ ...lead('Sara'), updatedAt: NOW, demoBookings: [{ scheduledDate: at('2026-12-29T06:00:00Z') }] }],
      toVerify: [quote('1')],
      rejected: [quote('2', { headCheckAt: at('2026-12-29T07:00:00Z') }), quote('3', { student: { Quotation: [{ createdAt: at('2026-12-29T08:00:00Z') }] } })],
      returned: [{ id: 'p', currency: 'AED', amountReceived: '1250.00', verifiedAt: at('2026-12-27T08:00:00Z'), pendingSince: NOW, invoice: { student: { ...child, lead: lead('Omar') } } }],
    });
    const { items } = await run();
    expect(items.map((i) => [i.kind, i.task, i.detail, i.state])).toEqual([
      ['payment', 'Correct the payment Finance sent back', 'AED 1,250', 'late'],
      ['quotation', 'Verify the quotation', 'Q-1', 'late'],
      ['quotation', 'Make the quotation', '', 'today'],
      ['quotation', 'Correct the rejected quotation', 'Q-2', 'today'],
    ]);
  });

  it('gives a counsellor only their own leads, and no quotations to verify', async () => {
    const { run, prisma } = work({ toVerify: [{ id: '1', quotationNumber: 'Q-1', studentName: 'Jini', createdAt: NOW, lead: lead('Omar') }] });
    expect((await run('a')).items).toEqual([]);
    const { followUp, demoBooking, quotation, leadStatusHistory, paymentSubmission } = prisma;
    for (const [{ where }] of [followUp, demoBooking, quotation, leadStatusHistory].flatMap((m) => m.findMany.mock.calls as any[])) expect(where.lead.assignedToUserId).toBe('a');
    for (const [{ where }] of prisma.lead.findMany.mock.calls as any[]) expect(where.assignedToUserId).toBe('a');
    expect((paymentSubmission.findMany.mock.calls as any[])[0][0].where.invoice.student.lead.assignedToUserId).toBe('a');
    expect(prisma.invoice.findMany.mock.calls[0]![0].where.student.lead.assignedToUserId).toBe('a');
    expect(prisma.collectionFollowUp.findMany.mock.calls[0]![0].where.invoice.student.lead.assignedToUserId).toBe('a');
    expect((prisma.lead.findMany.mock.calls as any[])[0][0].where.OR).toEqual([{ status: 'NEW' }]);
  });

  it('lists the rest of a part payment on its day, or the day to call again', async () => {
    const bill = (id: string, due: string, call?: string) => ({ id, dueDate: at(due), currency: 'AED', outstanding: '170.00', student: { ...child, lead: lead('Omar') }, collectionFollowUps: call ? [{ outcome: 'NO_ANSWER', nextFollowUpDate: at(call) }] : [] });
    const { run } = work({
      rest: [bill('1', '2026-12-29'), bill('2', '2026-12-20'), bill('3', '2026-12-20', '2026-12-29'), bill('4', '2026-12-20', '2026-12-31')],
      contacted: [{ id: 'c', outcome: 'PROMISED_TO_PAY', createdAt: at('2026-12-29T06:00:00Z'), invoice: { student: { ...child, lead: lead('Omar') } } }],
    });
    const { items } = await run();
    expect(items.map((i) => [i.id, i.task, i.detail, i.state])).toEqual([
      ['contacted:c', 'Next payment date set', '', 'done'],
      ['rest:2', 'Collect the pending payment', 'AED 170', 'late'],
      ['rest:1', 'Collect the pending payment', 'AED 170', 'today'],
      ['rest:3', 'Call about the pending payment', 'AED 170', 'today'],
    ]);
  });

  it('keeps what was finished today, the newest first', async () => {
    const { run } = work({
      followUpsDone: [{ id: '1', completedAt: at('2026-12-29T05:00:00Z'), lead: lead('Omar') }],
      quoted: [{ id: '1', quotationNumber: 'Q-1', studentName: 'Jini', createdAt: at('2026-12-29T06:00:00Z'), lead: lead('Omar') }],
      moves: [{ id: '1', oldStatus: 'NEGOTIATION', newStatus: 'ENROLLED', changedAt: at('2026-12-29T07:00:00Z'), lead: lead('Sara', 'gone') }],
    });
    const { items } = await run();
    expect(brief(items)).toEqual([['Enrolled', 'Sara', 'done'], ['Quotation made', 'Jini', 'done'], ['Followed up', 'Omar', 'done']]);
    expect(items[0]!.owner).toBe('Not in Sales');
  });
});
