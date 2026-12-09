import type { Currency } from './types';

export type StatementState = 'PENDING_REVIEW' | 'RETURNED' | 'FINALIZED' | 'CANCELLED';
export type LineIssue = 'NONE' | 'NO_RATE' | 'LATE_UPDATE' | 'CANCELLED_SESSION';

export interface TutorStatement {
  id: string;
  businessId: string;
  tutorUserId: string;
  tutorName: string;
  period: string;
  currency: Currency;
  status: StatementState;
  eligibleHours: string;
  eligibleAmount: string;
  adjustmentAmount: string;
  adjustmentNote: string | null;
  totalAmount: string;
  reviewNote: string | null;
  cancelReason: string | null;
  needAttention: number;
  /** The tutor's employee number (EMP-####), when they have an employee record. */
  tutorCode: string | null;
  tutorDepartment: string | null;
  preparedBy: string;
  finalizedAt: string | null;
  expense: {
    id: string;
    businessId: string;
    paymentStatus: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';
    amountPaid: string;
    remaining: string;
    requiresApproval: boolean;
    /** The accounts the payments so far came from, or null before anything is paid. */
    paidFrom: string | null;
  } | null;
}

export interface TutorStatementDetail extends TutorStatement {
  preparedByName: string | null;
  finalizedByName: string | null;
  lines: StatementLine[];
}

export interface StatementLine {
  id: string;
  classNumber: string;
  classDate: string;
  classEnd: string | null;
  hours: string;
  rate: string | null;
  amount: string;
  issue: LineIssue;
  subject: string | null;
  grade: string | null;
  students: Array<{ businessId: string; name: string; attendance: string }>;
  /** When the tutor last submitted the class record. */
  updatedAt: string | null;
  verifiedAt: string | null;
  verifiedByName: string | null;
}

export interface TutorPaySummaryRow {
  currency: Currency;
  statements: number;
  /** Statements not finalized yet; the amount can still change. */
  inReview: string;
  payable: string;
  paid: string;
  outstanding: string;
}

export interface TutorPayFilterOptions {
  subjects: string[];
  grades: string[];
  departments: Array<{ id: string; name: string }>;
}

export interface TutorStatementsPage {
  data: TutorStatement[];
  pagination: { page: number; pageSize: number; total: number; hasNextPage: boolean };
}

export interface PreviewRow {
  tutorUserId: string;
  tutorName: string;
  currency: Currency;
  classes: number;
  eligibleHours: string;
  estimatedAmount: string;
  needAttention: number;
}

export interface PrepareResult {
  statementsCreated: number;
  statementsUpdated: number;
  classesAdded: number;
  classesLeftForNextPeriod: number;
}
