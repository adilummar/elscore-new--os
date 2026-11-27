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
- [ ] Next: Phase 1 — Cash & Bank API (accounts, ledger posting service with idempotency, balance calculation, transfers, exchange rates) then the finance UI shell.

## Working notes (this Windows machine)
- Fresh worktree: `pnpm install --offline --frozen-lockfile --ignore-scripts`, then in `apps/api` run `node_modules/.bin/prisma generate`.
- NEVER run `prisma format` (rewrites the CRLF schema). Edit `schema.prisma` by hand. Files are CRLF.
- No Python; use Node for scripted edits.
- Type-check: `node_modules/.bin/tsc --noEmit -p tsconfig.json` in each app.
- Branch: `claude/finance-module-planning-4a1b2b`.
