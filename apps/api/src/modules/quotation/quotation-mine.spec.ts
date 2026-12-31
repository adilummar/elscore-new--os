import { QuotationService } from './quotation.service';

describe("a counsellor's own quotations", () => {
  const setup = () => {
    const quotation = { findMany: jest.fn().mockResolvedValue([{ id: 'q1' }]), count: jest.fn().mockResolvedValue(2) };
    const service: QuotationService = Object.assign(Object.create(QuotationService.prototype), { prisma: { quotation } });
    return { quotation, service };
  };
  const mine = { lead: { assignedToUserId: 'u-1', isArchived: false } };

  it('lists only the leads they own, with or without a check', async () => {
    const { quotation, service } = setup();
    expect(await service.listMine('u-1')).toEqual({ rows: [{ id: 'q1' }], waiting: 2 });
    expect(quotation.findMany.mock.calls[0][0].where).toEqual(mine);
  });

  it('keeps to their leads when one answer is chosen', async () => {
    const { quotation, service } = setup();
    await service.listMine('u-1', 'APPROVED');
    expect(quotation.findMany.mock.calls[0][0].where).toEqual({ ...mine, headCheck: 'APPROVED' });
    expect(quotation.count.mock.calls[0][0].where).toMatchObject({ ...mine, headCheck: 'PENDING' });
  });
});
