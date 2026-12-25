import { dueRange } from './period';

const on = (d: string) => new Date(`${d}T00:00:00Z`);

describe('dueRange', () => {
  it.each(['2026-12-21', '2026-12-25', '2026-12-27'])('runs Monday to Sunday when today is %s', (d) => {
    expect(dueRange('week', undefined, undefined, on(d))).toEqual({ from: '2026-12-21', to: '2026-12-27' });
  });

  it('crosses the end of the year', () => {
    expect(dueRange('week', undefined, undefined, on('2027-01-01'))).toEqual({ from: '2026-12-28', to: '2027-01-03' });
  });

  it('keeps today and overdue as they were', () => {
    expect(dueRange('today', undefined, undefined, on('2026-12-25'))).toEqual({ from: '2026-12-25', to: '2026-12-25' });
    expect(dueRange('overdue', undefined, undefined, on('2026-12-25'))).toEqual({ to: '2026-12-24' });
  });
});
