import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

import { fmtDate, fmtDateTime, fmtIstDate } from './time';

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));

/** One date format in the whole app: "5 Dec 2026" (owner decision 2026-12-30). */
describe('date format', () => {
  it('is the same in every shared formatter', () => {
    const at = '2026-12-05T08:00:00Z';
    expect(fmtDate(at)).toBe('5 Dec 2026');
    expect(fmtIstDate(at)).toBe('5 Dec 2026');
    expect(fmtDateTime(at)).toMatch(/^5 Dec 2026, /);
    expect(fmtDate(null)).toBe('-');
  });

  it('never follows the settings of the computer', () => {
    const own = files(join(__dirname, '..')).filter(
      (f) => /\.tsx?$/.test(f) && !f.includes('.spec.') && /toLocaleDateString\((\)|undefined)/.test(readFileSync(f, 'utf8')),
    );
    expect(own).toEqual([]);
  });
});
