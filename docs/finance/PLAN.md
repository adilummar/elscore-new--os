# Finance Module — Plan and Handoff

Source requirements (text extracted from the 10 client docs): `docs/finance/source/`.
Repo rules to respect: `12_AGENT_RULES.md` (audit, transactions, idempotency, no silent deletes, no mutable totals as only truth).

## Core idea
Sales/Academics create bills. Finance does NOT create them. Sales/Academics submit payment proof; Finance verifies; only verified money counts.

- Money in: Bill -> PaymentSubmission -> Finance verification -> Collection -> Receipt -> recalculated balance/status.
- Money out: Expense / Tutor payment / Payroll / Refund -> payment from a chosen cash or bank account.
- Cash & Bank = one append-only ledger. Balances are calculated, never typed.
- Corrections = reversal/adjustment with audit trail. Never edit or delete verified records.
- Receivables, Student Accounts, Dashboard, Reports = read-only views over those records.

## Existing code (as of 2026-11-27)
- API: `apps/api/src/modules/finance` (invoice + payment services/controllers, ~680 lines). Cash-only, AED-only, Finance creates invoices and records payments directly (conflicts with docs).
- Schema: `Invoice`, `InvoiceLineItem`, `Installment`, `Payment`, `Receipt`, `Refund`, `FinanceSetting` in `apps/api/prisma/schema.prisma`.
- Reusable: `TutorClassRecord` (verified hours, `isPayrollReady`), `TutorRate`, `TutorSalarySlab`, audit module, `IdGeneratorService.nextIdInTx`, RBAC permissions seeded in `apps/api/prisma/seed.ts` (roles FINANCE_HEAD, FINANCE_MANAGER, FINANCE_EXECUTIVE exist).
- Missing: accounts, ledger, expenses, payroll, exchange rates, student hour ledger, all finance web pages.

## Decisions (agreed with user)
1. Convert existing Invoice/Payment into the Bill + submission + collection design. Check for real data before migrating.
2. AED and INR from day one. One currency per account and per bill. Exchange rates entered by Finance Manager with a date; used only for consolidated reports and cross-currency transfers.
3. Start clean: opening balances per account, import only currently unpaid bills. No old paid history.
4. Tutor Payments reuses `TutorRate` and salary slabs. Re-check against saved pay-slab and tutor-hiring decisions before Phase 5.
5. Payroll: lighter first version, last in order. Runs, advances and recovery, partial payments, payslips. HR owns salary terms; Finance reads only.
6. Doc gaps: split bill status (Submitted/Cancelled) from calculated payment status (Unpaid/Partially Paid/Paid/Overdue). Expenses verify then pay; extra approval only above a Finance Manager limit. Keep refund flow (request/approve/execute) and link it to the ledger and receipts later. Missing doc sections 8/9 treated as nothing missing.

## Build order
0. Foundation: schema, permissions, currency + exchange rates, events.
1. Cash & Bank: accounts, ledger, transfers. UI shell + dashboard layout.
2. Income: bill intake, payment submission, verification queue, receipts.
3. Receivables (billed + unbilled outstanding, follow-ups) and Student Accounts (hour ledger, alerts).
4. Expenses.
5. Tutor Payments.
6. Employee Payroll.
7. Dashboard and Reports.

## UX direction
Six sidebar items: Home, Money In, Money Out, Accounts, Students, Reports. "Needs your action" inbox on Home. Verify payment in one side panel (evidence beside bill, one-click Verify/Return/Reject). Side panels, global quick-action button and search, plain-language status chips, calm neutral palette, period totals visually separate from as-of balances. Use the `ui-ux-pro-max` skill and show the user 1-2 layouts before building screens.

## Status
- [x] Docs read, architecture and plan agreed
- [x] Phase 0 foundation (2026-11-27, uncommitted): migration `20261128000000_finance_foundation` adds FinanceAccount, LedgerEntry (append-only, DB triggers block delete and edits to money columns), FundTransfer, ExchangeRate, PaymentSubmission, Collection; extends Invoice (currency, sourceDepartment, billType, billingMonth, dueDate, hoursPurchased, productName) and Receipt (collectionId). 14 new `finance.*` permissions in `seed.ts` (CEO gets all, Finance Manager and Executive get subsets), sequences FAC/LDG/TRF/SUB/COL. Verified: migration applies on a scratch DB, CHECK constraints and triggers behave, `tsc --noEmit` clean, rbac + finance specs pass (58 tests).
- [ ] Phase 0 leftovers: existing Invoice/Payment services still use the old direct-payment flow (converted in Phase 2). Sales/Academics roles do not yet have `finance.submission.create` (decide roles in Phase 2). Seed has not been re-run on the dev DB.
- [x] Phase 1a Cash & Bank API (2026-11-27, uncommitted), in `apps/api/src/modules/finance/cash-bank/`:
  - `LedgerService` (exported): `postInTx` (idempotent, active account only, takes account currency), `reverseInTx`, calculated balances. Every later module (income, expenses, payroll, tutors) must post money through it inside its own transaction.
  - `AccountService`: create/rename/close/reopen, list with balances, entries (cursor pagination), per-currency summary + consolidated view with rate and rate date, direct entries, reversal of DIRECT/ADJUSTMENT entries only.
  - `TransferService`: create -> (approve) -> confirm posts both sides + bank charge atomically; maker-checker approval at/above per-currency limits (see review nits below); cancel.
  - `ExchangeRateService`: Finance Manager enters rates; inverse pair derived.
  - Endpoints under `/finance/accounts`, `/finance/ledger`, `/finance/transfers`, `/finance/exchange-rates`. Money is sent as decimal strings.
  - Tests: 13 integration tests against real Postgres (skipped unless `FINANCE_IT_DATABASE_URL` is set; see header of `cash-bank.integration.spec.ts`) all passed, including concurrent confirm and DB trigger checks; permission contract spec runs always.
- [x] Phase 1b Reconciliation (2026-11-27, uncommitted). Migration `20261128010000_finance_reconciliation` (BankStatement, StatementLine; DB triggers: no deletes, closed statements/lines frozen). Code: `reconciliation.service.ts`, `reconciliation.controller.ts`, `reconciliation.util.ts` (CSV parser, difference calc, match scoring).
  - Flow: import (lines must add up to the statement balances; CSV preview via `statements/parse-csv`) -> suggestions (never auto-applied) -> confirm matches -> record missing item (new DIRECT entry) or flag difference or adjust (ADJUSTMENT entry, needs `finance.ledger.reverse`) -> submit (needs every line resolved AND difference 0) -> manager approves (must differ from preparer) -> period closed.
  - Difference formula: statement closing = system balance at period end - items only in system + items only on statement. Uncleared system items (e.g. cheques) carry forward as unreconciled.
  - Closing locks the period: `LedgerService.postInTx` rejects entries dated on/before the latest closed period end for that account. Reversals post today, so they are unaffected.
  - Permissions added: `finance.reconciliation.manage` (Executive + Manager), `finance.reconciliation.approve` (Manager). Sequence STM.
  - Tests: reconciliation integration spec (real Postgres, same env flag) + CSV/maths unit spec + extended permission spec. 33 finance tests pass.
- [x] Review fixes (2026-11-27, uncommitted), migration `20261128020000_finance_hardening`:
  - Ledger trigger now freezes every column except `reconciliation` and a one-way `status` POSTED->REVERSED; `collections` only allow POSTED->REVERSED; verified `payment_submissions` are frozen and submissions can't be deleted. (Collection/submission triggers are verified only by the migration applying; no integration test yet because they need a full invoice/student chain. Add one in Phase 2.)
  - `LedgerService.firstOpenDate` / `closedThrough`: reversals and confirmed transfers never land in a closed period (they take the first open day). Period checks compare whole days (a time of day used to slip past the lock).
  - Statement line is claimed atomically when matching (no orphaned MATCHED entries on concurrent matching).
  - Review nits fixed (migration `20261128030000_finance_exchange_rate_history`): approval limit is per currency (`FINANCE_TRANSFER_APPROVAL_LIMIT_AED` default 50,000, `_INR` default 1,000,000; the old single variable is gone); closing an account needs a closed final statement covering every entry, no unreconciled entries and a `remainingFundsNote` when the balance is not zero; cross-currency received amount must be within 1% of sent x rate (fees go in `chargesAmount`); exchange rates are append-only (corrections are new rows, `ratesKnownAt` on the summary reproduces an old report, DB blocks edit/delete); CSV reader handles quoted line breaks and reports file line numbers (`rowNumber` of parsed lines is now the file line); CI e2e job runs the finance integration tests against its Postgres service (written but not yet run on GitHub).
- [ ] Phase 1c: finance UI shell (Home/Accounts), after the user picks a layout direction.

## Working notes (this Windows machine)
- Fresh worktree: `pnpm install --offline --frozen-lockfile --ignore-scripts`, then in `apps/api` run `node_modules/.bin/prisma generate`.
- NEVER run `prisma format` (rewrites the CRLF schema). Edit `schema.prisma` by hand. Files are CRLF.
- No Python; use Node for scripted edits.
- Type-check: `node_modules/.bin/tsc --noEmit -p tsconfig.json` in each app.
- Branch: `claude/finance-module-planning-4a1b2b`.

## Phase 2 design (Income: bills, submissions, verification, receipts) — drafted 2026-11-27, not built
Findings from the code:
- Nothing outside `modules/finance` calls `InvoiceService`/`PaymentService`; invoices are only created through `/finance/invoices` today (permission `finance.invoice.create`, held by Finance roles). Sales/Academics creating bills is therefore NEW wiring, not a change to existing callers.
- `PaymentService.recordPayment` also writes `TargetCreditLedger` rows (sales target credit) and `reversePayment` claws them back. Target credit must move to the moment a collection is VERIFIED (not at submission) and reversals must still claw back.
- `analytics.service.ts` (CEO dashboard) sums `payment` rows with status SUCCESS for "actual collections". It must switch to `collections` (POSTED, net of reversals).
- Dev database has 0 invoices/payments/students (production counts unknown; check before migrating there).
Plan:
1. Bill = existing `Invoice` + the new nullable bill fields. Add `BillType`/`sourceDepartment` required for new bills. Keep Draft->Issued internally only for the old Finance flow; new bills are "Submitted" on creation (docs). Payment status (Unpaid/Partially Paid/Paid/Overdue) is calculated from verified collections and `dueDate`, never typed.
2. `PaymentSubmission` created by Sales/Academics (permission `finance.submission.create`), idempotent, with evidence URL; Finance Executive verifies/returns/rejects.
3. Verify = one transaction: lock bill, create `Collection`, post MONEY_IN through `LedgerService.postInTx` to the chosen account (currency must equal bill currency), recompute bill amounts/status from collections, generate `Receipt` (collectionId), write `TargetCreditLedger`, audit.
4. Collection reversal (`finance.collection.reverse`, manager): reverses the ledger entry, marks collection REVERSED, voids receipt, recomputes bill, claws back target credit.
5. Remove the old direct `recordPayment` path from the API (keep the table for history) once the new flow is live; replace analytics source.
6. Tests: real-DB integration (verify happy path, double-verify race, partial payments, overpay rejected, reversal, currency mismatch, closed-period date) + the missing collection/submission trigger tests.
Open decisions for the user: which roles may create bills (Sales Head/Counsellor, Academic Head, Mentor?), whether the old `/finance/invoices` and `/finance/payments` endpoints can be retired immediately, and what happens to submissions whose bill is edited.

## UI decision (2026-11-27)
Finance Home layout: Option A, inbox first ("Needs your action" list with one-click Review, then three summary numbers: collected this month, still owed, cash and bank). Six sidebar items: Home, Money in, Money out, Accounts, Students, Reports. Built under `apps/web/src/app/(app)/finance/`.

## Phase 1c status (2026-11-27, uncommitted)
Built under `apps/web/src/app/(app)/finance/` + `apps/web/src/lib/finance/`: layout with sub-nav (Home, Accounts), Finance entry in the main sidebar (`finance.dashboard.read` or `finance.account.read`), Home (inbox first: pending transfers and reconciliations, cash and bank totals per currency), Accounts (grouped by currency, create account), Account detail (balance, activity with "show more", record item, new transfer with cross-currency rate, approve/confirm/cancel pending transfers). New API endpoint `GET /finance/statements`.
Checked: type-check and lint clean for web and api; pages render with real data against a scratch database over HTTP (login, accounts, summary, entry, transfer all returned the expected content). NOT checked in a real browser: the modal forms and buttons (the Browser pane could not be shown). Next: reconciliation screens (statement import with CSV preview, match suggestions, submit/approve), then Phase 2.

## Phase 1d status (2026-11-27, uncommitted): reconciliation screens
Built under `apps/web/src/app/(app)/finance/`: `accounts/[id]/reconcile/new` (CSV upload with preview, unreadable rows listed, period and opening balance, closing balance worked out from the lines, "lines add up" check in whole cents), `statements/[id]` (summary tiles, per-line Match with candidate picker, Accept all suggestions, Add to books, Flag, Write off for managers, Undo, Send for review, Approve and close / Send back for a different person, closed = locked). The account page lists statements; the Home inbox links straight to a statement.
Verified over HTTP against a scratch database with the real API: parse CSV, import, suggestions, match, record missing item, submit, then every page rendered the expected text, including "You prepared this one, so someone else needs to close it". Type-check and lint clean. NOT verified in a real browser (file picker, modals, buttons); the Browser pane could not be shown.
Next: Phase 2 (needs the three role/cutover decisions).

## Phase 2a status (2026-11-28, uncommitted): Income backend
Decisions applied (user accepted the recommendations): bills created by Sales Head / Sales Counsellor (Sales) and Academic Head (Academics) only; Finance can view and cancel but not create; old `/finance/invoices` create/issue/void and `/finance/payments` record/reverse endpoints removed (reads, PDF and refund request remain); a bill edited while a submission is pending flags it (`billChanged`) and verification needs `confirmBillChange`.
Code in `apps/api/src/modules/finance/income/`: `BillService` (create, edit with reason and revision, cancel, scoped list/get with calculated payment status), `PaymentVerificationService` (submit, resubmit, queue, verify, reject, return, reverse collection), `income.util.ts` (payment status, recompute from collections, row lock), `IncomeController` (`/finance/bills`, `/finance/submissions`, `/finance/collections/:id/reverse`).
Migration `20261128040000_finance_bills_income`: `invoices.revision/cancel_reason`, `payment_submissions.bill_revision`, `target_credit_ledger.collection_id` (+ unique), one-recurring-bill-per-student/month/product partial index, INV and RCT sequences. New permissions: `finance.bill.create.sales|academics`, `read.all|sales|academics`, `update`, `cancel` (granted in seed to Finance Manager/Executive, Sales Head, Sales Counsellor, Academic Head; CEO has all). Existing databases get permissions only by re-running the seed.
Behaviour: verify = one transaction (row lock on the bill, claim submission, ledger MONEY_IN on the chosen account in the bill's currency, collection, recompute bill, receipt, sales target credit, audit). Verifier cannot be the submitter. Overpayment is impossible. Reversal voids the receipt, reverses the ledger entry, recomputes the bill and claws back credit. CEO dashboard collections now sum verified AED collections; outstanding sums live bill balances (AED only until reports convert currencies).
Tests: 13 income integration tests (real Postgres) + payment-status unit tests, incl. concurrent verify, overpayment, return/resubmit, bill-changed re-check, reversal with credit clawback, and the collection/submission database protections (closes the earlier test gap). 60 finance tests pass; tsc and eslint clean for new code.
Known limits: proof of payment is a link/reference (no file upload yet); refunds still point at the old payments table and need linking to collections; no "mine" list for submitters (they see submissions inside the bill). Next: Money in screens (verify queue, bills list/detail, create bill, submit payment).

## Phase 2b status (2026-11-28, uncommitted): Money in screens
Built under `apps/web/src/app/(app)/finance/money-in/` (+ components): bills list (search, status/department/month filters, next page), Verify payments queue (inline review per payment: verify into a same-currency account, send back or reject with a reason; "bill was edited" warning and confirm box; blocks over-payment and self-verification), bill detail (amounts, line items, payments and receipts, submit a payment, correct bill, cancel bill, reverse a payment), create bill form (student search scoped by permission, department and bill type, recurring month and hours, fee lines, discount, live total), printable receipt page. Finance nav now lists Home / Money in / Accounts per permission; Sales and Academics land on Money in; Finance Home inbox shows payments waiting to be verified. Sidebar shows Finance for anyone with bill or submission permissions.
API additions: `GET /finance/students/search` (counsellors only see students of leads assigned to them; heads and Finance see all) and the same scope enforced when creating a bill.
Verified: type-check and lint clean (web and api); 61 finance tests pass on real Postgres; end-to-end over HTTP against a scratch database with the real API (create account, student search, create bill, submit, queue and Home inbox show it, verify, bill detail shows receipt and Part paid status, receipt page, filters, account balance). NOT verified in a real browser: modals, forms, buttons, student search typing, print.
Limits: correcting a bill edits due date, discount, hours only (fee lines cannot be edited in the UI yet); proof is a link, no upload; no submitter "my payments" list beyond the bill page.
Next: Receivables and Student Accounts.

## Phase 3 status (2026-11-28, uncommitted): Receivables and Student Accounts
Backend `apps/api/src/modules/finance/receivables/`: `ReceivablesService` (billed outstanding from live bills with a balance; unbilled outstanding recorded separately with reason, department, date, optional assignee; append-only follow-up log of assignments and contacts; scope: `finance.receivable.read` sees all, `finance.receivable.work` sees only items currently assigned to them; assign to a person (notification) or department (notifies the people who hold that department's `finance.bill.read.*`)), `StudentAccountsService` (hours bought = hours on non-cancelled bills; hours used = VERIFIED class records where the student was PRESENT or LATE, using worked minutes; zero/negative/missing-bill states; hour exceptions capped at the uncovered excess; alerts sent once per state change to users holding `finance.hours-alert.receive`), `DirectoryService`. Migration `20261128050000_finance_receivables_hours` (unbilled_outstanding, collection_follow_ups, hour_exceptions, student_hours_alert_state; DB checks and append-only triggers; UBO sequence). 8 new permissions in the seed: finance.receivable.read|work|assign|unbilled, finance.student-account.read, finance.hours-exception.create, finance.hours-alert.receive|run.
Screens `apps/web/src/app/(app)/finance/receivables/*` and `students/*`: receivables list (tiles, kind tabs, filters, pages), detail with history and Log a contact / Assign / Close, add unbilled amount, students list (worst hour balance first, filters, "Check all for alerts"), student account (hours bar and explanation, bills and receipts, unbilled, exceptions, "Not chargeable"). Nav gets Receivables and Students per permission.
Decisions I made (change if wrong): absent and excused classes do not use hours; only verified classes count; mentor alerts are not sent because this codebase has no mentor-to-student link (Mentors get `finance.receivable.work` only); alerts fire when a student's account is opened or when someone runs "Check all", not on a nightly job (add a scheduler job later); "Bill Created" is not a separate state because a new bill raises the hours bought and the student simply returns to a positive balance.
Verified: 76 finance tests + 15 receivables tests pass on real Postgres (134 across finance, rbac and analytics); end-to-end over HTTP with the real API on a scratch database (overdue bill, assign, contact, unbilled amount, hours going over, alerts sent once, exception clears the warning). Not verified in a real browser.
Limits: lists load all matches then page in memory (fine for hundreds, revisit for thousands); the Home inbox does not yet show overdue receivables.
Next: Expenses, Tutor Payments, Payroll, then Dashboard and Reports.
