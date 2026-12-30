import { canGenerateQuotation, canSendToFinance, headCheckActions, senderName, quotationState, amountDueLabel } from './quotation-rules';

describe('canGenerateQuotation', () => {
  it('allows Demo Completed, Negotiation and Enrolled', () => {
    expect(canGenerateQuotation('DEMO_COMPLETED')).toBe(true);
    expect(canGenerateQuotation('NEGOTIATION')).toBe(true);
    expect(canGenerateQuotation('ENROLLED')).toBe(true);
  });

  it('allows a child with a completed demo at any open stage, but not on a closed lead', () => {
    const done = { demos: [{ status: 'SCHEDULED' }, { status: 'COMPLETED' }] };
    for (const s of ['NEW', 'CONTACTED', 'INTERESTED', 'DEMO_BOOKED', 'NURTURE', 'NO_RESPONSE']) {
      expect(canGenerateQuotation(s, done)).toBe(true);
      expect(canGenerateQuotation(s, { demos: [{ status: 'SCHEDULED' }] })).toBe(false);
    }
    for (const s of ['PAID', 'NOT_INTERESTED', 'LOST', 'JUNK']) expect(canGenerateQuotation(s, done)).toBe(false);
  });

  it('refuses every other stage without a completed demo', () => {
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

  it('before enrolment only one quotation per student is with Finance or accepted; a Mentor sends one per payment', () => {
    const fresh = { id: 'b', sentToFinanceAt: null };
    const sent = { id: 'a', sentToFinanceAt: '2026-12-14T08:00:00.000Z' };
    expect(canSendToFinance(fresh, true, [sent, fresh])).toBe(false);
    expect(canSendToFinance(fresh, true, [fresh])).toBe(true);
    expect(canSendToFinance(fresh, true, [sent, fresh], true)).toBe(true);
    expect(canSendToFinance({ ...fresh, registrationFee: '200' }, true, [sent], true)).toBe(false);
  });
});

describe('Sales Head check (owner decision 2026-12-29)', () => {
  const head = { isHead: true, canCreate: true };
  const counsellor = { isHead: false, canCreate: true };

  it('keeps an unverified or rejected quotation away from Finance', () => {
    expect(canSendToFinance({ headCheck: 'PENDING' }, true)).toBe(false);
    expect(canSendToFinance({ headCheck: 'REJECTED' }, true)).toBe(false);
    expect(canSendToFinance({ headCheck: 'APPROVED' }, true)).toBe(true);
    expect(canSendToFinance({ headCheck: null }, true)).toBe(true);
  });

  it('says where it stands, and Finance comes first once it was sent', () => {
    expect(quotationState({ headCheck: 'PENDING' })).toBe('UNVERIFIED');
    expect(quotationState({ headCheck: 'REJECTED', financeDecision: 'WITHDRAWN' })).toBe('HEAD_REJECTED');
    expect(quotationState({ headCheck: 'APPROVED' })).toBe('VERIFIED');
    expect(quotationState({ headCheck: 'APPROVED', financeDecision: 'WITHDRAWN' })).toBe('WITHDRAWN');
    expect(quotationState({ headCheck: 'APPROVED', sentToFinanceAt: '2026-12-29' })).toBe('WAITING');
  });

  it('lets the head verify, reject and edit, and the counsellor only correct', () => {
    expect(headCheckActions({ headCheck: 'PENDING' }, head)).toEqual({ verify: true, reject: true, edit: true });
    expect(headCheckActions({ headCheck: 'APPROVED' }, head)).toEqual({ verify: false, reject: true, edit: true });
    expect(headCheckActions({ headCheck: 'REJECTED' }, head)).toEqual({ verify: true, reject: false, edit: true });
    expect(headCheckActions({ headCheck: 'REJECTED' }, counsellor)).toEqual({ verify: false, reject: false, edit: true });
    const none = { verify: false, reject: false, edit: false };
    expect(headCheckActions({ headCheck: 'APPROVED' }, counsellor)).toEqual(none);
    expect(headCheckActions({ headCheck: 'APPROVED', sentToFinanceAt: '2026-12-29' }, head)).toEqual(none);
    expect(headCheckActions({ headCheck: null }, head)).toEqual(none);
  });
});

describe('senderName', () => {
  it('prefers the employee name, then the email', () => {
    expect(senderName({ email: 'a@x.test', employee: { firstName: 'Rafsal', lastName: 'K' } })).toBe('Rafsal K');
    expect(senderName({ email: 'a@x.test', employee: null })).toBe('a@x.test');
    expect(senderName(null)).toBe('Unknown');
  });
});

describe("quotation state (owner decision 2026-12-22)", () => {
  it("follows the payment that was sent with it", () => {
    const sentToFinanceAt = "2026-12-22";
    expect(quotationState({})).toBe("NOT_SENT");
    expect(quotationState({ sentToFinanceAt })).toBe("WAITING");
    expect(quotationState({ sentToFinanceAt, financeDecision: "RETURNED" })).toBe("RETURNED");
    expect(quotationState({ sentToFinanceAt, financeAcceptedAt: "2026-12-23" })).toBe("ACCEPTED");
    expect(quotationState({ sentToFinanceAt: null, financeDecision: "REJECTED" })).toBe("REJECTED");
    expect(quotationState({ sentToFinanceAt: null, financeDecision: "RESEND" })).toBe("RESEND");
  });

  it("names the amount by whether it carries the registration fee", () => {
    expect(amountDueLabel(250)).toBe("First payment");
    expect(amountDueLabel("0")).toBe("Amount due");
    expect(amountDueLabel(null)).toBe("Amount due");
  });
});
