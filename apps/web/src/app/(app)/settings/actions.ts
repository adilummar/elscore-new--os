"use server";
import { fetchApi } from '@/lib/api/client';
import { toActionResult } from '@/lib/api/action-result';
import { getSession } from '@/lib/api/auth';
import { performanceTeam, type TeamPerson } from '@/lib/employees/performance-team';
import type { SalesReport, TeamRow } from '@/lib/reports/sales-report';
import { revalidatePath } from 'next/cache';
import { API_PAGE_LIMIT, collectPages } from './collect-pages';

export async function getUsersAction(query: string) { return fetchApi<any>('/users?' + query); }
export async function createUserAction(data: any) {
  return toActionResult(async () => {
    const res = await fetchApi<any>('/users', { method: 'POST', body: JSON.stringify(data) });
    revalidatePath('/settings/users');
    return res;
  });
}
export async function updateUserStatusAction(id: string, status: string, reason?: string) { const res = await fetchApi<any>('/users/' + id + '/status', { method: 'PATCH', body: JSON.stringify({ status, reason }) }); revalidatePath('/settings/users'); return res; }
export async function assignRoleAction(userId: string, roleId: string) { const res = await fetchApi<any>('/users/' + userId + '/roles', { method: 'POST', body: JSON.stringify({ roleId }) }); revalidatePath('/settings/users'); return res; }

export async function getEmployeesAction(query: string) { return fetchApi<any>('/employees?' + query); }
export async function getEmployeeAction(id: string) { return fetchApi<any>('/employees/' + id); }
export async function updateEmployeeProfileAction(id: string, data: any) { const res = await fetchApi<any>('/employees/' + id, { method: 'PATCH', body: JSON.stringify(data) }); revalidatePath('/settings/employees'); return res; }
export async function transitionEmployeeStatusAction(id: string, data: any) { const res = await fetchApi<any>('/employees/' + id + '/transition', { method: 'PATCH', body: JSON.stringify(data) }); revalidatePath('/settings/employees'); return res; }
export async function getEmployeeHistoryAction(id: string) { return fetchApi<any>('/employees/' + id + '/history'); }
export async function getEmployeeCompensationAction(id: string) { return fetchApi<any>('/employees/' + id + '/compensation/active'); }
export async function getEmployeeCompensationHistoryAction(id: string) { return fetchApi<any>('/employees/' + id + '/compensation/history'); }
export async function requestCompensationChangeAction(id: string, data: any) { const res = await fetchApi<any>('/employees/' + id + '/compensation/request', { method: 'POST', body: JSON.stringify(data) }); revalidatePath('/settings/employees'); return res; }
export async function getCompensationRequestsAction(query: string = '') { return fetchApi<any>('/compensation/requests?' + query); }
export async function reviewCompensationRequestAction(requestId: string, data: any) { const res = await fetchApi<any>('/compensation/requests/' + requestId + '/review', { method: 'PATCH', body: JSON.stringify(data) }); revalidatePath('/settings/employees'); return res; }

export async function getTutorRateRequestsAction(query: string = '') { return fetchApi<any>('/tutors/rates/requests?' + query); }
export async function requestTutorRateChangeAction(profileId: string, data: any) { const res = await fetchApi<any>('/tutors/profile/' + profileId + '/rates/request', { method: 'POST', body: JSON.stringify(data) }); revalidatePath('/tutor-hr'); return res; }
export async function reviewTutorRateChangeAction(requestId: string, data: any) { const res = await fetchApi<any>('/tutors/rates/requests/' + requestId + '/review', { method: 'PATCH', body: JSON.stringify(data) }); revalidatePath('/tutor-hr'); return res; }
export async function updateEmployeeStatusAction(id: string, status: string, reason?: string) { const res = await fetchApi<any>('/employees/' + id + '/status', { method: 'PATCH', body: JSON.stringify({ status, reason }) }); revalidatePath('/settings/employees'); return res; }

export async function getDepartmentsAction(): Promise<any[]> {
  try {
    const res = await fetchApi<any>('/departments?limit=100');
    if (Array.isArray(res)) return res;
    if (Array.isArray(res?.data)) return res.data;
    if (Array.isArray(res?.items)) return res.items;
    return [];
  } catch (error) {
    console.error('[getDepartmentsAction] Failed to fetch departments:', error);
    return [];
  }
}

export async function getRolesAction(query: string = ''): Promise<any[]> {
  try {
    const q = query ? query : 'limit=100';
    const res = await fetchApi<any>('/roles?' + q);
    if (Array.isArray(res)) return res;
    if (Array.isArray(res?.data)) return res.data;
    if (Array.isArray(res?.items)) return res.items;
    return [];
  } catch (error) {
    console.error('[getRolesAction] Failed to fetch roles:', error);
    return [];
  }
}
export async function createCustomRoleAction(data: any) { const res = await fetchApi<any>('/roles', { method: 'POST', body: JSON.stringify(data) }); revalidatePath('/settings/roles'); return res; }
export async function updateRolePermissionAction(roleId: string, action: 'ADD' | 'REMOVE', permissionId: string) { const res = await fetchApi<any>('/roles/' + roleId + '/permissions', { method: 'PATCH', body: JSON.stringify({ action, permissionId }) }); revalidatePath('/settings/roles'); return res; }

export async function getPermissionsAction(query: string) { return fetchApi<any>('/permissions?' + query); }
/** Every permission, page by page: the API returns at most 100 at a time and there are more than that. */
export async function getAllPermissionsAction() {
  const data = await collectPages((cursor) => fetchApi<any>(`/permissions?limit=${API_PAGE_LIMIT}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`));
  return { data };
}
export async function delegatePermissionAction(userId: string, permissionId: string) { const res = await fetchApi<any>('/users/' + userId + '/permissions', { method: 'POST', body: JSON.stringify({ permissionId }) }); revalidatePath('/settings/delegations'); return res; }
export async function revokeDelegationAction(userId: string, grantId: string) { const res = await fetchApi<any>('/users/' + userId + '/permissions/' + grantId, { method: 'DELETE' }); revalidatePath('/settings/delegations'); return res; }

export async function getSubjectsAction() { return fetchApi<any>('/reference/subjects'); }
export async function getGradesAction() { return fetchApi<any>('/reference/grades'); }
export async function getCurriculaAction() { return fetchApi<any>('/reference/curricula'); }
export async function createSubjectAction(data: any) { const res = await fetchApi<any>('/reference/subjects', { method: 'POST', body: JSON.stringify(data) }); revalidatePath('/settings/reference-data'); return res; }
export async function createGradeAction(data: any) { const res = await fetchApi<any>('/reference/grades', { method: 'POST', body: JSON.stringify(data) }); revalidatePath('/settings/reference-data'); return res; }
export async function createCurriculumAction(data: any) { const res = await fetchApi<any>('/reference/curricula', { method: 'POST', body: JSON.stringify(data) }); revalidatePath('/settings/reference-data'); return res; }
export async function updateSubjectStatusAction(id: string, status: boolean) { const res = await fetchApi<any>('/reference/subjects/' + id + '/status', { method: 'PATCH', body: JSON.stringify({ isActive: status }) }); revalidatePath('/settings/reference-data'); return res; }
export async function updateGradeStatusAction(id: string, status: boolean) { const res = await fetchApi<any>('/reference/grades/' + id + '/status', { method: 'PATCH', body: JSON.stringify({ isActive: status }) }); revalidatePath('/settings/reference-data'); return res; }
export async function updateCurriculumStatusAction(id: string, status: boolean) { const res = await fetchApi<any>('/reference/curricula/' + id + '/status', { method: 'PATCH', body: JSON.stringify({ isActive: status }) }); revalidatePath('/settings/reference-data'); return res; }

export async function getAuditAction(query: string) { return fetchApi<any>('/audit?' + query); }

export async function getPricingSlabsAction() {
  return fetchApi<any[]>('/pricing/slabs');
}

export async function createPricingSlabAction(data: {
  curriculumId: string;
  gradeFrom: number;
  gradeTo: number;
  hourlyRate: number;
  currency?: 'AED' | 'INR';
}) {
  const res = await fetchApi<any>('/pricing/slabs', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  revalidatePath('/settings/pricing');
  return res;
}

export async function updatePricingSlabAction(
  id: string,
  data: {
    curriculumId: string;
    gradeFrom: number;
    gradeTo: number;
    hourlyRate: number;
  },
) {
  const res = await fetchApi<any>(`/pricing/slabs/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
  revalidatePath('/settings/pricing');
  return res;
}

export async function updatePricingSlabStatusAction(id: string, isActive: boolean) {
  const res = await fetchApi<any>(`/pricing/slabs/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
  revalidatePath('/settings/pricing');
  return res;
}

export async function getExceptionalRatesAction() {
  return fetchApi<any[]>('/pricing/exceptional-rates');
}

export async function createExceptionalRateAction(data: { subjectId: string; gradeId?: string; hourlyRate: number; currency?: 'AED' | 'INR' }) {
  const res = await fetchApi<any>('/pricing/exceptional-rates', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  revalidatePath('/settings/pricing');
  return res;
}

export async function updateExceptionalRateStatusAction(id: string, isActive: boolean) {
  const res = await fetchApi<any>(`/pricing/exceptional-rates/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
  revalidatePath('/settings/pricing');
  return res;
}

export async function getFinanceSettingAction(currency: 'AED' | 'INR' = 'AED') {
  return fetchApi<any>(`/pricing/finance-settings?currency=${currency}`);
}

export async function upsertFinanceSettingAction(data: {
  registrationFee: number;
  accountHolderName: string;
  bankName: string;
  accountNumber: string;
  iban: string;
  currency?: string;
}) {
  const res = await fetchApi<any>('/pricing/finance-settings', {
    method: 'PATCH',
    body: JSON.stringify({ ...data, currency: data.currency || 'AED' }),
  });
  revalidatePath('/settings/pricing');
  return res;
}

// ── Payroll & Tutor Payable Actions ──────────────────────────────────────────
export async function getPayrollRunsAction(status?: string) {
  try {
    const query = status ? `?status=${status}` : '';
    const res = await fetchApi<any>(`/payroll/runs${query}`);
    return { success: true, data: Array.isArray(res) ? res : [] };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to load payroll runs', data: [] };
  }
}

export async function getPayrollRunDetailsAction(id: string) {
  try {
    const res = await fetchApi<any>(`/payroll/runs/${id}`);
    return { success: true, data: res };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to load payroll run details', data: null };
  }
}

export async function createPayrollRunAction(data: { periodStart: string; periodEnd: string; notes?: string }) {
  try {
    const res = await fetchApi<any>('/payroll/runs', { method: 'POST', body: JSON.stringify(data) });
    revalidatePath('/settings/payroll');
    return { success: true, data: res };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to generate employee payroll cycle' };
  }
}

export async function finalizePayrollRunAction(id: string) {
  try {
    const res = await fetchApi<any>(`/payroll/runs/${id}/finalize`, { method: 'PATCH' });
    revalidatePath('/settings/payroll');
    return { success: true, data: res };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to finalize payroll run' };
  }
}

export async function cancelPayrollRunAction(id: string) {
  try {
    const res = await fetchApi<any>(`/payroll/runs/${id}/cancel`, { method: 'PATCH' });
    revalidatePath('/settings/payroll');
    return { success: true, data: res };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to cancel payroll run' };
  }
}

export async function recordPayrollPaymentAction(
  itemId: string,
  data: { paymentReference?: string; paymentNotes?: string },
) {
  try {
    const res = await fetchApi<any>(`/payroll/items/${itemId}/payment`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/payroll');
    return { success: true, data: res };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to record payroll payment' };
  }
}

export async function getTutorPayableRunsAction(status?: string) {
  try {
    const query = status ? `?status=${status}` : '';
    const res = await fetchApi<any>(`/tutor-payables/runs${query}`);
    return { success: true, data: Array.isArray(res) ? res : [] };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to load tutor payable runs', data: [] };
  }
}

export async function getTutorPayableRunDetailsAction(id: string) {
  try {
    const res = await fetchApi<any>(`/tutor-payables/runs/${id}`);
    return { success: true, data: res };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to load tutor payable run details', data: null };
  }
}

export async function createTutorPayableRunAction(data: { periodStart: string; periodEnd: string; notes?: string }) {
  try {
    const res = await fetchApi<any>('/tutor-payables/runs', { method: 'POST', body: JSON.stringify(data) });
    revalidatePath('/settings/payroll');
    return { success: true, data: res };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to generate tutor payable batch' };
  }
}

export async function finalizeTutorPayableRunAction(id: string) {
  try {
    const res = await fetchApi<any>(`/tutor-payables/runs/${id}/finalize`, { method: 'PATCH' });
    revalidatePath('/settings/payroll');
    return { success: true, data: res };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to finalize tutor payable run' };
  }
}

export async function cancelTutorPayableRunAction(id: string) {
  try {
    const res = await fetchApi<any>(`/tutor-payables/runs/${id}/cancel`, { method: 'PATCH' });
    revalidatePath('/settings/payroll');
    return { success: true, data: res };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to cancel tutor payable run' };
  }
}

export async function recordTutorPayablePaymentAction(
  itemId: string,
  data: { paymentReference?: string; paymentNotes?: string },
) {
  try {
    const res = await fetchApi<any>(`/tutor-payables/items/${itemId}/payment`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/payroll');
    return { success: true, data: res };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to record tutor payable payment' };
  }
}

// ── Workforce Vacancies (HR Phase 4) ─────────────────────────────────────────

export async function getVacanciesAction(query: string = '') {
  return fetchApi<any>('/vacancies?' + query);
}

export async function getVacancyAction(id: string) {
  return fetchApi<any>(`/vacancies/${id}`);
}

export async function createVacancyAction(data: any) {
  const res = await fetchApi<any>('/vacancies', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  revalidatePath('/settings/vacancies');
  return res;
}

export async function updateVacancyAction(id: string, data: any) {
  const res = await fetchApi<any>(`/vacancies/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
  revalidatePath('/settings/vacancies');
  return res;
}

export async function submitVacancyForApprovalAction(id: string) {
  const res = await fetchApi<any>(`/vacancies/${id}/submit`, {
    method: 'POST',
  });
  revalidatePath('/settings/vacancies');
  return res;
}

export async function reviewVacancyAction(
  id: string,
  data: { action: 'APPROVE' | 'REJECT'; reviewNote?: string },
) {
  const res = await fetchApi<any>(`/vacancies/${id}/review`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
  revalidatePath('/settings/vacancies');
  return res;
}

export async function transitionVacancyStatusAction(
  id: string,
  data: { status: string; note?: string; filledHeadcount?: number },
) {
  const res = await fetchApi<any>(`/vacancies/${id}/status`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
  revalidatePath('/settings/vacancies');
  return res;
}

// ── Candidate Selection & Offers (HR Phase 5) ───────────────────────────────

export async function getCandidatesAction(query: string = '') {
  try {
    const res = await fetchApi<any>('/candidates?' + query);
    return res;
  } catch (err: any) {
    console.error('[getCandidatesAction] Failed:', err);
    return { items: [], total: 0 };
  }
}

export async function getCandidateAction(id: string) {
  try {
    const res = await fetchApi<any>(`/candidates/${id}`);
    return res;
  } catch (err: any) {
    console.error('[getCandidateAction] Failed:', err);
    return null;
  }
}

export async function createCandidateAction(data: any) {
  try {
    const res = await fetchApi<any>('/candidates', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/candidates');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[createCandidateAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to create candidate profile' };
  }
}

export async function getApplicationsAction(query: string = '') {
  try {
    const res = await fetchApi<any>('/applications?' + query);
    return res;
  } catch (err: any) {
    console.error('[getApplicationsAction] Failed:', err);
    return { items: [], total: 0 };
  }
}

export async function getApplicationAction(id: string) {
  try {
    const res = await fetchApi<any>(`/applications/${id}`);
    return res;
  } catch (err: any) {
    console.error('[getApplicationAction] Failed:', err);
    return null;
  }
}

export async function createApplicationAction(vacancyId: string, data: any) {
  try {
    const res = await fetchApi<any>(`/vacancies/${vacancyId}/applications`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/candidates');
    revalidatePath('/settings/vacancies');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[createApplicationAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to submit application' };
  }
}

export async function transitionApplicationStageAction(id: string, data: any) {
  try {
    const res = await fetchApi<any>(`/applications/${id}/stage`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/candidates');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[transitionApplicationStageAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to transition application stage' };
  }
}

export async function scheduleInterviewAction(applicationId: string, data: any) {
  try {
    const res = await fetchApi<any>(`/applications/${applicationId}/interviews`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/candidates');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[scheduleInterviewAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to schedule interview' };
  }
}

export async function recordInterviewFeedbackAction(interviewId: string, data: any) {
  try {
    const res = await fetchApi<any>(`/interviews/${interviewId}/feedback`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/candidates');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[recordInterviewFeedbackAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to record interview feedback' };
  }
}

export async function getOffersAction(query: string = '') {
  try {
    const res = await fetchApi<any>('/offers?' + query);
    return res;
  } catch (err: any) {
    console.error('[getOffersAction] Failed:', err);
    return { items: [], total: 0 };
  }
}

export async function getOfferAction(id: string) {
  try {
    const res = await fetchApi<any>(`/offers/${id}`);
    return res;
  } catch (err: any) {
    console.error('[getOfferAction] Failed:', err);
    return null;
  }
}

export async function createOfferAction(applicationId: string, data: any) {
  try {
    const res = await fetchApi<any>(`/applications/${applicationId}/offers`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/candidates');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[createOfferAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to prepare offer' };
  }
}

export async function updateOfferAction(id: string, data: any) {
  try {
    const res = await fetchApi<any>(`/offers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/candidates');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[updateOfferAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to update offer' };
  }
}

export async function reviseOfferAction(id: string, data: any) {
  try {
    const res = await fetchApi<any>(`/offers/${id}/revise`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/candidates');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[reviseOfferAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to revise offer' };
  }
}

export async function submitOfferAction(id: string) {
  try {
    const res = await fetchApi<any>(`/offers/${id}/submit`, {
      method: 'POST',
    });
    revalidatePath('/settings/candidates');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[submitOfferAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to submit offer for approval' };
  }
}

export async function reviewOfferAction(id: string, data: { action: 'APPROVE' | 'REJECT'; approvalNotes?: string }) {
  try {
    const res = await fetchApi<any>(`/offers/${id}/review`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/candidates');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[reviewOfferAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to review offer' };
  }
}

export async function sendOfferAction(id: string) {
  try {
    const res = await fetchApi<any>(`/offers/${id}/send`, {
      method: 'POST',
    });
    revalidatePath('/settings/candidates');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[sendOfferAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to send offer' };
  }
}

export async function recordOfferResponseAction(
  id: string,
  data: { decision: 'ACCEPT' | 'DECLINE'; responseNotes?: string; declineReason?: string },
) {
  try {
    const res = await fetchApi<any>(`/offers/${id}/response`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/candidates');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[recordOfferResponseAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to record candidate response' };
  }
}

export async function withdrawOfferAction(id: string, data: { withdrawalReason: string }) {
  try {
    const res = await fetchApi<any>(`/offers/${id}/withdraw`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/candidates');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[withdrawOfferAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to withdraw offer' };
  }
}

export async function expireOfferAction(id: string) {
  try {
    const res = await fetchApi<any>(`/offers/${id}/expire`, {
      method: 'POST',
    });
    revalidatePath('/settings/candidates');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[expireOfferAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to mark offer as expired' };
  }
}

// ── Onboarding & Probation Actions ──────────────────────────────────────────

export async function getOnboardingReadyQueueAction() {
  try {
    return await fetchApi<any[]>('/onboarding/ready');
  } catch (err: any) {
    console.error('[getOnboardingReadyQueueAction] Failed:', err);
    return [];
  }
}

export async function getOnboardingCasesAction(params?: {
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
}) {
  try {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.search) query.set('search', params.search);
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));

    const qs = query.toString();
    return await fetchApi<any>(`/onboarding/cases${qs ? `?${qs}` : ''}`);
  } catch (err: any) {
    console.error('[getOnboardingCasesAction] Failed:', err);
    return { items: [], total: 0 };
  }
}

export async function getOnboardingCaseDetailAction(id: string) {
  try {
    return await fetchApi<any>(`/onboarding/cases/${id}`);
  } catch (err: any) {
    console.error('[getOnboardingCaseDetailAction] Failed:', err);
    return null;
  }
}

export async function createOnboardingCaseAction(data: {
  applicationId: string;
  targetJoiningDate: string;
  probationDurationMonths?: number;
  notes?: string;
}) {
  try {
    const res = await fetchApi<any>('/onboarding/cases', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/onboarding');
    revalidatePath('/settings/candidates');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[createOnboardingCaseAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to create onboarding case' };
  }
}

export async function updateOnboardingCaseAction(
  id: string,
  data: {
    targetJoiningDate?: string;
    confirmedJoiningDate?: string;
    probationDurationMonths?: number;
    notes?: string;
  },
) {
  try {
    const res = await fetchApi<any>(`/onboarding/cases/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/onboarding');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[updateOnboardingCaseAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to update onboarding case' };
  }
}

export async function uploadOnboardingDocumentAction(
  caseId: string,
  formData: FormData,
) {
  try {
    const res = await fetchApi<any>(`/onboarding/cases/${caseId}/documents`, {
      method: 'POST',
      body: formData,
    });
    revalidatePath('/settings/onboarding');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[uploadOnboardingDocumentAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to upload document' };
  }
}

export async function verifyOnboardingDocumentAction(
  caseId: string,
  docId: string,
  data: {
    status: 'VERIFIED' | 'REJECTED';
    verificationNotes?: string;
  },
) {
  try {
    const res = await fetchApi<any>(`/onboarding/cases/${caseId}/documents/${docId}/verify`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/onboarding');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[verifyOnboardingDocumentAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to verify document' };
  }
}

export async function createOnboardingTaskAction(
  caseId: string,
  data: {
    title: string;
    category: string;
    assignedToUserId?: string;
    dueDate?: string;
    notes?: string;
  },
) {
  try {
    const res = await fetchApi<any>(`/onboarding/cases/${caseId}/tasks`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/onboarding');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[createOnboardingTaskAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to create task' };
  }
}

export async function updateOnboardingTaskAction(
  caseId: string,
  taskId: string,
  data: {
    title?: string;
    category?: string;
    assignedToUserId?: string;
    dueDate?: string;
    status?: string;
    notes?: string;
  },
) {
  try {
    const res = await fetchApi<any>(`/onboarding/cases/${caseId}/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/onboarding');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[updateOnboardingTaskAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to update task' };
  }
}

export async function cancelOnboardingCaseAction(
  caseId: string,
  data: {
    status: 'WITHDRAWN' | 'NO_SHOW' | 'REJECTED';
    reason: string;
  },
) {
  try {
    const res = await fetchApi<any>(`/onboarding/cases/${caseId}/cancel`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/onboarding');
    revalidatePath('/settings/candidates');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[cancelOnboardingCaseAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to cancel onboarding case' };
  }
}

export async function finalizeOnboardingCaseAction(
  caseId: string,
  data: {
    confirmedJoiningDate: string;
    departmentId?: string;
    roleId?: string;
    jobTitle?: string;
    personalEmail?: string;
    phone?: string;
    dateOfBirth?: string;
    gender?: string;
    address?: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    emergencyContactRelation?: string;
    notes?: string;
  },
) {
  try {
    const res = await fetchApi<any>(`/onboarding/cases/${caseId}/finalize`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/onboarding');
    revalidatePath('/settings/employees');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[finalizeOnboardingCaseAction] Failed:', err);
    return {
      success: false,
      error: err?.message || 'Failed to finalize onboarding',
      blockers: (err as any)?.blockers || [],
    };
  }
}

export async function recordProbationReviewAction(
  employeeId: string,
  data: {
    reviewDate: string;
    outcome: 'CONFIRMED' | 'EXTENDED' | 'TERMINATED';
    extendedEndDate?: string;
    notes: string;
  },
) {
  try {
    const res = await fetchApi<any>(`/onboarding/employees/${employeeId}/probation/reviews`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/onboarding');
    revalidatePath('/settings/employees');
    return { success: true, data: res };
  } catch (err: any) {
    console.error('[recordProbationReviewAction] Failed:', err);
    return { success: false, error: err?.message || 'Failed to record probation review' };
  }
}

export async function getProbationReviewsAction(employeeId: string) {
  try {
    return await fetchApi<any>(`/onboarding/employees/${employeeId}/probation/reviews`);
  } catch (err: any) {
    console.error('[getProbationReviewsAction] Failed:', err);
    return null;
  }
}

// ── HR Phase 7: Performance Management Actions ──────────────────────────────

export async function getPerformanceDashboardAction() {
  return fetchApi<any>('/performance/dashboard');
}

export async function getPerformanceCyclesAction(params?: Record<string, string>) {
  const query = params ? '?' + new URLSearchParams(params).toString() : '';
  return fetchApi<any>(`/performance/cycles${query}`);
}

export async function createPerformanceCycleAction(data: any) {
  return toActionResult(async () => {
    const res = await fetchApi<any>('/performance/cycles', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/performance');
    return res;
  });
}

export async function updatePerformanceCycleAction(id: string, data: any) {
  return toActionResult(async () => {
    const res = await fetchApi<any>(`/performance/cycles/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/performance');
    return res;
  });
}

export async function getPerformanceGoalsAction(params?: Record<string, string>) {
  const query = params ? '?' + new URLSearchParams(params).toString() : '';
  return fetchApi<any>(`/performance/goals${query}`);
}

export async function createPerformanceGoalAction(data: any) {
  return toActionResult(async () => {
    const res = await fetchApi<any>('/performance/goals', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/performance');
    return res;
  });
}

export async function updatePerformanceGoalAction(id: string, data: any) {
  return toActionResult(async () => {
    const res = await fetchApi<any>(`/performance/goals/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/performance');
    return res;
  });
}

export async function getPerformanceReviewsAction(params?: Record<string, string>) {
  const query = params ? '?' + new URLSearchParams(params).toString() : '';
  return fetchApi<any>(`/performance/reviews${query}`);
}

export async function getPerformanceReviewDetailAction(id: string) {
  return fetchApi<any>(`/performance/reviews/${id}`);
}

export async function createPerformanceReviewAction(data: any) {
  return toActionResult(async () => {
    const res = await fetchApi<any>('/performance/reviews', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/performance');
    return res;
  });
}

export async function updateSelfReviewAction(id: string, data: { employeeComments: string }) {
  return toActionResult(async () => {
    const res = await fetchApi<any>(`/performance/reviews/${id}/self-review`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/performance');
    return res;
  });
}

export async function evaluatePerformanceReviewAction(id: string, data: any) {
  return toActionResult(async () => {
    const res = await fetchApi<any>(`/performance/reviews/${id}/evaluate`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/performance');
    return res;
  });
}

export async function finalizePerformanceReviewAction(id: string, data: any) {
  return toActionResult(async () => {
    const res = await fetchApi<any>(`/performance/reviews/${id}/finalize`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/performance');
    return res;
  });
}

export async function acknowledgePerformanceReviewAction(id: string, data: any) {
  return toActionResult(async () => {
    const res = await fetchApi<any>(`/performance/reviews/${id}/acknowledge`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/performance');
    return res;
  });
}

export async function amendPerformanceReviewAction(id: string, data: any) {
  return toActionResult(async () => {
    const res = await fetchApi<any>(`/performance/reviews/${id}/amend`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/performance');
    return res;
  });
}

export async function getPerformancePipsAction(params?: Record<string, string>) {
  const query = params ? '?' + new URLSearchParams(params).toString() : '';
  return fetchApi<any>(`/performance/pips${query}`);
}

export async function getPerformancePipDetailAction(id: string) {
  return fetchApi<any>(`/performance/pips/${id}`);
}

export async function createPerformancePipAction(data: any) {
  return toActionResult(async () => {
    const res = await fetchApi<any>('/performance/pips', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/performance');
    return res;
  });
}

export async function updatePerformancePipAction(id: string, data: any) {
  return toActionResult(async () => {
    const res = await fetchApi<any>(`/performance/pips/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/performance');
    return res;
  });
}

export async function transitionPerformancePipStatusAction(id: string, data: any) {
  return toActionResult(async () => {
    const res = await fetchApi<any>(`/performance/pips/${id}/transition`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/settings/performance');
    return res;
  });
}

export async function updatePipObjectiveStatusAction(pipId: string, objectiveId: string, status: string) {
  return toActionResult(async () => {
    const res = await fetchApi<any>(`/performance/pips/${pipId}/objectives/${objectiveId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    revalidatePath('/settings/performance');
    return res;
  });
}

/** The people the viewer may review, set goals for or put on a plan. */
export async function getPerformancePeopleAction(): Promise<TeamPerson[]> {
  const [user, people] = await Promise.all([
    getSession(),
    collectPages<TeamPerson>((cursor) => fetchApi<any>(`/employees?limit=${API_PAGE_LIMIT}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)),
  ]);
  return performanceTeam(people, user?.id, !!user?.permissions?.includes('performance.read.all'));
}

/** One Sales person's figures for a month; null for anyone outside Sales. */
export async function getSalesNumbersAction(month: string, userId: string): Promise<TeamRow | null> {
  const { data } = await fetchApi<{ data: SalesReport }>(`/analytics/sales-reports/overview?${new URLSearchParams({ month })}`);
  return data.rows.find((r) => r.id === userId) ?? null;
}
