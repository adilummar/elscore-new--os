/**
 * The Finance permissions the Finance Head may give to or take away from a Finance Manager or Executive
 * (owner decision 2026-12-22). Left out on purpose:
 *  - bill creation and payment submission (Sales and Academics own them; Finance never creates bills),
 *  - department expense submission, salary terms and salary advance requests/approvals (HR and departments own them),
 *  - the old invoice/payment permissions that no endpoint uses any more,
 *  - this permission itself, so the Head cannot hand out the power to change permissions.
 */
export const FINANCE_TEAM_GROUPS: Array<{ group: string; codes: string[] }> = [
  {
    group: 'Money in',
    codes: [
      'finance.bill.read.all',
      'finance.bill.cancel',
      'finance.submission.read',
      'finance.submission.verify',
      'finance.collection.read',
      'finance.collection.reverse',
      'quotation.finance.read',
      'quotation.finance.accept',
    ],
  },
  {
    group: 'Money out',
    codes: [
      'finance.expense.read',
      'finance.expense.create',
      'finance.expense.verify',
      'finance.expense.approve',
      'finance.expense.pay',
      'finance.expense.cancel',
      'finance.expense.reverse-payment',
      'finance.refund.read',
      'finance.refund.request',
      'finance.refund.decide',
    ],
  },
  {
    group: 'Cash and bank',
    codes: [
      'finance.account.read',
      'finance.account.manage',
      'finance.account.close',
      'finance.ledger.post',
      'finance.ledger.reverse',
      'finance.transfer.create',
      'finance.transfer.approve',
      'finance.exchange-rate.manage',
      'finance.reconciliation.manage',
      'finance.reconciliation.approve',
      'finance.borrowing.read',
      'finance.borrowing.manage',
    ],
  },
  {
    group: 'Students and receivables',
    codes: [
      'finance.receivable.read',
      'finance.receivable.work',
      'finance.receivable.assign',
      'finance.receivable.unbilled',
      'finance.student-account.read',
      'finance.hours-exception.create',
      'finance.hours-alert.receive',
      'finance.hours-alert.run',
    ],
  },
  {
    group: 'Payroll and tutors',
    codes: [
      'finance.payroll.read',
      'finance.payroll.prepare',
      'finance.payroll.finalize',
      'finance.advance.read',
      'finance.advance.pay',
      'finance.tutor-payment.read',
      'finance.tutor-payment.prepare',
      'finance.tutor-payment.review',
      'payroll.run.read',
      'payroll.run.manage',
      'payroll.run.finalize',
      'payroll.payment.manage',
      'tutor.payable.read',
      'tutor.payable.manage',
    ],
  },
  {
    group: 'Reports',
    codes: ['finance.dashboard.read', 'finance.report.read'],
  },
];

export const FINANCE_TEAM_CODES: ReadonlySet<string> = new Set(FINANCE_TEAM_GROUPS.flatMap((g) => g.codes));

/** Only people in these roles are the Finance team the Head looks after. */
export const FINANCE_TEAM_ROLES = ['FINANCE_MANAGER', 'FINANCE_EXECUTIVE'] as const;
/** People who also hold one of these roles are above the team and are never changed from here. */
export const ABOVE_TEAM_ROLES = ['FINANCE_HEAD', 'CEO', 'CO_FOUNDER'] as const;
