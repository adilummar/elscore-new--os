import { agreedHours, agreedHoursProblem, agreedText, monthlyMinutes } from './subject-schedule';

const subject = (frequency: 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY', minutes: number[], occurrences?: string[]) => ({
  subjectName: 'Economics',
  frequency,
  sessions: minutes.map((m) => ({ day: 'Saturday' as const, durationMinutes: m, ...(occurrences ? { occurrences: occurrences as never } : {}) })),
});
const line = (monthlyHours: unknown, hoursPeriod?: string) => ({ monthlyHours, hoursPeriod });

describe('The hours agreed with the parent', () => {
  it('reads back exactly as agreed: 4 a week is stored as 16 a month', () => {
    expect(agreedText(agreedHours([line('16', 'WEEKLY')])!)).toBe('4 hours per week');
    expect(agreedText(agreedHours([line('16', 'BIWEEKLY')])!)).toBe('8 hours per two-week cycle');
    expect(agreedText(agreedHours([line('4', 'MONTHLY')])!)).toBe('4 hours per month');
    expect(agreedHours([line(6, 'WEEKLY')])).toEqual({ minutes: 90, period: 'WEEKLY' });
  });

  it('reads a line from before periods were stored as per month', () => {
    expect(agreedHours([line(12)])).toEqual({ minutes: 720, period: 'MONTHLY' });
  });

  it('adds up several lines of one subject, and reads them as a month when their periods differ', () => {
    expect(agreedHours([line(8, 'WEEKLY'), line(4, 'WEEKLY')])).toEqual({ minutes: 180, period: 'WEEKLY' });
    expect(agreedHours([line(8, 'WEEKLY'), line(4, 'MONTHLY')])).toEqual({ minutes: 720, period: 'MONTHLY' });
  });

  it('is nothing when no hours are set', () => {
    for (const lines of [[], [line(null)], [line(0, 'WEEKLY')]]) expect(agreedHours(lines)).toBeNull();
  });
});

describe('A schedule never gives more than the parent pays for', () => {
  const perMonth = { minutes: 240, period: 'MONTHLY' as const };
  const perWeek = { minutes: 240, period: 'WEEKLY' as const };

  it('counts weekly times four, bi-weekly times two and monthly as it is', () => {
    expect(monthlyMinutes(subject('WEEKLY', [120]))).toBe(480);
    expect(monthlyMinutes(subject('BIWEEKLY', [60]))).toBe(120);
    expect(monthlyMinutes(subject('MONTHLY', [60], ['FIRST', 'THIRD']))).toBe(120);
  });

  it('refuses 2 hours every Saturday against 4 hours a month, and says both sides', () => {
    expect(agreedHoursProblem(subject('WEEKLY', [120]), perMonth)).toBe('Economics: the parent pays for 4 hours per month, but this schedule gives 8 hours per month (2 hours per week). Shorten the classes, or agree more hours with the parent first.');
  });

  it('accepts 4 hours a week for a parent who pays for 4 hours a week, and refuses 5', () => {
    expect(agreedHoursProblem(subject('WEEKLY', [120, 120]), perWeek)).toBeNull();
    expect(agreedHoursProblem(subject('WEEKLY', [150, 150]), perWeek)).toContain('the parent pays for 4 hours per week, but this schedule gives 5 hours per week. Shorten');
  });

  it('holds a two-week or monthly schedule to weekly hours as well', () => {
    expect(agreedHoursProblem(subject('BIWEEKLY', [240, 240]), perWeek)).toBeNull();
    expect(agreedHoursProblem(subject('BIWEEKLY', [240, 240, 60]), perWeek)).not.toBeNull();
    expect(agreedHoursProblem(subject('MONTHLY', [240], ['EVERY']), perWeek)).toBeNull();
  });

  it('refuses a subject with no agreed hours', () => {
    expect(agreedHoursProblem(subject('WEEKLY', [60]), null)).toBe('Economics has no agreed hours. Set the hours the parent pays for before scheduling its classes.');
  });
});
