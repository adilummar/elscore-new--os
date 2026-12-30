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
  pagination: { nextCursor: string | null; hasNextPage: boolean; limit: number; total?: number };
}

export async function getDistributionHistory(params: { date?: string; method?: string; page?: number; limit?: number }): Promise<DistributionPage> {
  const query = new URLSearchParams();
  if (params.date) query.append('date', params.date);
  if (params.method) query.append('method', params.method);
  if (params.page) query.append('page', String(params.page));
  if (params.limit) query.append('limit', String(params.limit));

  return fetchApi(`/round-robin/history?${query.toString()}`);
}
