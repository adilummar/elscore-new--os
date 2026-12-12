import { formatExperienceMonths } from './experience';

describe('formatExperienceMonths', () => {
  it('shows months, with years once there is a full year', () => {
    expect(formatExperienceMonths(0)).toBe('0 months');
    expect(formatExperienceMonths(1)).toBe('1 month');
    expect(formatExperienceMonths(8)).toBe('8 months');
    expect(formatExperienceMonths(12)).toBe('12 months (1 yr)');
    expect(formatExperienceMonths(18)).toBe('18 months (1 yr 6 mo)');
    expect(formatExperienceMonths(24)).toBe('24 months (2 yrs)');
  });
  it('is empty when unknown', () => {
    expect(formatExperienceMonths(null)).toBe('');
    expect(formatExperienceMonths(undefined)).toBe('');
  });
});
