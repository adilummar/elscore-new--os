import { canGenerateQuotation } from './quotation-rules';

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
