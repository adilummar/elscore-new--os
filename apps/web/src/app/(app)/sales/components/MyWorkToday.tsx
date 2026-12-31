import * as React from 'react';

import { Alert } from '@/components/ui/Alert';
import { plainError } from '@/lib/errors/plain-error';
import { fetchApi } from '@/lib/api/client';

import { TodaysWorkspace } from './TodaysWorkspace';
import type { WorkItem } from './todays-work';

/** Today's workspace of a Sales Counsellor: the work on their own leads. */
export async function MyWorkToday() {
  let work: { date: string; items: WorkItem[] };
  try {
    work = await fetchApi<{ data: { date: string; items: WorkItem[] } }>('/analytics/sales-reports/today/my-work').then((r) => r.data);
  } catch (e) {
    return <Alert variant="error">{plainError(e, 'Today\'s workspace did not load. Refresh the page.')}</Alert>;
  }
  return <TodaysWorkspace own date={work.date} items={work.items} />;
}
