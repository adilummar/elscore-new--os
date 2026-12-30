import { MANUAL_LEAD_STATUSES, canArchiveLead, leadStatusLabel, openDemosOf } from './lead-status';

describe('leadStatusLabel', () => {
  it('shows readable names instead of codes like DEMO_BOOKED', () => {
    expect(leadStatusLabel('DEMO_BOOKED')).toBe('Demo Booked');
    expect(leadStatusLabel('DEMO_COMPLETED')).toBe('Demo Completed');
    expect(leadStatusLabel('ENROLLED')).toBe('Enrolled');
  });

  it('still reads as words for a code it does not know, and a dash for none', () => {
    expect(leadStatusLabel('SOME_NEW_CODE')).toBe('Some New Code');
    expect(leadStatusLabel(null)).toBe('-');
  });
});

describe('MANUAL_LEAD_STATUSES', () => {
  it('leaves out the statuses only the demo workflow sets', () => {
    expect(MANUAL_LEAD_STATUSES).not.toContain('DEMO_BOOKED');
    expect(MANUAL_LEAD_STATUSES).not.toContain('DEMO_COMPLETED');
    expect(MANUAL_LEAD_STATUSES).toContain('ENROLLED');
  });
});

describe('canArchiveLead', () => {
  it('offers Archive for an open or closed lead, never for an enrolled, paid or already archived one', () => {
    for (const status of ['NEW', 'NEGOTIATION', 'LOST', 'JUNK']) expect(canArchiveLead({ status, isArchived: false })).toBe(true);
    expect(canArchiveLead({ status: 'ENROLLED', isArchived: false })).toBe(false);
    expect(canArchiveLead({ status: 'PAID', isArchived: false })).toBe(false);
    expect(canArchiveLead({ status: 'NEW', isArchived: true })).toBe(false);
    expect(canArchiveLead(null)).toBe(false);
  });
});

describe('openDemosOf', () => {
  it('lists the demos still to happen in the whole family, soonest first', () => {
    const lead = {
      students: [
        { firstName: 'Jini', demos: [{ id: 'c', status: 'COMPLETED' }, { id: 'b', businessId: 'DMO-2', status: 'ASSIGNED', subject: { name: 'Maths' }, scheduledAt: '2026-12-30T06:00:00Z' }] },
        { firstName: 'Zayd', demos: [{ id: 'a', status: 'SCHEDULED', subject: { name: 'Hindi' }, scheduledAt: '2026-12-29T06:00:00Z' }] },
      ],
    };
    expect(openDemosOf(lead).map((d) => [d.id, d.label])).toEqual([['a', 'Zayd, Hindi'], ['b', 'Jini, Maths']]);
    expect(openDemosOf(null)).toEqual([]);
  });
});
