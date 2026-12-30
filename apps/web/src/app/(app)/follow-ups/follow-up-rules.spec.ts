import { canDeleteFollowUp, isNextFollowUpRequired, isPastFollowUp } from './follow-up-rules';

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

describe('isPastFollowUp', () => {
  const now = new Date('2026-12-29T06:00:00Z'); // 10:00 AM UAE

  it('is an earlier day, or an earlier time today, in UAE time', () => {
    expect(isPastFollowUp('2026-12-28T18:00:00+04:00', now)).toBe(true);
    expect(isPastFollowUp('2026-12-29T09:55:00+04:00', now)).toBe(true);
  });

  it('is not later today or another day', () => {
    expect(isPastFollowUp('2026-12-29T10:05:00+04:00', now)).toBe(false);
    expect(isPastFollowUp('2027-01-02T09:00:00+04:00', now)).toBe(false);
  });
});
