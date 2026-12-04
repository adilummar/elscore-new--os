import { LedgerDirection, Prisma } from '@prisma/client';

export interface ParsedStatementLine {
  rowNumber: number;
  lineDate: string; // yyyy-mm-dd
  description: string;
  reference?: string;
  direction: LedgerDirection;
  amount: string; // positive, 2 decimals
}

export interface CsvParseResult {
  lines: ParsedStatementLine[];
  errors: Array<{ row: number; message: string }>;
}

interface CsvRow {
  /** 1-based line in the file where the row starts (so errors point at the right line). */
  line: number;
  cells: string[];
}

/**
 * Reads CSV text into rows. Quoted fields may contain commas, "" escapes and line breaks.
 * Blank rows are skipped but still counted, so line numbers match the file.
 */
function readCsv(text: string): CsvRow[] {
  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let cur = '';
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  let touched = false; // row has any content

  const endRow = () => {
    cells.push(cur.trim());
    if (touched && cells.some((c) => c.length > 0)) rows.push({ line: rowLine, cells });
    cells = [];
    cur = '';
    touched = false;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else {
        if (ch === '\n') line++;
        cur += ch;
      }
      continue;
    }
    if (ch === '"') {
      if (!touched) rowLine = line;
      quoted = true;
      touched = true;
    } else if (ch === ',') {
      if (!touched) rowLine = line;
      touched = true;
      cells.push(cur.trim());
      cur = '';
    } else if (ch === '\r') {
      // part of a CR+LF pair; the LF ends the row
    } else if (ch === '\n') {
      endRow();
      line++;
      rowLine = line;
    } else {
      if (!touched && ch.trim() !== '') rowLine = line;
      if (ch.trim() !== '' || cur !== '') touched = true;
      cur += ch;
    }
  }
  endRow();
  return rows;
}

/** Accepts yyyy-mm-dd, dd/mm/yyyy and dd-mm-yyyy (day first, as bank exports in UAE/India use). */
export function parseStatementDate(raw: string): string | null {
  const s = raw.trim();
  let y: number, m: number, d: number;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s))) [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/** "1,250.50" -> 1250.50; "(40.00)" -> -40; "" -> null. */
function parseNumber(raw: string | undefined): Prisma.Decimal | null {
  if (raw === undefined) return null;
  let s = raw.replace(/[\s,]/g, '');
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const value = new Prisma.Decimal(s);
  return negative ? value.neg() : value;
}

const HEADERS = {
  date: ['date', 'transaction date', 'txn date', 'value date', 'posting date'],
  description: ['description', 'narration', 'details', 'particulars', 'transaction details'],
  reference: ['reference', 'ref', 'ref no', 'cheque no', 'transaction reference', 'reference number'],
  debit: ['debit', 'withdrawal', 'withdrawals', 'money out', 'paid out'],
  credit: ['credit', 'deposit', 'deposits', 'money in', 'paid in'],
  amount: ['amount'],
};

function findColumn(header: string[], names: string[]): number {
  return header.findIndex((h) => names.includes(h.toLowerCase().trim()));
}

/**
 * Reads a bank statement export. Needs a header row with a date column and either
 * Debit + Credit columns or one signed Amount column (negative = money out).
 * Rows that cannot be read are reported, never guessed.
 */
export function parseStatementCsv(text: string): CsvParseResult {
  const rows = readCsv(text.replace(/^\uFEFF/, ''));
  const result: CsvParseResult = { lines: [], errors: [] };
  if (rows.length < 2) {
    result.errors.push({ row: rows[0]?.line ?? 1, message: 'File needs a header row and at least one transaction' });
    return result;
  }

  const header = rows[0].cells;
  const col = {
    date: findColumn(header, HEADERS.date),
    description: findColumn(header, HEADERS.description),
    reference: findColumn(header, HEADERS.reference),
    debit: findColumn(header, HEADERS.debit),
    credit: findColumn(header, HEADERS.credit),
    amount: findColumn(header, HEADERS.amount),
  };
  if (col.date < 0 || (col.amount < 0 && (col.debit < 0 || col.credit < 0))) {
    result.errors.push({
      row: rows[0].line,
      message: 'Header must include a Date column and either Debit and Credit columns or an Amount column',
    });
    return result;
  }

  for (let i = 1; i < rows.length; i++) {
    const rowNumber = rows[i].line; // line number in the file
    const cells = rows[i].cells;
    const lineDate = parseStatementDate(cells[col.date] ?? '');
    if (!lineDate) {
      result.errors.push({ row: rowNumber, message: `Unreadable date "${cells[col.date] ?? ''}"` });
      continue;
    }

    let signed: Prisma.Decimal | null;
    if (col.amount >= 0) {
      signed = parseNumber(cells[col.amount]);
    } else {
      const debit = parseNumber(cells[col.debit]);
      const credit = parseNumber(cells[col.credit]);
      if (debit && !debit.isZero() && credit && !credit.isZero()) {
        result.errors.push({ row: rowNumber, message: 'Row has both a debit and a credit' });
        continue;
      }
      signed = credit && !credit.isZero() ? credit.abs() : debit && !debit.isZero() ? debit.abs().neg() : null;
    }
    if (!signed || signed.isZero()) {
      result.errors.push({ row: rowNumber, message: 'Row has no amount' });
      continue;
    }
    if (signed.decimalPlaces() > 2) {
      result.errors.push({ row: rowNumber, message: 'Amount has more than 2 decimals' });
      continue;
    }

    result.lines.push({
      rowNumber,
      lineDate,
      description: (col.description >= 0 ? cells[col.description] : '') || '(no description)',
      reference: col.reference >= 0 && cells[col.reference] ? cells[col.reference] : undefined,
      direction: signed.isNegative() ? LedgerDirection.MONEY_OUT : LedgerDirection.MONEY_IN,
      amount: signed.abs().toFixed(2),
    });
  }
  return result;
}

export interface ReconciliationInput {
  statementClosing: Prisma.Decimal;
  /** Ledger balance of the account as of the period end. */
  systemBalance: Prisma.Decimal;
  /** Net (in - out) of ledger entries up to period end that the bank has not shown yet. */
  unmatchedSystemNet: Prisma.Decimal;
  /** Net (in - out) of statement lines with no ledger entry. */
  unmatchedLinesNet: Prisma.Decimal;
}

/**
 * Standard bank reconciliation:
 *   bank balance = system balance - items only in the system + items only on the statement.
 * A zero difference means every gap between the two balances is explained by a listed item.
 */
export function computeReconciliation(i: ReconciliationInput) {
  const expectedBankBalance = i.systemBalance.sub(i.unmatchedSystemNet).add(i.unmatchedLinesNet);
  const difference = i.statementClosing.sub(expectedBankBalance);
  return { expectedBankBalance, difference };
}

export interface CandidateEntry {
  id: string;
  entryDate: Date;
  bankReference: string | null;
  description: string;
}

/** Higher is better. Reference match dominates; closer dates break ties. */
export function scoreCandidate(
  line: { lineDate: Date; reference: string | null; description: string },
  entry: CandidateEntry,
): number {
  let score = 0;
  const ref = line.reference?.trim().toLowerCase();
  const entryRef = entry.bankReference?.trim().toLowerCase();
  if (ref && entryRef) {
    if (ref === entryRef) score += 100;
    else if (ref.includes(entryRef) || entryRef.includes(ref)) score += 60;
  }
  const days = Math.abs(line.lineDate.getTime() - entry.entryDate.getTime()) / 86_400_000;
  score += Math.max(0, 20 - days * 4);
  return Math.round(score * 10) / 10;
}
