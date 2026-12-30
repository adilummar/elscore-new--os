import { moneyParts, moneyTarget, targetMoney, teamLimitError, teamLimits } from './targets';

describe('sales targets in AED and INR', () => {
  it('reads each currency on its own', () => {
    expect(moneyParts({ targetValue: '1000.00', actual: 250, inr: { target: 50000, actual: 50000 } })).toEqual([
      { currency: 'AED', target: 1000, actual: 250, progress: 0.25 },
      { currency: 'INR', target: 50000, actual: 50000, progress: 1 },
    ]);
  });

  it('leaves out a currency with no target', () => {
    expect(moneyParts({ targetValue: '1000', actual: 0, inr: null }).map((p) => p.currency)).toEqual(['AED']);
    expect(moneyParts({ targetValue: '0', actual: 90, inr: { target: 500, actual: 0 } }).map((p) => p.currency)).toEqual(['INR']);
  });

  it('needs at least one amount', () => {
    expect(moneyTarget('', '')).toMatchObject({ ok: false });
    expect(moneyTarget('0', '-5')).toMatchObject({ ok: false });
    expect(moneyTarget('', '50000')).toEqual({ ok: true, aed: 0, inr: 50000 });
  });

  it('keeps people within the team target, each currency on its own', () => {
    const team = { aed: 10000, inr: 0 };
    expect(teamLimitError(teamLimits(team, [{ aed: 15000, inr: 0 }], []))).toBe('More than the team target of AED 10,000.');
    expect(teamLimitError(teamLimits(team, [{ aed: 5000, inr: 0 }], [{ aed: 6000, inr: 0 }]))).toBe('More than the team target of AED 10,000. Others already have AED 6,000.');
    expect(teamLimits(team, [{ aed: 4000, inr: 900000 }], [{ aed: 6000, inr: 0 }])).toEqual([{ currency: 'AED', team: 10000, others: 6000, left: 0, over: false }]);
    expect(teamLimitError(teamLimits({ aed: 10000, inr: 200000 }, [{ aed: 1, inr: 200001 }], []))).toBe('More than the team target of INR 200,000.');
    expect(teamLimits({ aed: 0, inr: 0 }, [{ aed: 15000, inr: 0 }], [])).toEqual([]);
  });

  it('shows money the same way in both', () => {
    expect(targetMoney('INR', 150000)).toBe('INR 150,000');
    expect(targetMoney('AED', 10.5)).toBe('AED 10.50');
  });
});
