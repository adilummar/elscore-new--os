/** Badge variant per payable run status (PayrollRunStatus). */
export const RUN_STATUS_VARIANT: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'info'> = {
  DRAFT: 'warning',
  FINALIZED: 'success',
  CANCELLED: 'default',
};

export const PAYMENT_VARIANT: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'info'> = {
  UNPAID: 'warning',
  PAID: 'success',
};

export const fmtMoney = (v: unknown, currency = 'AED') => `${currency} ${Number(v ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const fmtHours = (minutes: number) => `${(minutes / 60).toFixed(2)} h`;
