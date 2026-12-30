'use server';

import { fetchApi } from '@/lib/api/client';
import { revalidatePath } from 'next/cache';

export async function getFollowUpsSummary(ownerUserId?: string) {
  const query = ownerUserId ? `?ownerUserId=${encodeURIComponent(ownerUserId)}` : '';
  return fetchApi<any>(`/follow-ups/summary${query}`);
}

export async function getFollowUpsByCounsellor() {
  return fetchApi<any[]>('/follow-ups/by-counsellor');
}

export async function getFollowUps(params: {
  view?: 'today' | 'upcoming' | 'overdue' | 'all';
  status?: string;
  ownerUserId?: string;
  page?: number;
  limit?: number;
}) {
  const query = new URLSearchParams();
  if (params.view) query.set('view', params.view);
  if (params.status) query.set('status', params.status);
  if (params.ownerUserId) query.set('ownerUserId', params.ownerUserId);
  if (params.page) query.set('page', params.page.toString());
  if (params.limit) query.set('limit', params.limit.toString());

  return fetchApi<any>(`/follow-ups?${query.toString()}`);
}

export async function completeFollowUp(leadId: string, id: string, data: any) {
  const result = await fetchApi<any>(`/leads/${leadId}/follow-ups/${id}/complete`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
  revalidatePath('/follow-ups');
  revalidatePath(`/leads/${leadId}`);
  return result;
}

export async function rescheduleFollowUp(leadId: string, id: string, data: any) {
  const result = await fetchApi<any>(`/leads/${leadId}/follow-ups/${id}/reschedule`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
  revalidatePath('/follow-ups');
  revalidatePath(`/leads/${leadId}`);
  return result;
}

export async function deleteFollowUp(leadId: string, id: string) {
  await fetchApi<any>(`/leads/${leadId}/follow-ups/${id}`, { method: 'DELETE' });
  revalidatePath('/follow-ups');
  revalidatePath(`/leads/${leadId}`);
}

export async function createFollowUp(leadId: string, data: any) {
  const result = await fetchApi<any>(`/leads/${leadId}/follow-ups`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
  revalidatePath('/follow-ups');
  revalidatePath(`/leads/${leadId}`);
  return result;
}

export async function searchLeads(query: string) {
  return fetchApi<any>(`/leads?search=${encodeURIComponent(query)}&limit=5`);
}
