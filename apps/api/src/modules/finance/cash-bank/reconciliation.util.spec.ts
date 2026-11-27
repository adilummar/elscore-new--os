import { Prisma } from '@prisma/client';

import { computeReconciliation, parseStatementCsv, parseStatementDate, scoreCandidate } from './reconciliation.util';

describe('parseStatementCsv', () => {
  it('reads Debit/Credit columns, day-first dates, quoted commas and thousands separators', () => {
    const csv = [
      'Date,Description,Reference,Debit,Credit',
      '05/11/2026,"Fee, monthly",FEE-1,15.00,',
      '2026-11-06,Parent payment,TXN-9,,"1,250.50"',
    ].join('\n');
    const { lines, errors } = parseStatementCsv(csv);
    expect(errors).toEqual([]);
    expect(lines).toEqual([
      { rowNumber: 2, lineDate: '2026-11-05', description: 'Fee, monthly', reference: 'FEE-1', direction: 'MONEY_OUT', amount: '15.00' },
      { rowNumber: 3, lineDate: '2026-11-06', description: 'Parent payment', reference: 'TXN-9', direction: 'MONEY_IN', amount: '1250.50' },
    ]);
  });

  it('reads a single signed Amount column (negative or bracketed = money out)', () => {
    const { lines } = parseStatementCsv('Transaction Date,Narration,Amount\n01-11-2026,A,100\n02-11-2026,B,-40.5\n03-11-2026,C,(7.00)');
    expect(lines.map((l) => [l.direction, l.amount])).toEqual([
      ['MONEY_IN', '100.00'],
      ['MONEY_OUT', '40.50'],
      ['MONEY_OUT', '7.00'],
    ]);
  });

  it('reports bad rows instead of guessing, and keeps the good ones', () => {
    const { lines, errors } = parseStatementCsv(
      'Date,Description,Debit,Credit\n31/02/2026,Impossible date,1,\n05/11/2026,Both,5,5\n06/11/2026,Empty,,\n07/11/2026,Fine,,9.99\n08/11/2026,Too precise,,1.234',
    );
    expect(lines).toHaveLength(1);
    // Row numbers are lines in the file (header is line 1), so they match what a spreadsheet shows.
    expect(errors.map((e) => e.row)).toEqual([2, 3, 4, 6]);
  });

  it('keeps a quoted description with a line break in one row and numbers later rows by file line', () => {
    const csv = `Date,Description,Debit,Credit
05/11/2026,"Fee
for October",15.00,
31/02/2026,Bad date,1,
07/11/2026,After,,9.99`;
    const { lines, errors } = parseStatementCsv(csv);
    expect(lines.map((l) => [l.rowNumber, l.description])).toEqual([
      [2, 'Fee\nfor October'],
      [5, 'After'],
    ]);
    expect(errors).toEqual([{ row: 4, message: 'Unreadable date "31/02/2026"' }]);
  });

  it('rejects files without a usable header', () => {
    expect(parseStatementCsv('foo,bar\n1,2').errors[0].message).toMatch(/Header/);
    expect(parseStatementCsv('Date,Description').errors[0].message).toMatch(/at least one/);
  });
});

describe('parseStatementDate', () => {
  it('accepts real dates only', () => {
    expect(parseStatementDate('29/02/2028')).toBe('2028-02-29');
    expect(parseStatementDate('29/02/2027')).toBeNull();
    expect(parseStatementDate('13/13/2026')).toBeNull();
    expect(parseStatementDate('not a date')).toBeNull();
  });
});

describe('computeReconciliation', () => {
  const d = (v: string) => new Prisma.Decimal(v);

  it('is zero when every gap is a listed item', () => {
    // system 1365 includes a 120 cheque the bank has not cleared; bank shows 1485
    const r = computeReconciliation({ statementClosing: d('1485'), systemBalance: d('1365'), unmatchedSystemNet: d('-120'), unmatchedLinesNet: d('0') });
    expect(r.expectedBankBalance.toFixed(2)).toBe('1485.00');
    expect(r.difference.isZero()).toBe(true);
  });

  it('shows the unexplained amount when something does not add up', () => {
    const r = computeReconciliation({ statementClosing: d('1400'), systemBalance: d('1500'), unmatchedSystemNet: d('0'), unmatchedLinesNet: d('0') });
    expect(r.difference.toFixed(2)).toBe('-100.00');
  });
});

describe('scoreCandidate', () => {
  const line = { lineDate: new Date('2026-11-04'), reference: 'TXN-1', description: 'x' };
  const entry = (ref: string | null, day: string) => ({ id: 'e', entryDate: new Date(day), bankReference: ref, description: 'y' });

  it('ranks an exact reference above a close date alone', () => {
    expect(scoreCandidate(line, entry('txn-1', '2026-11-04'))).toBeGreaterThan(scoreCandidate(line, entry(null, '2026-11-04')));
  });

  it('prefers the nearer date when references tie', () => {
    expect(scoreCandidate(line, entry(null, '2026-11-03'))).toBeGreaterThan(scoreCandidate(line, entry(null, '2026-11-09')));
  });
});
