/** Badge variant per payable run status (PayrollRunStatus). */
export const RUN_STATUS_VARIANT: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'info'> = {
  DRAFT: 'warning',
  FINALIZED: 'success',
  CANCELLED: 'default',
};

export const PAYMENT_VARIANT: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'info'> = {
  UNPAID: 'warning',
  PARTIALLY_PAID: 'info',
  PAID: 'success',
};

/** Where a tutor's pay stands in Finance once HR finalizes the run (API: item.finance.stage). */
export const FINANCE_STAGE: Record<string, { label: string; variant: 'default' | 'success' | 'warning' | 'danger' | 'info' }> = {
  WAITING_FOR_FINANCE: { label: 'Waiting for Finance check', variant: 'warning' },
  SENT_BACK: { label: 'Sent back by Finance', variant: 'danger' },
  REJECTED: { label: 'Rejected by Finance', variant: 'danger' },
  CANCELLED: { label: 'Cancelled in Finance', variant: 'default' },
  TO_PAY: { label: 'Checked, to pay', variant: 'info' },
  PARTIALLY_PAID: { label: 'Partially paid', variant: 'info' },
  PAID: { label: 'Paid', variant: 'success' },
};

export const fmtMoney = (v: unknown, currency = 'AED') => `${currency} ${Number(v ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Money per currency. INR and AED are never added together. */
export const fmtTotals = (totals?: Array<{ currency: string; amount: string }>) => (totals?.length ? totals.map((t) => fmtMoney(t.amount, t.currency)).join(' + ') : '—');
/** What to tell HR about classes a new run left out. */
export const leftOutNote = (n?: number) => (n ? ` ${n} class${n === 1 ? ' has' : 'es have'} no rate and ${n === 1 ? 'was' : 'were'} left out. Fix ${n === 1 ? 'it' : 'them'} in Classes without a rate.` : '');
export const fmtHours = (minutes: number) => `${(minutes / 60).toFixed(2)} h`;
