import { aed, isMonth, monthLabel, monthOptions, percent, targetText, teamCsv, type TeamRow } from './sales-report';

const row = (over: Partial<TeamRow> = {}): TeamRow => ({
  id: 'a', name: 'Asha', leads: 3, demosDone: 2, demosMissed: 0, demosCancelled: 0, quoted: 1, enrolled: 1, collected: 600, collectedBefore: 0, openLeads: 4, overdue: 1, target: null, ...over,
});

describe('Sales report', () => {
  it('offers twelve months by the UAE day, newest first, and keeps an older one that is open', () => {
    // 31 December 21:00 UTC is already January in the UAE.
    const months = monthOptions(undefined, new Date('2026-12-31T21:00:00Z'));
    expect(months).toHaveLength(12);
    expect([months[0], months[1], months[11]]).toEqual(['2027-01', '2026-12', '2026-02']);
    expect(monthOptions('2025-03', new Date('2026-12-10T00:00:00Z')).at(-1)).toBe('2025-03');
    expect(monthLabel('2026-12')).toBe('December 2026');
    expect([isMonth('2026-12'), isMonth('2026-13'), isMonth(undefined)]).toEqual([true, false, false]);
  });

  it('writes money and shares without making up a figure', () => {
    expect([aed(1200), aed(1200.5), aed(-20)]).toEqual(['AED 1,200', 'AED 1,200.50', '-AED 20']);
    expect([percent(1, 3), percent(0, 0)]).toEqual(['33%', '-']);
  });

  it('reads both kinds of target', () => {
    expect(targetText(row())).toEqual({ target: 'Not set', reached: '-' });
    expect(targetText(row({ target: { type: 'REVENUE_AED', value: 1200, progress: 0 } }))).toEqual({ target: 'AED 1,200', reached: '50%' });
    expect(targetText(row({ collectedInr: 5000, target: { type: 'REVENUE_AED', value: 1200, valueInr: 20000, progress: 0 } }))).toEqual({ target: 'AED 1,200, INR 20,000', reached: 'AED 50%, INR 25%' });
    expect(targetText(row({ collectedInr: 5000, target: { type: 'REVENUE_AED', value: 0, valueInr: 20000, progress: 0 } }))).toEqual({ target: 'INR 20,000', reached: '25%' });
    expect(targetText(row({ target: { type: 'CONVERSION_PERCENTAGE', value: 20, progress: 0.75 } }))).toEqual({ target: '20% of leads', reached: '75%' });
  });

  it('downloads names as text, never as a formula', () => {
    const lines = teamCsv({ rows: [row({ name: '=HYPERLINK("x")' }), row({ name: 'Khan, Noor' }), row({ collected: -20 })] }).split('\r\n');
    expect(lines).toHaveLength(4);
    expect(lines[1]).toMatch(/^"'=HYPERLINK\(""x""\)",3,2/);
    expect(lines[2]).toMatch(/^"Khan, Noor",/);
    expect(lines[3]).toContain(',-20,');
    expect(lines[3]).toContain(',Not set,-,');
  });
});
