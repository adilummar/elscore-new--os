'use server';

import { revalidatePath } from 'next/cache';

import { toActionResult } from '@/lib/api/action-result';
import { fetchApi } from '@/lib/api/client';

export interface WorkingHours {
  startTime: string;
  endTime: string;
  /** 0 = Sunday to 6 = Saturday. */
  workingDays: number[];
}

export async function saveWorkingHoursAction(hours: WorkingHours) {
  return toActionResult(async () => {
    const saved = await fetchApi<WorkingHours>('/working-hours', { method: 'PUT', body: JSON.stringify(hours) });
    revalidatePath('/settings/working-hours');
    revalidatePath('/dashboard');
    return saved;
  });
}
