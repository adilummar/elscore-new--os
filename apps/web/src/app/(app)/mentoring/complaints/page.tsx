import * as React from 'react';
import { getSession } from '@/lib/api/auth';
import { ComplaintsWorkspaceClient } from './ComplaintsWorkspaceClient';

export default async function MentoringComplaintsPage() {
  const user = await getSession();
  const canHandle = !!user?.permissions?.includes('mentoring.complaint.handle');
  const canWork = !!user?.permissions?.includes('mentoring.stage.work');

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Complaints Workspace</h1>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-600">
            Complaints from parents, tutors and mentors. The Mentor handles those for assigned students, and the Mentoring Head answers those a Mentor raises. The 2-hour target applies to acknowledgement.
          </p>
        </div>
      </header>

      <ComplaintsWorkspaceClient canHandle={canHandle || canWork} />
    </div>
  );
}
