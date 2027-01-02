import type { Currency } from './types';

export type PaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'OVERDUE' | 'CANCELLED';
export type Department = 'SALES' | 'ACADEMICS';
export type BillType = 'NEW_SALE' | 'RECURRING_TUITION' | 'ADDITIONAL_HOURS';
export type VerificationState = 'PENDING_VERIFICATION' | 'VERIFIED' | 'RETURNED' | 'REJECTED';
export type ReceivedInto = 'BANK' | 'CASH';

export const RECEIVED_INTO_LABELS: Record<ReceivedInto, string> = { BANK: 'Bank', CASH: 'Cash' };

export const VERIFICATION_FILTERS: Array<{ value: VerificationState; label: string }> = [
  { value: 'PENDING_VERIFICATION', label: 'Pending' },
  { value: 'VERIFIED', label: 'Verified' },
  { value: 'RETURNED', label: 'Returned' },
  { value: 'REJECTED', label: 'Rejected' },
];

export interface FilterPerson {
  id: string;
  name: string;
}

/** Choices for the bill and payment filters, limited to what this person may see. */
export interface BillFilterOptions {
  products: string[];
  creators: FilterPerson[];
  submitters: FilterPerson[];
  verifiers: FilterPerson[];
}

export interface BillStudent {
  id: string;
  businessId: string;
  name: string;
}

export interface Bill {
  id: string;
  businessId: string;
  sourceDepartment: Department | null;
  billType: BillType | null;
  billingMonth: string | null;
  productName: string | null;
  hoursPurchased: string | null;
  currency: Currency;
  subtotal: string;
  discountAmount: string;
  total: string;
  amountPaid: string;
  outstanding: string;
  dueDate: string | null;
  status: string;
  paymentStatus: PaymentStatus;
  revision: number;
  /** The quotation this bill was made from, if any. */
  quotation: { id: string; quotationNumber: string; quotationNotes?: string | null; offerReason?: string | null } | null;
  cancelReason: string | null;
  notes: string | null;
  createdAt: string;
  createdBy: string;
  creatorName: string;
  student: BillStudent;
  lineItems: Array<{ id: string; type: string; description: string; quantity: number; unitAmount: string; totalAmount: string }>;
}

export interface Receipt {
  id: string;
  businessId: string;
  amount: string;
  isValid: boolean;
  generatedAt: string;
}

export interface BillCollection {
  id: string;
  businessId: string;
  amount: string;
  currency: Currency;
  collectedAt: string;
  status: 'POSTED' | 'REVERSED';
  receipts: Receipt[];
  account: { id: string; name: string };
}

/** An account a parent can pay into, as the payment form sees it: no balance. */
export interface PaymentAccount {
  id: string;
  name: string;
  type: ReceivedInto;
}

export interface Submission {
  id: string;
  businessId: string;
  amountReceived: string;
  /** Paid above the bill. Not recorded as income: refund it or use it for the next bill. */
  extraReceived: string | null;
  currency: Currency;
  paymentDate: string;
  paymentMethod: string;
  receivedInto: ReceivedInto | null;
  /** The account the submitter chose. Null on older payments. */
  paidIntoAccount?: PaymentAccount | null;
  transactionReference: string | null;
  evidenceUrl: string | null;
  verification: VerificationState;
  verificationNote: string | null;
  submittedAt: string;
  submittedBy: string;
  verifiedBy: string | null;
  verifiedAt: string | null;
  billChanged: boolean;
}

export interface BillHistoryEvent {
  id: string;
  action: string;
  at: string;
  by: string;
  reason: string | null;
  oldValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
}

export interface BillDetail extends Bill {
  parentName: string | null;
  history: BillHistoryEvent[];
  collections: BillCollection[];
  submissions: Submission[];
}

/** What can still be sent to Finance: what is owed, less the payments already waiting for Finance. */
export function leftToSend(bill: Pick<BillDetail, 'outstanding' | 'submissions'>): string {
  const waiting = bill.submissions.filter((s) => s.verification === 'PENDING_VERIFICATION').reduce((cents, s) => cents + Math.round(Number(s.amountReceived) * 100), 0);
  return (Math.max(0, Math.round(Number(bill.outstanding) * 100) - waiting) / 100).toFixed(2);
}

export interface QueueItem extends Submission {
  submittedByName: string;
  verifiedByName: string | null;
  /** Payments on the same bill that look like this one entered twice. */
  samePayment: string[];
  /** Other bills whose payments carry the same bank reference. A warning only: one transfer can cover two children. */
  sameReference: string[];
  invoice: {
    id: string;
    businessId: string;
    currency: Currency;
    total: string;
    outstanding: string;
    dueDate: string | null;
    productName: string | null;
    sourceDepartment: Department | null;
    quotation: { id: string; quotationNumber: string; quotationNotes?: string | null; offerReason?: string | null } | null;
    student: { id: string; businessId: string; firstName: string | null; lastName: string | null };
  };
}

/** What verifying a payment did for the student. */
export type EnrolmentOutcome = { state: 'ENROLLED' | 'NOTHING_TO_DO' | 'NO_DEMO' | 'NO_SUBJECTS'; studentIds: string[] } | null;

export interface StudentOption {
  id: string;
  businessId: string;
  name: string;
  grade: string | null;
  parentName: string | null;
}

export type ReceiptStatus = 'GENERATED' | 'VOID';

export const RECEIPT_STATUS_LABELS: Record<ReceiptStatus, string> = { GENERATED: 'Generated', VOID: 'Void' };

/** A receipt for a verified bill payment, with the bill, student and payment it belongs to. */
export interface ReceiptView {
  id: string;
  businessId: string;
  amount: string;
  currency: Currency;
  generatedAt: string;
  status: ReceiptStatus;
  collection: { id: string; businessId: string; collectedAt: string; status: 'POSTED' | 'REVERSED'; account: { id: string; name: string; type: 'BANK' | 'CASH' } };
  payment: {
    submissionId: string;
    submissionBusinessId: string;
    paymentDate: string;
    method: string;
    receivedInto: ReceivedInto | null;
    transactionReference: string | null;
    submittedByName: string | null;
    verifiedAt: string;
    verifiedByName: string | null;
  };
  bill: {
    id: string;
    businessId: string;
    productName: string | null;
    billingMonth: string | null;
    billType: BillType | null;
    sourceDepartment: Department | null;
    total: string;
    amountPaid: string;
    outstanding: string;
  };
  student: BillStudent;
  parentName: string | null;
}
