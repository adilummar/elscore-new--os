import { canDeleteFollowUp, isNextFollowUpRequired, nextFollowUpHint, noFollowUpNote } from './follow-up-rules';

const perms = (...codes: string[]) => (code: string) => codes.includes(code);

describe('canDeleteFollowUp', () => {
  it('is never a Sales Counsellor, even with the permission', () => {
    expect(canDeleteFollowUp(perms('followup.delete'), ['SALES_COUNSELLOR'])).toBe(false);
  });

  it('is a Sales Head or CEO with the permission', () => {
    expect(canDeleteFollowUp(perms('followup.delete'), ['SALES_HEAD'])).toBe(true);
    expect(canDeleteFollowUp(perms('followup.delete'), ['CEO', 'SALES_COUNSELLOR'])).toBe(true);
  });

  it('follows the permission for other roles', () => {
    expect(canDeleteFollowUp(perms('followup.delete'), ['OPERATIONS_MANAGER'])).toBe(true);
    expect(canDeleteFollowUp(perms(), ['SALES_HEAD'])).toBe(false);
    expect(canDeleteFollowUp(perms(), [])).toBe(false);
  });
});

describe('isNextFollowUpRequired', () => {
  it('is required until the lead enrols, also when it does not respond', () => {
    for (const s of ['NEW', 'CONTACTED', 'INTERESTED', 'DEMO_BOOKED', 'DEMO_COMPLETED', 'NEGOTIATION', 'NURTURE', 'NO_RESPONSE']) {
      expect(isNextFollowUpRequired('QUALIFIED', s)).toBe(true);
    }
  });

  it('is optional once the lead is won or closed', () => {
    for (const s of ['ENROLLED', 'PAID', 'NOT_INTERESTED', 'LOST', 'JUNK']) {
      expect(isNextFollowUpRequired('QUALIFIED', s)).toBe(false);
    }
  });

  it('is optional when the outcome is Junk', () => {
    expect(isNextFollowUpRequired('JUNK', 'CONTACTED')).toBe(false);
  });
});

describe('what the forms say', () => {
  it('offers a follow-up to an enrolled family only for a pending payment', () => {
    expect(nextFollowUpHint('QUALIFIED', { status: 'ENROLLED', paymentPending: true })).toBe('Optional: a payment is still pending.');
    expect(nextFollowUpHint('QUALIFIED', { status: 'ENROLLED', paymentPending: false })).toContain('Not needed');
    expect(noFollowUpNote({ status: 'ENROLLED', paymentPending: true }).text).toContain('payment is still pending');
    expect(noFollowUpNote({ status: 'ENROLLED' })).toEqual({ text: 'Enrolled, with no payment pending. No follow-up needed.', urgent: false });
  });

  it('asks for a follow-up on a No Response lead that has none, never on a closed one', () => {
    expect(noFollowUpNote({ status: 'NO_RESPONSE' }).urgent).toBe(true);
    expect(noFollowUpNote({ status: 'NOT_INTERESTED' }).urgent).toBe(false);
    expect(noFollowUpNote({ status: 'LOST' }).urgent).toBe(false);
  });
});
