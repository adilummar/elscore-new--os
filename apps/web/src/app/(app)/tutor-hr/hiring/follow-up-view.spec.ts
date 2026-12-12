import { followUpDue, personName, quickTimes } from './follow-up-view';

describe('follow-up view helpers', () => {
  const now = new Date('2026-12-20T08:00:00Z'); // 12:00 PM in Dubai
  it('places a follow-up as overdue, today (UAE) or upcoming', () => {
    expect(followUpDue({ status: 'SCHEDULED', scheduledAt: '2026-12-20T07:00:00Z' }, now)).toBe('OVERDUE');
    expect(followUpDue({ status: 'SCHEDULED', scheduledAt: '2026-12-20T19:30:00Z' }, now)).toBe('TODAY'); // 11:30 PM Dubai
    expect(followUpDue({ status: 'SCHEDULED', scheduledAt: '2026-12-20T20:30:00Z' }, now)).toBe('UPCOMING'); // 12:30 AM next day
    expect(followUpDue({ status: 'COMPLETED', scheduledAt: '2026-12-19T07:00:00Z' }, now)).toBe('COMPLETED');
  });
  it('offers quick times in the future', () => {
    const q = quickTimes(new Date(2026, 11, 20, 9, 7));
    expect(q.map((x) => x.label)).toEqual(['In 1 hour', 'This evening', 'Tomorrow 10 AM', 'In 3 days', 'Next week']);
    expect(q[0].value).toBe('2026-12-20T10:10');
    expect(q[2].value).toBe('2026-12-21T10:00');
    expect(quickTimes(new Date(2026, 11, 20, 19, 0)).map((x) => x.label)).not.toContain('This evening');
  });
  it('names a person by name, else email', () => {
    expect(personName({ email: 'a@x', employee: { firstName: 'Asha', lastName: 'Rao' } })).toBe('Asha Rao');
    expect(personName({ email: 'a@x', employee: null })).toBe('a@x');
  });
});
