"use server";

import { fetchApi } from '@/lib/api/client';
import { revalidatePath } from 'next/cache';
import { toActionResult } from '@/lib/api/action-result';
import type { KnownRates, OfferDuration } from '@/lib/leads/agreed-rates';
import { plainError } from '@/lib/errors/plain-error';
import type { ImportRow } from '@/lib/leads/import/lead-rows';

export async function getLeadsAction(query: string) {
  return fetchApi<any>(`/leads?${query}`);
}

export async function createLeadAction(data: any) {
  const res = await fetchApi<any>('/leads', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  revalidatePath('/leads');
  return res;
}

export async function getLeadAction(id: string) {
  return fetchApi<any>(`/leads/${id}`);
}

export async function getLeadTimelineAction(id: string) {
  return fetchApi<any>(`/leads/${id}/timeline`);
}

export async function getMentoringHandoverAction(id: string) {
  return fetchApi<any>(`/leads/${id}/mentoring-handover`);
}

/** Answers with the server's reason when it refuses, because a thrown message is hidden from the browser in production. */
export async function updateLeadDetailsAction(id: string, data: any) {
  const res = await toActionResult(() => fetchApi<any>(`/leads/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }));
  if (res.ok) revalidatePath(`/leads/${id}`);
  return res;
}

/** Answers with the server's reason when it refuses, because a thrown message is hidden from the browser in production. */
export async function updateLeadStatusAction(id: string, status: string, reason: string, cancelOpenDemos = false) {
  const res = await toActionResult(() => fetchApi<any>(`/leads/${id}/status`, {
    method: 'POST',
    body: JSON.stringify({ status, reason, ...(cancelOpenDemos ? { cancelOpenDemos } : {}) }),
  }));
  if (res.ok) revalidatePath(`/leads/${id}`);
  return res;
}

export async function reassignLeadAction(id: string, assignedToUserId: string, reason: string) {
  const res = await fetchApi<any>(`/leads/${id}/reassign`, {
    method: 'POST',
    body: JSON.stringify({ assignedToUserId, reason }),
  });
  revalidatePath(`/leads/${id}`);
  return res;
}

type AssignTo = { assign: 'PERSON' | 'ROUND_ROBIN' | 'NOBODY'; assignedToUserId?: string };

/** Gives many leads to one person, or shares them by the round robin. */
export async function bulkAssignLeadsAction(data: AssignTo & { leadIds: string[]; reason: string }) {
  const res = await toActionResult(() => fetchApi<{ assigned: number; unchanged: number; notFound: number }>('/leads/bulk-assign', {
    method: 'POST',
    body: JSON.stringify(data),
  }));
  if (res.ok) revalidatePath('/leads');
  return res;
}

export interface ExistingLead { phone: string; leadId: string; businessId: string }

export async function checkImportPhonesAction(phones: string[]) {
  return toActionResult(() => fetchApi<ExistingLead[]>('/leads/import-check', { method: 'POST', body: JSON.stringify({ phones }) }));
}

type ImportResult = { status: 'ADDED' } | { status: 'DUPLICATE' } | { status: 'FAILED'; message: string };

export async function importLeadsAction(data: AssignTo & { rows: ImportRow[] }) {
  return toActionResult(() => fetchApi<{ results: ImportResult[] }>('/leads/import', { method: 'POST', body: JSON.stringify(data) }));
}

/** Answers with the server's reason when it refuses, because a thrown message is hidden from the browser in production. */
export async function archiveLeadAction(id: string) {
  return setLeadArchived(id, 'archive');
}

/** The lead comes back with the status and owner it had. Reopen is different: it sets the lead back to New. */
export async function unarchiveLeadAction(id: string) {
  return setLeadArchived(id, 'unarchive');
}

async function setLeadArchived(id: string, step: 'archive' | 'unarchive') {
  const res = await toActionResult(() => fetchApi<any>(`/leads/${id}/${step}`, { method: 'POST' }));
  if (res.ok) {
    revalidatePath('/leads');
    revalidatePath(`/leads/${id}`);
    revalidatePath('/follow-ups');
  }
  return res;
}

export async function reopenLeadAction(id: string) {
  const res = await fetchApi<any>(`/leads/${id}/reopen`, {
    method: 'POST',
  });
  revalidatePath('/leads');
  return res;
}

// Follow-ups
/**
 * The lead's open follow-ups: scheduled and overdue. A follow-up past its time is moved to OVERDUE by a background job; asking only
 * for SCHEDULED hid it, so the tab said "No active follow-ups" while the server refused a new one until the overdue one was handled.
 */
export async function getFollowUpsAction(leadId: string) {
  const rows = (res: any): any[] => (Array.isArray(res) ? res : res?.data ?? []);
  const [overdue, scheduled] = await Promise.all([
    fetchApi<any>(`/leads/${leadId}/follow-ups?status=OVERDUE`),
    fetchApi<any>(`/leads/${leadId}/follow-ups?status=SCHEDULED`),
  ]);
  return [...rows(overdue), ...rows(scheduled)].sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
}

export async function createFollowUpAction(leadId: string, scheduledAt: string, remarks: string) {
  const res = await fetchApi<any>(`/leads/${leadId}/follow-ups`, {
    method: 'POST',
    body: JSON.stringify({ scheduledAt, remarks }),
  });
  revalidatePath(`/leads/${leadId}`);
  return res;
}

export async function completeFollowUpAction(leadId: string, id: string, classification: string, remarks: string) {
  const res = await fetchApi<any>(`/leads/${leadId}/follow-ups/${id}/complete`, {
    method: 'POST',
    body: JSON.stringify({ classification, remarks }),
  });
  revalidatePath(`/leads/${leadId}`);
  return res;
}

export async function rescheduleFollowUpAction(leadId: string, id: string, newScheduledAt: string, reason: string) {
  const res = await fetchApi<any>(`/leads/${leadId}/follow-ups/${id}/reschedule`, {
    method: 'POST',
    body: JSON.stringify({ newScheduledAt, reason }),
  });
  revalidatePath(`/leads/${leadId}`);
  return res;
}

// Notes
export async function createNoteAction(leadId: string, content: string) {
  const res = await fetchApi<any>(`/leads/${leadId}/notes`, {
    method: 'POST',
    body: JSON.stringify({ content }),
  });
  revalidatePath(`/leads/${leadId}`);
  return res;
}

export async function deleteNoteAction(leadId: string, noteId: string) {
  const res = await fetchApi<any>(`/leads/${leadId}/notes/${noteId}`, {
    method: 'DELETE',
  });
  revalidatePath(`/leads/${leadId}`);
  return res;
}

// Demos
export async function bookDemoAction(
  payloadOrStudentId: any,
  maybeRequirementId?: string,
  maybeScheduledAt?: string,
  maybeDurationMinutes?: number,
  optionalLeadId?: string
) {
  let body: any;
  let leadId = optionalLeadId;

  if (typeof payloadOrStudentId === 'object' && payloadOrStudentId !== null) {
    body = payloadOrStudentId;
    if (body.leadId && !leadId) leadId = body.leadId;
  } else {
    body = {
      studentId: payloadOrStudentId,
      requirementId: maybeRequirementId,
      scheduledAt: maybeScheduledAt,
      durationMinutes: maybeDurationMinutes,
      leadId: optionalLeadId,
    };
  }

  // A refusal is returned, not thrown: thrown out of a Server Action, its message is replaced in production
  // by a generic "Server Components render" text, so "Cannot book demo session in the past" never reached the user.
  const res = await toActionResult(() => fetchApi<any>(`/demos`, {
    method: 'POST',
    body: JSON.stringify(body),
  }));
  if (!res.ok) return res;

  revalidatePath('/leads');
  if (leadId) {
    revalidatePath(`/leads/${leadId}`);
  }
  revalidatePath('/demos');
  return res;
}

// Students
export async function createStudentAction(data: any) {
  const res = await fetchApi<any>('/students', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  if (data.leadId) revalidatePath(`/leads/${data.leadId}`);
  return res;
}

export async function updateStudentAction(id: string, data: any, leadId?: string) {
  const res = await fetchApi<any>(`/students/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
  if (leadId) revalidatePath(`/leads/${leadId}`);
  return res;
}

// Requirements
export async function createRequirementAction(studentId: string, data: any, leadId?: string) {
  const res = await toActionResult(() => fetchApi<any>(`/students/${studentId}/requirements`, {
    method: 'POST',
    body: JSON.stringify(data),
  }));
  if (leadId) revalidatePath(`/leads/${leadId}`);
  return res;
}

export async function updateRequirementAction(id: string, data: any, leadId?: string) {
  const res = await toActionResult(() => fetchApi<any>(`/requirements/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }));
  if (leadId) revalidatePath(`/leads/${leadId}`);
  return res;
}

export async function deleteStudentAction(id: string, reason: string, leadId: string): Promise<
  { ok: true } | { ok: false; message: string; code?: string; blockers?: string[] }
> {
  try {
    await fetchApi<any>(`/students/${id}`, {
      method: 'DELETE',
      body: JSON.stringify({ reason }),
    });
    revalidatePath(`/leads/${leadId}`);
    revalidatePath('/leads');
    return { ok: true };
  } catch (error) {
    const err = error as Error & { code?: string; blockers?: string[] };
    return {
      ok: false,
      message: plainError(err, 'Could not delete the student.'),
      code: err.code,
      blockers: err.blockers,
    };
  }
}

/** Returns a refusal instead of throwing, so its message reaches the user in production (see toActionResult). */
export async function saveStudentBundleAction(data: any) {
  const res = await toActionResult(() => fetchApi<any>('/students/bundle', {
    method: 'POST',
    body: JSON.stringify(data),
  }));
  if (res.ok && data.leadId) revalidatePath(`/leads/${data.leadId}`);
  return res;
}

// Reference / Directory
export async function getEmployeesAction() {
  return fetchApi<any>('/employees?limit=100');
}

export async function getReferenceDataAction(endpoint: string) {
  return fetchApi<any>(`/reference/${endpoint}?limit=100`);
}

export async function getLeadStatusHistoryAction(leadId: string) {
  return fetchApi<any>(`/leads/${leadId}/status-history`);
}

export async function getLeadAssignmentHistoryAction(leadId: string) {
  return fetchApi<any>(`/leads/${leadId}/assignments`);
}

// Quotations
export async function previewQuotationAction(
  studentId: string,
  offerHourlyRate?: number,
  quotationNotes?: string,
  subjectHours?: Array<{ subjectId: string; monthlyHours: number; hoursPeriod?: string; offerHourlyRate?: number }>,
  removeFee?: boolean,
  /** Subjects left out of this quotation only. */
  excludedSubjectIds: string[] = [],
  currency: 'AED' | 'INR' = 'AED',
  /** The quotation being edited is not its own past. */
  editingId?: string,
) {
  try {
    const res = await fetchApi<any>('/quotations/preview', {
      method: 'POST',
      body: JSON.stringify({ studentId, currency, offerHourlyRate, quotationNotes, subjectHours, ...(removeFee ? { removeFee } : {}), ...(excludedSubjectIds.length ? { excludedSubjectIds } : {}), ...(editingId ? { editingId } : {}) }),
    });
    return { data: res, error: null };
  } catch (err: any) {
    return { data: null, error: plainError(err, 'Could not calculate the price.') };
  }
}

export async function generateQuotationAction(
  studentId: string,
  offerHourlyRate?: number,
  quotationNotes?: string,
  subjectHours?: Array<{ subjectId: string; monthlyHours: number; hoursPeriod?: string; offerHourlyRate?: number }>,
  /** A second child of the family: leave the registration fee out, with the reason. */
  feeRemovedReason?: string,
  /** Subjects left out of this quotation only. */
  excludedSubjectIds: string[] = [],
  currency: 'AED' | 'INR' = 'AED',
  /** Staff only: how long a new offer lasts, and why. */
  offer: { offerDuration?: OfferDuration; offerReason?: string } = {},
) {
  try {
    const res = await fetchApi<any>('/quotations/generate', {
      method: 'POST',
      body: JSON.stringify({ studentId, currency, offerHourlyRate, quotationNotes, subjectHours, ...(feeRemovedReason ? { removeFee: true, feeRemovedReason } : {}), ...(excludedSubjectIds.length ? { excludedSubjectIds } : {}), ...offer }),
    });
    return { data: res, error: null };
  } catch (err: any) {
    return { data: null, error: plainError(err, 'Could not make the quotation.') };
  }
}

type QuotationInput = {
  studentId: string;
  currency?: 'AED' | 'INR';
  offerHourlyRate?: number;
  quotationNotes?: string;
  subjectHours?: Array<{ subjectId: string; monthlyHours: number; hoursPeriod?: string; offerHourlyRate?: number }>;
  removeFee?: boolean;
  feeRemovedReason?: string;
  excludedSubjectIds?: string[];
  offerDuration?: OfferDuration;
  offerReason?: string;
};

/** `version` is the quotation's updatedAt on the screen: the API refuses when it changed since. */
export async function editQuotationAction(quotationId: string, version: string, input: QuotationInput, leadId: string) {
  return headStep(`/quotations/${encodeURIComponent(quotationId)}/edit`, { ...input, version }, leadId);
}

export async function verifyQuotationAction(quotationId: string, version: string, leadId: string) {
  return headStep(`/quotations/${encodeURIComponent(quotationId)}/verify`, { version }, leadId);
}

export async function rejectQuotationAction(quotationId: string, version: string, reason: string, leadId: string) {
  return headStep(`/quotations/${encodeURIComponent(quotationId)}/reject`, { version, reason }, leadId);
}

async function headStep(path: string, body: unknown, leadId: string) {
  const result = await quotationStep(path, body, leadId);
  if (result.ok) revalidatePath('/sales');
  return result;
}

export type HeadCheckState = 'PENDING' | 'APPROVED' | 'REJECTED';

/** The Sales Head's list of quotations, or with own the counsellor's. No state: all of the counsellor's. */
export async function quotationsToVerifyAction(state?: HeadCheckState, own = false): Promise<{ ok: true; data: { rows: any[]; waiting: number } } | { ok: false; error: string }> {
  try {
    return { ok: true, data: await fetchApi<{ rows: any[]; waiting: number }>(`/quotations/${own ? 'mine' : 'to-verify'}${state ? `?state=${state}` : ''}`) };
  } catch (e) {
    if (e instanceof Error && e.message === 'UNAUTHORIZED') throw e;
    return { ok: false, error: plainError(e, 'Could not load quotations.') };
  }
}

/** The Sales Head lets a second child of an enrolled family join without a demo. */
export async function skipDemoAction(studentId: string, reason: string, leadId: string): Promise<{ ok: true; data: { enrolled: boolean } } | { ok: false; error: string }> {
  return quotationStep(`/students/${encodeURIComponent(studentId)}/skip-demo`, { reason }, leadId);
}

/** Sales enrols one child before any payment: 3 hours of classes, then a pause until Finance verifies one. */
export async function enrolBeforePaymentAction(studentId: string, leadId: string) {
  return quotationStep(`/students/${encodeURIComponent(studentId)}/enrol-before-payment`, {}, leadId);
}

/** Student, requirements and parent for the Quotation Builder, for people who cannot open the lead (Mentors). */
export async function getQuotationBuilderAction(studentId: string) {
  return fetchApi<{ student: any; lead: any; handedOver: boolean }>(`/quotations/student/${encodeURIComponent(studentId)}/builder`);
}

/** Earlier rates of this child and the family, for the builder. */
export async function knownRatesAction(studentId: string, currency: 'AED' | 'INR', quotationId?: string): Promise<{ ok: true; data: KnownRates } | { ok: false; error: string }> {
  try {
    const query = new URLSearchParams({ currency, ...(quotationId ? { quotationId } : {}) });
    return { ok: true, data: await fetchApi<KnownRates>(`/quotations/student/${encodeURIComponent(studentId)}/rates?${query}`) };
  } catch (e) {
    return { ok: false, error: plainError(e, 'Could not load the earlier rates.') };
  }
}

export async function getStudentQuotationsAction(studentId: string) {
  return fetchApi<any[]>(`/quotations/student/${studentId}`);
}

export interface QuotationPaymentInput {
  amountReceived: string;
  paymentDate: string;
  paymentMethod: string;
  receivedInto: 'BANK' | 'CASH';
  /** The account the parent paid into. */
  accountId?: string;
  transactionReference?: string;
  evidenceUrl?: string;
  /** When the parent paid only part. */
  restDueDate?: string;
  /** After enrolment: the month this payment covers. */
  billingMonth?: string;
  /** The sender saw the warning about a bill for the same thing. */
  confirmDuplicate?: boolean;
}

/** The parent paid: makes the bill from the quotation and sends the payment to Finance to check. */
export async function sendQuotationToFinanceAction(quotationId: string, payment: QuotationPaymentInput, leadId: string) {
  return quotationStep(`/quotations/${quotationId}/send-to-finance`, payment, leadId);
}

/** Take back a quotation Finance returned, so another one can be sent. */
export async function withdrawQuotationAction(quotationId: string, reason: string, leadId: string) {
  return quotationStep(`/quotations/${quotationId}/withdraw`, { reason }, leadId);
}

// Returns the message instead of throwing: production hides the text of errors thrown by server actions.
async function quotationStep(path: string, body: unknown, leadId: string): Promise<{ ok: true; data: any } | { ok: false; error: string; code?: string }> {
  try {
    const data = await fetchApi<any>(path, { method: 'POST', body: JSON.stringify(body) });
    if (leadId) revalidatePath(`/leads/${leadId}`);
    revalidatePath('/finance/money-in');
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: plainError(e), code: (e as { code?: string } | null)?.code };
  }
}

export async function deleteRequirementAction(id: string, leadId: string) {
  await fetchApi<any>(`/requirements/${id}`, { method: 'DELETE' });
  revalidatePath(`/leads/${leadId}`);
}

export async function deleteFollowUpAction(leadId: string, id: string) {
  await fetchApi<any>(`/leads/${leadId}/follow-ups/${id}`, { method: 'DELETE' });
  revalidatePath(`/leads/${leadId}`);
  revalidatePath('/follow-ups');
}
