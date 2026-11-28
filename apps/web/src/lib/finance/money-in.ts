import type { Currency } from './types';

export type PaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'OVERDUE' | 'CANCELLED';
export type Department = 'SALES' | 'ACADEMICS';
export type VerificationState = 'PENDING_VERIFICATION' | 'VERIFIED' | 'RETURNED' | 'REJECTED';

export interface BillStudent {
  id: string;
  businessId: string;
  name: string;
}

export interface Bill {
  id: string;
  businessId: string;
  sourceDepartment: Department | null;
  billType: 'NEW_SALE' | 'RECURRING_TUITION' | null;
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
  cancelReason: string | null;
  createdAt: string;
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

export interface Submission {
  id: string;
  businessId: string;
  amountReceived: string;
  currency: Currency;
  paymentDate: string;
  paymentMethod: string;
  transactionReference: string | null;
  evidenceUrl: string | null;
  verification: VerificationState;
  verificationNote: string | null;
  submittedAt: string;
  submittedBy: string;
  billChanged: boolean;
}

export interface BillDetail extends Bill {
  parentName: string | null;
  collections: BillCollection[];
  submissions: Submission[];
}

export interface QueueItem extends Submission {
  invoice: {
    id: string;
    businessId: string;
    currency: Currency;
    total: string;
    outstanding: string;
    dueDate: string | null;
    productName: string | null;
    sourceDepartment: Department | null;
    student: { id: string; businessId: string; firstName: string | null; lastName: string | null };
  };
}

export interface StudentOption {
  id: string;
  businessId: string;
  name: string;
  grade: string | null;
  parentName: string | null;
}
