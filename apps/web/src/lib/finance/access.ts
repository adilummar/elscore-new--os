/** What a person can see and do in Finance, worked out once from their permission list. */
export function financeAccess(permissions: string[]) {
  const has = (p: string) => permissions.includes(p);

  const createDepartments = (['SALES', 'ACADEMICS'] as const).filter((d) => has(`finance.bill.create.${d.toLowerCase()}`));
  const canSeeBills =
    has('finance.bill.read.all') ||
    has('finance.bill.read.sales') ||
    has('finance.bill.read.academics') ||
    createDepartments.length > 0 ||
    has('finance.submission.create');

  // Whose bills this person works with. Finance sees every department.
  const departments = (['SALES', 'ACADEMICS'] as const).filter((d) => ['finance.bill.read.all', 'finance.receivable.read', 'finance.submission.read', `finance.bill.read.${d.toLowerCase()}`, `finance.bill.create.${d.toLowerCase()}`].some(has));

  const canReceivables = has('finance.receivable.read') || has('finance.receivable.work');
  // Finance and Academics see every student account; a Mentor sees the students assigned to them.
  const canStudentAccounts = has('finance.student-account.read') || has('finance.student-account.read.own');

  const canReadExpenses = has('finance.expense.read');
  const canRecordExpense = has('finance.expense.create') || has('finance.expense.submit');

  // Quotations Sales or a Mentor sent to Finance. Read only: verifying the payment accepts them (owner decision 2026-12-22).
  const canQuotations = has('quotation.finance.read');

  return {
    // Finance Head: give or take away Finance permissions for Finance Managers and Executives (owner decision 2026-12-22).
    canManageTeam: has('finance.team.permissions.manage'),
    // Department Heads approve their department's variable pay on payroll (owner decision 2026-12-22).
    canApproveVariablePay: has('finance.payroll.variable.approve'),
    canQuotations,
    canExpenses: canReadExpenses || canRecordExpense,
    canPayroll: has('finance.payroll.read') || has('finance.payroll.prepare') || has('finance.advance.read'),
    canReadPayroll: has('finance.payroll.read'),
    canSetSalaryTerms: has('finance.payroll.terms'),
    canPreparePayroll: has('finance.payroll.prepare'),
    canFinalizePayroll: has('finance.payroll.finalize'),
    canReadAdvances: has('finance.advance.read'),
    canRequestAdvance: has('finance.advance.request'),
    canApproveAdvance: has('finance.advance.approve'),
    canPayAdvance: has('finance.advance.pay'),
    canTutorPayments: has('finance.tutor-payment.read') || has('finance.tutor-payment.prepare') || has('finance.tutor-payment.review'),
    canPrepareTutorPayments: has('finance.tutor-payment.prepare'),
    canReviewTutorPayments: has('finance.tutor-payment.review'),
    canReadExpenses,
    canRecordExpense,
    canFinanceRecordExpense: has('finance.expense.create'),
    canVerifyExpense: has('finance.expense.verify'),
    canApproveExpense: has('finance.expense.approve'),
    canPayExpense: has('finance.expense.pay'),
    canCancelExpense: has('finance.expense.cancel'),
    canReverseExpensePayment: has('finance.expense.reverse-payment'),
    canReceivables,
    canSeeAllReceivables: has('finance.receivable.read'),
    canAssign: has('finance.receivable.assign'),
    canRecordUnbilled: has('finance.receivable.unbilled'),
    canStudentAccounts,
    canSeeAllStudentAccounts: has('finance.student-account.read'),
    canRecordException: has('finance.hours-exception.create'),
    canRunAlerts: has('finance.hours-alert.run'),
    canAccounts: has('finance.account.read'),
    canReadRefunds: has('finance.refund.read'),
    canRequestRefund: has('finance.refund.request'),
    canDecideRefund: has('finance.refund.decide'),
    canReadBorrowing: has('finance.borrowing.read'),
    canManageBorrowing: has('finance.borrowing.manage'),
    canReports: has('finance.report.read'),
    canDashboard: has('finance.dashboard.read') || has('finance.account.read'),
    canSeeBills,
    canCreateBill: createDepartments.length > 0,
    createDepartments,
    /** A department filter is only useful to someone who sees both. */
    canFilterDepartments: departments.length !== 1,
    canVerify: has('finance.submission.verify') && has('finance.submission.read'),
    canReadPayments: has('finance.submission.read'),
    canSubmitPayment: has('finance.submission.create'),
    canEditBill: has('finance.bill.update'),
    canCancelBill: has('finance.bill.cancel'),
    canReverseCollection: has('finance.collection.reverse'),
    /** Anyone with a finance role or a bill permission gets the Finance area. */
    canEnter: has('finance.team.permissions.manage') || has('finance.payroll.variable.approve') || canQuotations || has('finance.dashboard.read') || has('finance.account.read') || canSeeBills || canReceivables || canStudentAccounts || canReadExpenses || canRecordExpense || has('finance.tutor-payment.read') || has('finance.tutor-payment.prepare') || has('finance.payroll.read') || has('finance.advance.read') || has('finance.report.read') || has('finance.refund.read') || has('finance.borrowing.read'),
  };
}

export type FinanceAccess = ReturnType<typeof financeAccess>;
