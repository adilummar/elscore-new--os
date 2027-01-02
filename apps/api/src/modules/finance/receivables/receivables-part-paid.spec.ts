import { InvoiceStatus, Prisma } from '@prisma/client';

import { ReceivablesService, isPartPaid } from './receivables.service';

const D = (n: number) => new Prisma.Decimal(n);

const bill = (id: string, total: number, paid: number, waiting: number, dueDate: string) => ({
  id,
  businessId: `INV-${id}`,
  status: paid > 0 ? InvoiceStatus.PARTIALLY_PAID : InvoiceStatus.ISSUED,
  total: D(total),
  amountPaid: D(paid),
  outstanding: D(total - paid),
  currency: 'AED',
  sourceDepartment: 'SALES',
  dueDate: new Date(dueDate),
  productName: 'First month and registration',
  issuedAt: new Date('2026-12-01'),
  createdAt: new Date('2026-12-01'),
  billingMonth: null,
  student: { id: 's', businessId: 'STU-1', firstName: 'Adhila', lastName: null, lead: { firstName: 'Test', lastName: 'Parent', assignedToUserId: null }, mentoringActivation: null },
  hoursPurchased: null,
  lineItems: [],
  quotation: { quotationNumber: `QT-${id}` },
  paymentSubmissions: waiting ? [{ amountReceived: D(waiting) }] : [],
});

function service(bills: unknown[], perms = ['finance.receivable.read']) {
  const prisma: any = {
    invoice: { findMany: jest.fn().mockResolvedValue(bills) },
    unbilledOutstanding: { findMany: jest.fn().mockResolvedValue([]) },
    collectionFollowUp: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const rbac: any = { getPermissionsForUser: jest.fn().mockResolvedValue(new Set(perms)) };
  const directory: any = { displayNames: jest.fn().mockResolvedValue(new Map()) };
  return { prisma, svc: new ReceivablesService(prisma, {} as any, {} as any, rbac, directory) };
}

describe('Receivables: part paid', () => {
  const bills = [
    bill('unpaid', 800, 0, 0, '2099-01-01'),
    bill('verified', 800, 300, 0, '2099-01-01'),
    bill('late', 800, 300, 0, '2020-01-01'),
    bill('waiting', 800, 0, 300, '2099-01-01'),
    bill('full-waiting', 800, 0, 800, '2099-01-01'),
  ];

  it('lists the balance of every part payment: verified, late, or still with Finance', async () => {
    const { svc, prisma } = service(bills);
    const page = await svc.list({ kind: 'PART_PAID' }, 'u');
    expect(page.data.map((i) => i.id).sort()).toEqual(['late', 'verified', 'waiting']);
    expect(page.data.find((i) => i.id === 'late')).toMatchObject({ status: 'OVERDUE', partPaid: true, amountOwed: '500.00', collected: '300.00', quotationNumber: 'QT-late' });
    expect(page.data.find((i) => i.id === 'waiting')).toMatchObject({ waiting: '300.00', amountOwed: '800.00' });
    expect(prisma.unbilledOutstanding.findMany).not.toHaveBeenCalled();
  });

  it('finds a late balance under the Part paid status and under Overdue', async () => {
    const { svc } = service(bills);
    expect((await svc.list({ status: 'PARTIALLY_PAID' }, 'u')).data.map((i) => i.id)).toContain('late');
    expect((await svc.list({ status: 'OVERDUE' }, 'u')).data.map((i) => i.id)).toEqual(['late']);
  });

  it('shows nothing to someone who only works the follow-ups assigned to them', async () => {
    const { svc } = service(bills, ['finance.receivable.work']);
    expect((await svc.list({ kind: 'PART_PAID' }, 'u')).data).toEqual([]);
  });

  it('is not part paid when nothing came in or the payment covers the bill', () => {
    expect(isPartPaid({ amountPaid: D(0), outstanding: D(800) }, D(0))).toBe(false);
    expect(isPartPaid({ amountPaid: D(300), outstanding: D(500) }, D(500))).toBe(false);
  });
});
