import * as React from 'react';

import { getSession } from '@/lib/api/auth';
import { fetchApi } from '@/lib/api/client';

import type { WorkingHours } from './actions';
import { WorkingHoursForm } from './WorkingHoursForm';

export default async function WorkingHoursPage() {
  const user = await getSession();
  if (!(user?.permissions ?? []).includes('attendance.settings.manage')) {
    return <p className="py-16 text-center text-sm text-slate-600">Only the CEO and HR can change the working hours.</p>;
  }
  const hours = await fetchApi<WorkingHours>('/working-hours');
  return (
    <div className="max-w-xl space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">Working hours</h1>
      <WorkingHoursForm initial={hours} />
    </div>
  );
}
