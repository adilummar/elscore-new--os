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

  const canReceivables = has('finance.receivable.read') || has('finance.receivable.work');
  const canStudentAccounts = has('finance.student-account.read');

  return {
    canReceivables,
    canSeeAllReceivables: has('finance.receivable.read'),
    canAssign: has('finance.receivable.assign'),
    canRecordUnbilled: has('finance.receivable.unbilled'),
    canStudentAccounts,
    canRecordException: has('finance.hours-exception.create'),
    canRunAlerts: has('finance.hours-alert.run'),
    canAccounts: has('finance.account.read'),
    canDashboard: has('finance.dashboard.read') || has('finance.account.read'),
    canSeeBills,
    canCreateBill: createDepartments.length > 0,
    createDepartments,
    canVerify: has('finance.submission.verify') && has('finance.submission.read'),
    canSubmitPayment: has('finance.submission.create'),
    canEditBill: has('finance.bill.update'),
    canCancelBill: has('finance.bill.cancel'),
    canReverseCollection: has('finance.collection.reverse'),
    /** Anyone with a finance role or a bill permission gets the Finance area. */
    canEnter: has('finance.dashboard.read') || has('finance.account.read') || canSeeBills || canReceivables || canStudentAccounts,
  };
}

export type FinanceAccess = ReturnType<typeof financeAccess>;
