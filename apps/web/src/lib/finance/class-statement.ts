export interface StatementSummary {
  classes: number;
  totalMinutes: number;
  /** Classes held in these dates that the Mentor has not verified yet. They are not on the statement. */
  waiting: number;
}

export interface StatementRange {
  from: string;
  to: string;
}

const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);

/** The quick choices, from today's UAE date. "All classes" has no first day. */
export function quickRanges(today: string): Array<{ label: string } & StatementRange> {
  const [y, m] = today.split('-').map(Number);
  const prev = m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 };
  return [
    { label: 'This month', from: `${today.slice(0, 7)}-01`, to: today },
    { label: 'Last month', from: `${prev.y}-${String(prev.m).padStart(2, '0')}-01`, to: lastDay(prev.y, prev.m) },
    { label: 'All classes', from: '', to: today },
  ];
}

export const rangeProblem = (r: StatementRange): string | null =>
  !r.to ? 'Choose the last day.' : r.from && r.from > r.to ? 'The first day must be before the last day.' : null;

export function statementQuery(r: StatementRange): string {
  const q = new URLSearchParams();
  if (r.from) q.set('from', r.from);
  if (r.to) q.set('to', r.to);
  return q.toString();
}

export const statementPdfHref = (studentId: string, r: StatementRange) =>
  `/web-api/finance/student-accounts/${encodeURIComponent(studentId)}/class-statement/pdf?${statementQuery(r)}`;

function lengthText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h} h` : '', m || !h ? `${m} min` : ''].filter(Boolean).join(' ');
}

/** "12 classes, 14 h 30 min." and, when some are left out, how many still wait for the Mentor. */
export function summaryText(s: StatementSummary): string {
  const total = s.classes === 0 ? 'No verified classes in these dates.' : `${s.classes} ${s.classes === 1 ? 'class' : 'classes'}, ${lengthText(s.totalMinutes)}.`;
  if (s.waiting === 0) return total;
  return `${total} ${s.waiting} more not included: ${s.waiting === 1 ? 'it waits' : 'they wait'} for the Mentor to verify.`;
}
