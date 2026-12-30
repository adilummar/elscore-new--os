import { LEAD_DATE_FILTERS } from './lead-date-ranges';

const range = (label: string, now: string) => LEAD_DATE_FILTERS.find((f) => f.label === label)!.getRange(new Date(now));

describe('Lead date filters', () => {
  it('This Month runs from the 1st to today', () => {
    expect(range('This Month', '2026-12-05T10:00:00Z')).toEqual({ from: '2026-12-01', to: '2026-12-05' });
    expect(range('This Month', '2026-12-29T10:00:00Z')).toEqual({ from: '2026-12-01', to: '2026-12-29' });
  });

  it('follows the India day just after midnight, also when the month changes', () => {
    // 1:00 AM on 1 January in India, still 31 December in the UAE.
    const newYear = '2026-12-31T19:30:00Z';
    expect(range('Today', newYear)).toEqual({ from: '2027-01-01', to: '2027-01-01' });
    expect(range('Yesterday', newYear)).toEqual({ from: '2026-12-31', to: '2026-12-31' });
    expect(range('This Month', newYear)).toEqual({ from: '2027-01-01', to: '2027-01-01' });
  });

  it('This Week starts on Monday, also on a Sunday', () => {
    expect(range('This Week', '2026-12-29T10:00:00Z')).toEqual({ from: '2026-12-28', to: '2026-12-29' });
    expect(range('This Week', '2027-01-03T10:00:00Z')).toEqual({ from: '2026-12-28', to: '2027-01-03' });
  });
});
