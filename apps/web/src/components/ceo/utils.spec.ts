import { periodLabel, resolvePeriod } from './utils';

describe('the period of the Sales Head and CEO screens', () => {
  // Already 1 January in the UAE.
  const now = new Date('2026-12-31T21:00:00Z');

  it('opens on this UAE month, like the Sales report', () => {
    expect(resolvePeriod({}, now)).toEqual({ from: '2026-12-31T20:00:00.000Z', to: '2027-01-31T20:00:00.000Z' });
    expect(periodLabel({})).toBe('This month');
  });

  it('counts whole UAE days and includes today', () => {
    expect(resolvePeriod({ period: 'today' }, now)).toEqual({ from: '2026-12-31T20:00:00.000Z', to: '2027-01-01T20:00:00.000Z' });
    expect(resolvePeriod({ period: '7d' }, now).from).toBe('2026-12-25T20:00:00.000Z');
    expect(resolvePeriod({ period: '30d' }, now).from).toBe('2026-12-02T20:00:00.000Z');
  });
});
