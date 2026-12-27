import * as React from 'react';
import { getSession } from '@/lib/api/auth';
import { ComplaintsWorkspaceClient } from './ComplaintsWorkspaceClient';

export default async function MentoringComplaintsPage() {
  const user = await getSession();
  const canHandle = !!user?.permissions?.includes('mentoring.complaint.handle');
  const canWork = !!user?.permissions?.includes('mentoring.stage.work');

  return <ComplaintsWorkspaceClient canHandle={canHandle || canWork} />;
}
