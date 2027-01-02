'use server';

import { fetchApi } from '@/lib/api/client';
import { revalidatePath } from 'next/cache';
import { toActionResult } from '@/lib/api/action-result';
import { plainError } from '@/lib/errors/plain-error';

export async function getDemos(params: {
  view?: string;
  stage?: string;
  state?: string;
  status?: string;
  cursor?: string;
  limit?: number;
}) {
  const query = new URLSearchParams();
  if (params.view) query.set('view', params.view);
  if (params.stage) query.set('stage', params.stage);
  if (params.state) query.set('state', params.state);
  if (params.status) query.set('status', params.status);
  if (params.cursor) query.set('cursor', params.cursor);
  if (params.limit) query.set('limit', params.limit.toString());

  return fetchApi<any>(`/demos?${query.toString()}`);
}

export async function getTutorSuggestions(demoId: string) {
  return fetchApi<any>(`/demos/${demoId}/tutor-suggestions`);
}

export type TutorDetails = {
  id: string; name: string; email: string; phone: string | null; tutorCode: string | null; gender: string | null; experienceYears: number | null; bio: string | null;
  subjects: string[]; grades: string[]; curricula: string[]; languages: string[];
  qualifications: Array<{ name: string; institution: string; year: number | null }>;
  /** India time. 0 is Sunday. */
  weeklyHours: Array<{ day: number; start: string; end: string }>;
  demosCompleted: number;
};

export async function getTutorDetails(tutorId: string): Promise<LinkResult<TutorDetails>> {
  try {
    return { success: true, data: await fetchApi<TutorDetails>(`/demos/tutors/${encodeURIComponent(tutorId)}/details`) };
  } catch (err) {
    return { success: false, error: plainError(err, 'The tutor details could not be loaded.') };
  }
}

export async function getDemosSummary() {
  return fetchApi<any>('/demos/summary');
}

export async function getDemoById(id: string) {
  return fetchApi<any>(`/demos/${id}`);
}

export type DemoMeetingLink = { id: string; name: string; url: string; platform: string; isActive: boolean; updatedAt: string };
type LinkResult<T> = { success: true; data: T } | { success: false; error: string };

/** Saved meeting links. includeInactive only takes effect for people who manage them. */
export async function listMeetingLinks(includeInactive = false): Promise<LinkResult<DemoMeetingLink[]>> {
  try {
    return { success: true, data: await fetchApi<DemoMeetingLink[]>(`/demo-meeting-links${includeInactive ? '?includeInactive=true' : ''}`) };
  } catch (err: any) {
    return { success: false, error: plainError(err, 'The saved meeting links could not be loaded.') };
  }
}

export async function saveMeetingLink(
  id: string | null,
  data: { name?: string; url?: string; platform?: string; isActive?: boolean },
): Promise<LinkResult<DemoMeetingLink>> {
  try {
    const result = await fetchApi<DemoMeetingLink>(id ? `/demo-meeting-links/${id}` : '/demo-meeting-links', {
      method: id ? 'PATCH' : 'POST',
      body: JSON.stringify(data),
    });
    revalidatePath('/demos/meeting-links');
    return { success: true, data: result };
  } catch (err: any) {
    return { success: false, error: plainError(err, 'The meeting link could not be saved.') };
  }
}

/** Corrects a completed demo's report. Sales on the lead and the Demo team can do this until handover. */
export async function updateDemoReport(id: string, data: Record<string, unknown>) {
  try {
    const result = await fetchApi<{ id: string; changed: number }>(`/demos/${id}/report`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    revalidatePath(`/demos/${id}`);
    revalidatePath('/leads');
    return { success: true as const, data: result };
  } catch (err: any) {
    return { success: false as const, error: plainError(err, 'Could not save the report.') };
  }
}

/** The lead's status follows its demos, so the Sales pages must not keep an old copy. */
function demoStatusChanged(id: string) {
  revalidatePath('/demos');
  revalidatePath(`/demos/${id}`);
  revalidatePath('/leads', 'layout');
  revalidatePath('/sales');
}

export async function rescheduleDemo(id: string, data: any) {
  try {
    const result = await fetchApi<any>(`/demos/${id}/reschedule`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    demoStatusChanged(id);
    return { success: true, data: result };
  } catch (err: any) {
    return { success: false, error: plainError(err, 'Could not move the demo.') };
  }
}

/** The class language Sales entered when booking the demo; the Demo team can correct it until the student is handed over. */
export async function updateStudentLanguage(studentId: string, teachingLanguage: string, demoId?: string) {
  try {
    const result = await fetchApi<any>(`/students/${studentId}`, {
      method: 'PATCH',
      body: JSON.stringify({ teachingLanguage }),
    });
    if (demoId) revalidatePath(`/demos/${demoId}`);
    return { success: true, data: result };
  } catch (err: any) {
    return { success: false, error: plainError(err, 'Could not save the language.') };
  }
}

export async function editDemo(id: string, data: { studentId: string; requirementId: string }) {
  return toActionResult(async () => {
    const result = await fetchApi<any>(`/demos/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    revalidatePath('/demos');
    revalidatePath(`/demos/${id}`);
    return result;
  });
}

export async function cancelDemo(id: string, data: any) {
  const result = await fetchApi<any>(`/demos/${id}/cancel`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
  demoStatusChanged(id);
  return result;
}

export async function markNoShowDemo(id: string, data: { reason: string }): Promise<{ success: boolean; error?: string }> {
  try {
    await fetchApi<any>(`/demos/${id}/no-show`, { method: 'PATCH', body: JSON.stringify(data) });
    demoStatusChanged(id);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: plainError(err, 'Could not mark as no-show.') };
  }
}

/** sessionId limits the change to one subject session of the booking; without it every session gets this tutor. */
export async function assignTutor(id: string, tutorId: string, reason?: string, sessionId?: string) {
  try {
    const result = await fetchApi<any>(`/demos/${id}/assign`, {
      method: 'PATCH',
      body: JSON.stringify({ tutorId, ...(reason ? { reason } : {}), ...(sessionId ? { sessionId } : {}) }),
    });
    revalidatePath('/demos');
    revalidatePath(`/demos/${id}`);
    return { success: true, data: result };
  } catch (err: any) {
    return { success: false, error: plainError(err, 'Could not assign the tutor.') };
  }
}

export async function completeDemo(id: string, data: any) {
  const result = await fetchApi<any>(`/demos/${id}/complete`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
  demoStatusChanged(id);
  return result;
}

export async function searchTutors(query: string) {
  return fetchApi<any>(`/demos/tutors/search?search=${encodeURIComponent(query)}`);
}

export async function savePreparation(id: string, data: { preparationNotes: string }) {
  try {
    const result = await fetchApi<any>(`/demos/${id}/preparation`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    revalidatePath('/demos');
    revalidatePath(`/demos/${id}`);
    return { success: true, data: result };
  } catch (err: any) {
    return { success: false, error: plainError(err, 'Could not save the class guidelines.') };
  }
}

export async function recordMeetingLink(id: string, data: { meetingLink: string; meetingPlatform?: string; sessionId?: string; changeReason?: string }) {
  try {
    const result = await fetchApi<any>(`/demos/${id}/meeting-link`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    revalidatePath('/demos');
    revalidatePath(`/demos/${id}`);
    return { success: true, data: result };
  } catch (err: any) {
    return { success: false, error: plainError(err, 'Could not save the meeting link.') };
  }
}

/** The other open demos of the same family. Empty when they cannot be loaded: one demo can still be handled alone. */
export async function getFamilyDemos(id: string): Promise<any[]> {
  try {
    const result = await fetchApi<any>(`/demos/${id}/family`);
    return Array.isArray(result) ? result : result?.data ?? [];
  } catch {
    return [];
  }
}

const withOthers = (ids: string[]) => (ids.length > 0 ? `?with=${ids.map(encodeURIComponent).join(',')}` : '');

export async function getWhatsAppPreview(id: string, others: string[] = []) {
  try {
    const result = await fetchApi<any>(`/demos/${id}/whatsapp-preview${withOthers(others)}`);
    return { success: true, data: result };
  } catch (err: any) {
    return { success: false, error: plainError(err, 'Could not load the WhatsApp message.') };
  }
}

export async function recordWhatsAppOutreach(id: string, others: string[] = []) {
  try {
    const result = await fetchApi<any>(`/demos/${id}/whatsapp-share${withOthers(others)}`, {
      method: 'POST',
    });
    revalidatePath('/demos');
    revalidatePath(`/demos/${id}`);
    return { success: true, data: result };
  } catch (err: any) {
    return { success: false, error: plainError(err, 'Could not open WhatsApp.') };
  }
}

export async function recordParentReply(id: string, data: { reply: string; note?: string }) {
  try {
    const result = await fetchApi<any>(`/demos/${id}/parent-reply`, { method: 'PATCH', body: JSON.stringify(data) });
    demoStatusChanged(id);
    return { success: true, data: result };
  } catch (err: any) {
    return { success: false, error: plainError(err, 'Could not save what the parent said.') };
  }
}

export async function confirmParentMeeting(id: string, data: { confirmationChannel: string; confirmationNotes?: string }) {
  try {
    const result = await fetchApi<any>(`/demos/${id}/parent-confirmation`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    demoStatusChanged(id);
    return { success: true, data: result };
  } catch (err: any) {
    return { success: false, error: plainError(err, 'Could not save what the parent said.') };
  }
}

export async function reassignCoordinator(id: string, data: { coordinatorId: string; reason: string }) {
  try {
    const result = await fetchApi<any>(`/demos/${id}/reassign-coordinator`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
    revalidatePath('/demos');
    revalidatePath(`/demos/${id}`);
    return { success: true, data: result };
  } catch (err: any) {
    return { success: false, error: plainError(err, 'Could not change the coordinator.') };
  }
}

export async function getCoordinators() {
  return fetchApi<any>('/demos/coordinators/list');
}

