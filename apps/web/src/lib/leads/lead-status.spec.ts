import { MANUAL_LEAD_STATUSES, leadStatusLabel } from './lead-status';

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
