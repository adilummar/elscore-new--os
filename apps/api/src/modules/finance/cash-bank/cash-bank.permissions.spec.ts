import { readFileSync } from 'fs';
import { join } from 'path';

import { PERMISSIONS_KEY } from '../../../common/rbac/require-permissions.decorator';
import { BorrowingController } from '../borrowing/borrowing.controller';
import { FinanceDocumentsController } from '../documents/finance-documents.controller';
import { ExpenseController } from '../expenses/expense.controller';
import { IncomeController } from '../income/income.controller';
import { ReceiptsController } from '../income/receipts.controller';
import { PayrollController } from '../payroll/payroll.controller';
import { ReceivablesController } from '../receivables/receivables.controller';
import { RefundsController } from '../refunds/refunds.controller';
import { ReportsController } from '../reports/reports.controller';
import { TutorPaymentsController } from '../tutor-payments/tutor-payments.controller';

import { CashBankController } from './cash-bank.controller';
import { ReconciliationController } from './reconciliation.controller';

const controllers = [CashBankController, ReconciliationController, IncomeController, ReceiptsController, ReceivablesController, ExpenseController, TutorPaymentsController, PayrollController, ReportsController, RefundsController, FinanceDocumentsController, BorrowingController];

/**
 * Bill create / list / get depend on the department (finance.bill.create.sales, .academics, read.all ...),
 * so BillService scopes them from the caller's permissions instead of one static permission.
 * This list must stay exactly these (receivables list, detail and contact, students without a bill, and student accounts, are scoped to what the caller may see: a Mentor only their own students); anything else must declare a permission.
 */
const SCOPED_IN_SERVICE = ['createBill','billPdf','uploadDocument','downloadDocument', 'listBills', 'billFilterOptions', 'listReceipts', 'getReceipt', 'receiptPdf', 'getBill', 'searchStudents', 'billableStudent', 'quotationPrice', 'list', 'detail', 'contact', 'create', 'update', 'classesWithoutBill', 'classStatement', 'classStatementPdf', 'openUnbilled', 'studentAccounts', 'studentAccountFilterOptions', 'studentAccount'];
const handlers = controllers.flatMap((c) =>
  Object.getOwnPropertyNames(c.prototype)
    .filter((n) => n !== 'constructor')
    .map((name) => ({ controller: c, name })),
);
type Handler = (typeof handlers)[number];
const permsOf = (h: Handler): string[] =>
  Reflect.getMetadata(PERMISSIONS_KEY, (h.controller.prototype as unknown as Record<string, object>)[h.name]);
// Names repeat across controllers (get, list, submit, approve...), so look up by controller where it matters.
const requiredOn = (c: (typeof controllers)[number], name: string): string[] => permsOf(handlers.find((h) => h.controller === c && h.name === name)!);
const required = (name: string): string[] => permsOf(handlers.find((h) => h.name === name)!);

describe('Cash & Bank permission contract', () => {
  it('every endpoint declares a permission (nothing is open to any logged-in user)', () => {
    expect(handlers.length).toBeGreaterThan(10);
    const open = handlers.filter((h) => !(permsOf(h)?.length > 0)).map((h) => h.name);
    // Names repeat across controllers (list, detail...), so compare the distinct names.
    expect([...new Set(open)].sort()).toEqual([...SCOPED_IN_SERVICE].sort());
  });

  it('approval, reversal and account closure use their own stricter permissions', () => {
    expect(required('approveTransfer')).toEqual(['finance.transfer.approve']);
    expect(required('reverse')).toEqual(['finance.ledger.reverse']);
    expect(required('deactivate')).toEqual(['finance.account.close']);
    expect(required('setRate')).toEqual(['finance.exchange-rate.manage']);
    expect(required('confirmTransfer')).toEqual(['finance.transfer.create']);
    expect(requiredOn(ReconciliationController, 'approve')).toEqual(['finance.reconciliation.approve']);
    expect(requiredOn(IncomeController, 'verify')).toEqual(['finance.submission.verify']);
    expect(requiredOn(IncomeController, 'submit')).toEqual(['finance.submission.create']);
    expect(requiredOn(IncomeController, 'paymentAccounts')).toEqual(['finance.submission.create']);
    expect(requiredOn(IncomeController, 'reverseCollection')).toEqual(['finance.collection.reverse']);
    expect(requiredOn(IncomeController, 'cancelBill')).toEqual(['finance.bill.cancel']);
    expect(requiredOn(IncomeController, 'updateBill')).toEqual(['finance.bill.update']);
    expect(required('adjust')).toEqual(['finance.reconciliation.manage', 'finance.ledger.reverse']);
    expect(required('recordMissing')).toEqual(['finance.reconciliation.manage', 'finance.ledger.post']);
  });

  it('borrowing and lending: reading is separate from recording, repaying and reversing', () => {
    for (const name of ['list', 'summary', 'get']) expect(requiredOn(BorrowingController, name)).toEqual(['finance.borrowing.read']);
    for (const name of ['create', 'repay', 'reverse', 'update']) expect(requiredOn(BorrowingController, name)).toEqual(['finance.borrowing.manage']);
  });

  it('every permission used by the controller exists in the seed', () => {
    const seed = readFileSync(join(__dirname, '../../../../prisma/seed.ts'), 'utf8');
    const used = new Set(handlers.flatMap((h) => permsOf(h) ?? []));
    for (const code of used) {
      expect({ code, seeded: seed.includes(`code: '${code}'`) }).toEqual({ code, seeded: true });
    }
  });
});
