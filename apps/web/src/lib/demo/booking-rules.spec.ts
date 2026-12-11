import { canBookDemoForLead, firstPastStart } from './booking-rules';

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

describe('firstPastStart', () => {
  const now = new Date('2026-12-11T08:50:00Z'); // 12:50 in the UAE
  it('finds a demo booked for today at a time that has already passed', () => {
    expect(firstPastStart([new Date('2026-12-11T06:00:00Z')], now)).toBe(0); // the default 10:00 in the UAE
  });
  it('points at the first past one among several, and ignores missing times', () => {
    expect(firstPastStart([null, new Date('2026-12-12T06:00:00Z'), new Date('2026-12-10T06:00:00Z')], now)).toBe(2);
  });
  it('accepts times still ahead', () => {
    expect(firstPastStart([new Date('2026-12-11T09:00:00Z'), new Date('2026-12-12T06:00:00Z')], now)).toBe(-1);
    expect(firstPastStart([new Date('not a date')], now)).toBe(-1);
  });
});
