import { canDeleteFollowUp, isNextFollowUpRequired } from './follow-up-rules';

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
  it('is required from New through Enrolled', () => {
    for (const s of ['NEW', 'CONTACTED', 'INTERESTED', 'DEMO_BOOKED', 'DEMO_COMPLETED', 'NEGOTIATION', 'NURTURE', 'ENROLLED']) {
      expect(isNextFollowUpRequired('QUALIFIED', s)).toBe(true);
    }
  });

  it('is optional from Not Interested down, and for Paid', () => {
    for (const s of ['NOT_INTERESTED', 'NO_RESPONSE', 'LOST', 'JUNK', 'PAID']) {
      expect(isNextFollowUpRequired('QUALIFIED', s)).toBe(false);
    }
  });

  it('is optional when the outcome is Junk', () => {
    expect(isNextFollowUpRequired('JUNK', 'CONTACTED')).toBe(false);
  });
});
