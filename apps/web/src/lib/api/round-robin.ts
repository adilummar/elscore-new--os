'use server';

import { fetchApi } from './client';

export interface DistributionEvent {
  id: string;
  assignedAt: string;
  method: string;
  reason: string | null;
  lead: { id: string; businessId: string; name: string };
  from: string | null;
  to: string | null;
  by: string | null;
}

export interface DistributionPage {
  data: DistributionEvent[];
  pagination: { nextCursor: string | null; hasNextPage: boolean; limit: number };
}

export async function getDistributionHistory(params: { date?: string; method?: string; cursor?: string | null }): Promise<DistributionPage> {
  const query = new URLSearchParams();
  if (params.date) query.append('date', params.date);
  if (params.method) query.append('method', params.method);
  if (params.cursor) query.append('cursor', params.cursor);

  return fetchApi(`/round-robin/history?${query.toString()}`);
}
