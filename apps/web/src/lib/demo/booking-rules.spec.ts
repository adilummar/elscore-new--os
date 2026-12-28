import { canBookDemoForLead, childrenForDemo, firstPastStart, isEnrolledChild, newChildDemo } from './booking-rules';

describe('canBookDemoForLead', () => {
  it('allows booking at every open stage, Negotiation included', () => {
    for (const status of ['NEW', 'CONTACTED', 'INTERESTED', 'DEMO_BOOKED', 'DEMO_COMPLETED', 'NEGOTIATION', 'NURTURE', 'NO_RESPONSE']) {
      expect(canBookDemoForLead({ status })).toBe(true);
    }
  });

  it('refuses enrolled and closed leads', () => {
    for (const s of ['ENROLLED', 'PAID', 'LOST', 'JUNK', 'NOT_INTERESTED', undefined, null, '']) {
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

describe('a subject added after the enrolment', () => {
  const old = { id: 'r1', createdAt: '2026-12-01T00:00:00Z' };
  const added = { id: 'r2', createdAt: '2026-12-20T00:00:00Z' };
  const child = { id: 'a', enrollmentState: 'ENROLLED', enrollmentHandover: { createdAt: '2026-12-10T00:00:00Z' }, requirements: [old, added] };

  it('can get a demo, and only that subject is offered', () => {
    const lead = { status: 'ENROLLED', students: [child] };
    expect(canBookDemoForLead(lead)).toBe(true);
    expect(childrenForDemo(lead)[0].requirements).toEqual([added]);
    expect(isEnrolledChild(lead, child)).toBe(true);
  });

  it('gives no demo when nothing was added, or the Mentor removed it, or the lead was lost', () => {
    expect(canBookDemoForLead({ status: 'ENROLLED', students: [{ ...child, requirements: [old] }] })).toBe(false);
    expect(canBookDemoForLead({ status: 'ENROLLED', students: [{ ...child, requirements: [old, { ...added, removedAt: '2026-12-21' }] }] })).toBe(false);
    expect(canBookDemoForLead({ status: 'LOST', students: [child] })).toBe(false);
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
