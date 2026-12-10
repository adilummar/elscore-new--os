# Borrowing & Lending (kadam)

Branch: `feature/finance-borrowing-lending` (from `integration/staging-mentoring-finance-sales` at 7c8fd17).

## Why

The company sometimes borrows money from, or lends money to, people or companies. Until now the only way to record it was a free-text direct entry on an account. That was not counted as income, but nothing recorded that the money was owed, how much was left, or when it was due, and a repayment looked like money that simply disappeared.

Borrowed money is **not income** and repaying it is **not an expense**:

| Event | Account balance | What it is |
| --- | --- | --- |
| We borrow 5,000 | +5,000 (money in) | "We owe" +5,000 (a liability) |
| We pay back 2,000 | -2,000 (money out) | "We owe" -2,000 |
| We lend 1,000 | -1,000 (money out) | "Owed to us" +1,000 (an asset) |
| They pay back 1,000 | +1,000 (money in) | "Owed to us" -1,000 |

Income, expenses and profit never change.

## Owner decisions (2026-12-10)

1. No interest anywhere: the company takes no bank loans. No interest fields, no interest expense or income.
2. No CEO approval. No approval step at all.
3. Finance Manager and Finance Executive can both record, repay and reverse.
4. The other party is free text for now (not linked to employees, students or suppliers). Staff money stays in Salary advances.
5. Money already borrowed or lent before go-live can be entered as an opening balance.

## What was built

### Database (migration `20261210100000_finance_borrowing`)

- `borrowings`: direction (BORROWED / LENT), other party (text), contact, amount, currency, start date, optional expected return date, opening balance flag, notes, status (OPEN / SETTLED / CANCELLED), idempotency key.
- `borrowing_movements`: START (money changing hands at the beginning) and REPAYMENT rows, each with its account and ledger entry. Status POSTED / REVERSED with who, when and why.
- New ledger source `BORROWING`; ledger categories `BORROWED`, `BORROWING_REPAID`, `LENT`, `LENDING_RECEIVED_BACK`.
- Sequence `BRW`.
- Database rules (triggers and checks), so a bug cannot break them:
  - borrowings and movements cannot be deleted;
  - the terms (amount, currency, direction, party, start date, opening flag) cannot be edited; only status, expected return date, contact, notes and proof can change;
  - a movement can only go POSTED -> REVERSED, with a reason;
  - one START per borrowing, and it must equal the borrowing amount;
  - a repayment can never be more than what is still owed (the borrowing row is locked while checking);
  - the start cannot be reversed while repayments are still posted;
  - an opening balance START has no account; every other movement has an account and a ledger entry.

### API (`apps/api/src/modules/finance/borrowing/`)

| Method | Path | Permission |
| --- | --- | --- |
| GET | `/finance/borrowings?direction&status&search` | `finance.borrowing.read` |
| GET | `/finance/borrowings/summary` | `finance.borrowing.read` |
| GET | `/finance/borrowings/:id` | `finance.borrowing.read` |
| POST | `/finance/borrowings` | `finance.borrowing.manage` |
| POST | `/finance/borrowings/:id/repayments` | `finance.borrowing.manage` |
| POST | `/finance/borrowings/:id/movements/:movementId/reverse` | `finance.borrowing.manage` |
| PATCH | `/finance/borrowings/:id` (expected return date, contact, notes only) | `finance.borrowing.manage` |

Behaviour:
- Recording posts the start through `LedgerService.postInTx` in the same transaction (BORROWED = money in, LENT = money out). Opening balances post nothing.
- Repayments post the opposite way and settle the record when nothing is left.
- Reversing a repayment reverses its ledger entry and reopens a settled record. Reversing the start (only after its repayments) reverses its ledger entry, if any, and cancels the record.
- The account must be active and in the same currency. Dates cannot be in the future; repayments cannot be before the start. Closed reconciliation periods are respected (postings move to the first open day, as with salary advances).
- Every action writes an audit record.
- The same form key never records twice.

### Reports

`GET /finance/reports/overview` gets a `borrowing` block (null when a department filter is set): borrowed received, repaid, lent paid out, received back, opening balances, and what is owed now on each side. Income, expenses and the result are unchanged. Shown on Finance > Reports > Cash.

### Screens

Finance > **Borrowing & lending**:
- "We owe" and "Owed to us" totals per currency, with overdue counts and amounts.
- List filtered by direction and status (Open, Settled, Cancelled, All), with search by name.
- Record form: we borrowed / we lent, money moved now / already owed before (opening balance), party, contact, amount, currency, date, account, method, reference, expected return date, notes.
- Detail page: amount, paid back, still owed, details, and the full history with reversals.
- Record a repayment, reverse a movement (with reason), and edit details (expected date, contact, notes).

### Permissions

`finance.borrowing.read` and `finance.borrowing.manage`, granted in `seed.ts` to Finance Manager and Finance Executive; CEO gets all permissions. Existing databases only get them when the seed is re-run or the permission rows are inserted (as was done for staging before); both need the owner's approval.

## Tests

- `borrowing.integration.spec.ts` (real Postgres, runs when `FINANCE_IT_DATABASE_URL` is set): borrow and repay in parts, lend and receive back, overpayment blocked in service and database, concurrent repayments, idempotency, opening balance, reversal reopens, start reversal order and cancel, currency/closed/date checks, database immutability, overdue summary, reports keep borrowing out of income/expenses/result.
- `cash-bank.permissions.spec.ts`: borrowing endpoints declare the right permissions and those permissions exist in the seed.

## Not done yet / later

- Uploading proof (the `evidenceRef` column and API field exist; the form has no upload yet).
- Linking the other party to employees, students or suppliers.
- Borrowing rows in the Finance Home transaction list.
- Reminders before an expected return date.
