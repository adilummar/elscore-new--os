import { leadStatusLabel } from './lead-status';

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
