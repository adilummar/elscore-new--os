import type { Currency } from './types';

export type RefundState = 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface RefundRow {
  id: string;
  businessId: string;
  status: RefundState;
  amount: string;
  currency: Currency;
  reason: string;
  requestedBy: string;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  collection: { id: string; businessId: string; amount: string; collectedAt: string; status: 'POSTED' | 'REVERSED' };
  bill: { id: string; businessId: string };
  student: { id: string; businessId: string; name: string };
  expense: {
    id: string;
    businessId: string;
    paymentStatus: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';
    amountPaid: string;
    remaining: string;
  } | null;
}
