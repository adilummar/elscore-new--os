import { LeadService } from '../lead/lead.service';

import { FollowUpService } from './follow-up.service';
import { leadsWithPaymentPending } from './payment-pending';

const bill = (leadId: string) => ({ student: { leadId } });
const noUnpaid = (leadIds: string[] = []) => ({ enrollmentHandover: { findMany: jest.fn().mockResolvedValue(leadIds.map((leadId) => ({ leadId }))) } });

describe('Payment pending on enrolled leads', () => {
  it('looks only at bills with something left to pay, and asks nothing when there is no lead', async () => {
    const db = { invoice: { findMany: jest.fn().mockResolvedValue([bill('a'), bill('a')]) }, ...noUnpaid() };
    expect([...(await leadsWithPaymentPending(db, ['a', 'b']))]).toEqual(['a']);
    expect(db.invoice.findMany.mock.calls[0][0].where).toEqual({
      status: { in: ['ISSUED', 'PARTIALLY_PAID'] }, outstanding: { gt: 0 }, student: { leadId: { in: ['a', 'b'] } },
    });
    db.invoice.findMany.mockClear();
    expect((await leadsWithPaymentPending(db, [])).size).toBe(0);
    expect(db.invoice.findMany).not.toHaveBeenCalled();
  });

  it('counts a child enrolled before any payment, even without a bill', async () => {
    const db = { invoice: { findMany: jest.fn().mockResolvedValue([]) }, ...noUnpaid(['b']) };
    expect([...(await leadsWithPaymentPending(db, ['a', 'b']))]).toEqual(['b']);
    expect(db.enrollmentHandover.findMany.mock.calls[0][0].where).toMatchObject({ leadId: { in: ['a', 'b'] }, enrolledUnpaidAt: { not: null } });
  });

  it('marks the enrolled leads of the follow-up list', async () => {
    const row = (id: string, leadId: string, status: string) => ({ id, leadId, lead: { status } });
    const prisma = {
      followUp: { findMany: jest.fn().mockResolvedValue([row('1', 'paid', 'ENROLLED'), row('2', 'owes', 'ENROLLED'), row('3', 'open', 'NEGOTIATION')]) },
      invoice: { findMany: jest.fn().mockResolvedValue([bill('owes')]) },
      ...noUnpaid(),
    };
    const service = new FollowUpService(prisma as any, {} as any, {} as any, { get: () => 'Asia/Dubai' } as any, {} as any);
    const { data } = await service.findAll('head', true, {});
    expect(data.map((f) => f.lead.paymentPending)).toEqual([false, true, false]);
    expect(prisma.invoice.findMany.mock.calls[0][0].where.student.leadId.in).toEqual(['paid', 'owes']);
  });

  it.each([['ENROLLED', true], ['NEGOTIATION', false]])('tells the lead page of a lead that is %s: %s', async (status, expected) => {
    const prisma = {
      lead: { findUnique: jest.fn().mockResolvedValue({ id: 'l', status, assignedToUserId: 'u' }) },
      invoice: { findMany: jest.fn().mockResolvedValue([bill('l')]) },
      ...noUnpaid(),
    };
    const service = Object.assign(Object.create(LeadService.prototype), { prisma }) as LeadService;
    expect(await service.findOne('l', 'u', true)).toMatchObject({ paymentPending: expected });
  });
});
