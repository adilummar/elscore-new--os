import { canGenerateQuotation, canSendToFinance, senderName, canFinanceAccept, amountDueLabel } from './quotation-rules';

describe('canGenerateQuotation', () => {
  it('allows Demo Completed, Negotiation and Enrolled', () => {
    expect(canGenerateQuotation('DEMO_COMPLETED')).toBe(true);
    expect(canGenerateQuotation('NEGOTIATION')).toBe(true);
    expect(canGenerateQuotation('ENROLLED')).toBe(true);
  });

  it('refuses every other stage', () => {
    for (const s of ['NEW', 'CONTACTED', 'INTERESTED', 'DEMO_BOOKED', 'NURTURE', 'PAID', 'NOT_INTERESTED', 'LOST', 'JUNK', '', null, undefined]) {
      expect(canGenerateQuotation(s)).toBe(false);
    }
  });
});

describe('canSendToFinance', () => {
  it('lets Sales send a quotation that was not sent yet', () => {
    expect(canSendToFinance({ sentToFinanceAt: null }, true)).toBe(true);
  });

  it('cannot send twice, and only Sales can send', () => {
    expect(canSendToFinance({ sentToFinanceAt: '2026-12-14T08:00:00.000Z' }, true)).toBe(false);
    expect(canSendToFinance({ sentToFinanceAt: null }, false)).toBe(false);
    expect(canSendToFinance(null, true)).toBe(false);
  });
});

describe('senderName', () => {
  it('prefers the employee name, then the email', () => {
    expect(senderName({ email: 'a@x.test', employee: { firstName: 'Rafsal', lastName: 'K' } })).toBe('Rafsal K');
    expect(senderName({ email: 'a@x.test', employee: null })).toBe('a@x.test');
    expect(senderName(null)).toBe('Unknown');
  });
});

describe("Finance accept (owner decision 2026-12-15)", () => {
  it("only sent, not yet accepted quotations, and only with the permission", () => {
    expect(canFinanceAccept({ sentToFinanceAt: "2026-12-14", financeAcceptedAt: null }, true)).toBe(true);
    expect(canFinanceAccept({ sentToFinanceAt: null }, true)).toBe(false);
    expect(canFinanceAccept({ sentToFinanceAt: "2026-12-14", financeAcceptedAt: "2026-12-15" }, true)).toBe(false);
    expect(canFinanceAccept({ sentToFinanceAt: "2026-12-14" }, false)).toBe(false);
  });

  it("names the amount by whether it carries the registration fee", () => {
    expect(amountDueLabel(250)).toBe("First payment");
    expect(amountDueLabel("0")).toBe("Amount due");
    expect(amountDueLabel(null)).toBe("Amount due");
  });
});
