import { experienceMonthsToYears } from './experience';

describe('experienceMonthsToYears', () => {
  it('counts completed years', () => {
    expect(experienceMonthsToYears(0)).toBe(0);
    expect(experienceMonthsToYears(11)).toBe(0);
    expect(experienceMonthsToYears(12)).toBe(1);
    expect(experienceMonthsToYears(18)).toBe(1);
    expect(experienceMonthsToYears(36)).toBe(3);
  });
  it('keeps unknown experience unknown', () => {
    expect(experienceMonthsToYears(null)).toBeNull();
    expect(experienceMonthsToYears(undefined)).toBeNull();
  });
});
