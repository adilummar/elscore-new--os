import { periodLabel, resolvePeriod } from './utils';

describe('the period of the Sales Head and CEO screens', () => {
  // Already 1 January in India.
  const now = new Date('2026-12-31T19:00:00Z');

  it('opens on this India month, like the Sales report', () => {
    expect(resolvePeriod({}, now)).toEqual({ from: '2026-12-31T18:30:00.000Z', to: '2027-01-31T18:30:00.000Z' });
    expect(periodLabel({})).toBe('This month');
  });

  it('counts whole India days and includes today', () => {
    expect(resolvePeriod({ period: 'today' }, now)).toEqual({ from: '2026-12-31T18:30:00.000Z', to: '2027-01-01T18:30:00.000Z' });
    expect(resolvePeriod({ period: '7d' }, now).from).toBe('2026-12-25T18:30:00.000Z');
    expect(resolvePeriod({ period: '30d' }, now).from).toBe('2026-12-02T18:30:00.000Z');
  });
});
