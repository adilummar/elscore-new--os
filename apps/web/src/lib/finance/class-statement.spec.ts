import { quickRanges, rangeProblem, statementPdfHref, summaryText } from './class-statement';

describe('class statement', () => {
  it('offers this month, last month and all classes, also in January', () => {
    expect(quickRanges('2026-12-28')).toEqual([
      { label: 'This month', from: '2026-12-01', to: '2026-12-28' },
      { label: 'Last month', from: '2026-11-01', to: '2026-11-30' },
      { label: 'All classes', from: '', to: '2026-12-28' },
    ]);
    expect(quickRanges('2027-01-03')[1]).toMatchObject({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('checks the dates and leaves out an empty first day', () => {
    expect(rangeProblem({ from: '2026-12-10', to: '2026-12-01' })).toMatch('first day');
    expect(rangeProblem({ from: '', to: '' })).toMatch('last day');
    expect(rangeProblem({ from: '', to: '2026-12-01' })).toBeNull();
    expect(statementPdfHref('s 1', { from: '', to: '2026-12-01' })).toBe('/web-api/finance/student-accounts/s%201/class-statement/pdf?to=2026-12-01');
  });

  it('says how many classes are on it and how many still wait', () => {
    expect(summaryText({ classes: 1, totalMinutes: 60, waiting: 0 })).toBe('1 class, 1 h.');
    expect(summaryText({ classes: 12, totalMinutes: 750, waiting: 2 })).toBe('12 classes, 12 h 30 min. 2 more not included: they wait for the Mentor to verify.');
    expect(summaryText({ classes: 0, totalMinutes: 0, waiting: 0 })).toBe('No verified classes in these dates.');
  });
});
