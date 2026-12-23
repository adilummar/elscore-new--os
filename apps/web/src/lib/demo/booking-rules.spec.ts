import { canBookDemoForLead, childrenForDemo, firstPastStart, newChildDemo } from './booking-rules';

describe('canBookDemoForLead', () => {
  it('allows booking while the lead is in the demo stage, so every child and subject can be booked', () => {
    expect(canBookDemoForLead({ status: 'INTERESTED' })).toBe(true);
    expect(canBookDemoForLead({ status: 'DEMO_BOOKED' })).toBe(true);
    expect(canBookDemoForLead({ status: 'DEMO_COMPLETED' })).toBe(true);
  });

  it('refuses earlier, later and closed stages', () => {
    for (const s of ['NEW', 'CONTACTED', 'NEGOTIATION', 'ENROLLED', 'PAID', 'LOST', 'JUNK', 'NOT_INTERESTED', undefined, null, '']) {
      expect(canBookDemoForLead({ status: s })).toBe(false);
    }
  });
});

describe('a second child of an enrolled family', () => {
  const first = { id: 'a', enrollmentState: 'ENROLLED' };
  const second = { id: 'b', enrollmentState: 'PENDING' };

  it('can get a demo, but the enrolled child cannot', () => {
    expect(canBookDemoForLead({ status: 'ENROLLED', students: [first] })).toBe(false);
    expect(childrenForDemo({ status: 'ENROLLED', students: [first, second] })).toEqual([second]);
    expect(childrenForDemo({ status: 'PAID', students: [first, second] })).toEqual([second]);
    expect(childrenForDemo({ status: 'DEMO_BOOKED', students: [first, second] })).toHaveLength(2);
  });

  it('is not a second child while nobody in the family is enrolled, or when the lead was lost', () => {
    expect(canBookDemoForLead({ status: 'PAID', students: [second] })).toBe(false);
    expect(canBookDemoForLead({ status: 'LOST', students: [first, second] })).toBe(false);
  });

  it('says where their demo stands', () => {
    const lead = { status: 'ENROLLED', students: [first, second] };
    expect(newChildDemo(lead, first)).toBeNull();
    expect(newChildDemo(lead, { ...second, demos: [{ status: 'CANCELLED' }] })).toBe('NEEDED');
    expect(newChildDemo(lead, { ...second, demos: [{ status: 'SCHEDULED' }] })).toBe('BOOKED');
    expect(newChildDemo(lead, { ...second, demoSkippedAt: '2026-12-23', demos: [{ status: 'SCHEDULED' }] })).toBe('SKIPPED');
    expect(newChildDemo(lead, { ...second, demos: [{ status: 'COMPLETED' }] })).toBe('COMPLETED');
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
