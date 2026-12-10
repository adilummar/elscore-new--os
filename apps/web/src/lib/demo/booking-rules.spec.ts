import { canBookDemoForLead } from './booking-rules';

describe('canBookDemoForLead', () => {
  it('allows booking while the lead is in the demo stage, so every child and subject can be booked', () => {
    expect(canBookDemoForLead('INTERESTED')).toBe(true);
    expect(canBookDemoForLead('DEMO_BOOKED')).toBe(true);
    expect(canBookDemoForLead('DEMO_COMPLETED')).toBe(true);
  });

  it('refuses earlier, later and closed stages', () => {
    for (const s of ['NEW', 'CONTACTED', 'NEGOTIATION', 'ENROLLED', 'PAID', 'LOST', 'JUNK', 'NOT_INTERESTED', undefined, null, '']) {
      expect(canBookDemoForLead(s)).toBe(false);
    }
  });
});
