"use server";

import { fetchApi } from '@/lib/api/client';
import { revalidatePath } from 'next/cache';
import { plainError } from '@/lib/errors/plain-error';

export async function getAttendanceStatusAction() {
  return fetchApi<any>('/attendance/status');
}

export async function getAttendanceHistoryAction() {
  return fetchApi<any>('/attendance/history');
}

export async function getDailySummaryAction() {
  return fetchApi<any>('/attendance/daily-summary');
}

export async function performAttendanceAction(actionStr: string, note?: string) {
  try {
    const res = await fetchApi<any>('/attendance/action', {
      method: 'POST',
      body: JSON.stringify({ action: actionStr, ...(note ? { note } : {}) }),
    });
    revalidatePath('/attendance');
    return { success: true, data: res };
  } catch (error: any) {
    return { success: false, error: plainError(error, 'Could not save this.') };
  }
}

export async function getTeamAttendanceAction(date: string) {
  return fetchApi<any>(`/attendance/team?date=${date}`);
}

export async function getAttendanceDashboardSummaryAction(date?: string, departmentId?: string) {
  const query = new URLSearchParams();
  if (date) query.set('date', date);
  if (departmentId && departmentId !== 'all') query.set('departmentId', departmentId);
  const qStr = query.toString();
  return fetchApi<any>(`/attendance/summary${qStr ? `?${qStr}` : ''}`);
}

export async function getAttendanceReportAction(params: {
  startDate?: string;
  endDate?: string;
  month?: string;
  departmentId?: string;
}) {
  const query = new URLSearchParams();
  if (params.startDate) query.set('startDate', params.startDate);
  if (params.endDate) query.set('endDate', params.endDate);
  if (params.month) query.set('month', params.month);
  if (params.departmentId && params.departmentId !== 'all') query.set('departmentId', params.departmentId);
  const qStr = query.toString();
  return fetchApi<any>(`/attendance/report${qStr ? `?${qStr}` : ''}`);
}

export async function correctAttendanceEventAction(eventId: string, sessionId: string, newTimestamp: string, reason: string) {
  const res = await fetchApi<any>(`/attendance/event/${eventId}/correct`, {
    method: 'PATCH',
    body: JSON.stringify({ sessionId, newTimestamp, reason }),
  });
  revalidatePath('/attendance/management');
  return res;
}

export async function getAttendanceSettingsAction() {
  return fetchApi<any>('/attendance/settings');
}

export async function updateAttendanceSettingsAction(data: any) {
  const res = await fetchApi<any>('/attendance/settings', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  revalidatePath('/settings/attendance');
  return res;
}
