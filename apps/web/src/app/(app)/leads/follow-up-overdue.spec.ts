/**
 * The Follow-ups tab must show an overdue follow-up. A background job moves a follow-up past its time from SCHEDULED to OVERDUE;
 * the tab used to ask only for SCHEDULED, so it said "No active follow-ups" and offered to create one, which the server then refused
 * because the overdue one was still open.
 */
const calls: string[] = [];
const replies: Record<string, unknown> = {};
jest.mock('@/lib/api/client', () => ({ fetchApi: jest.fn(async (path: string) => { calls.push(path); return replies[path]; }) }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));

import { getFollowUpsAction } from './actions';

const LEAD = 'lead-1';
const base = `/leads/${LEAD}/follow-ups?status=`;

describe('the lead Follow-ups tab list', () => {
  beforeEach(() => { calls.length = 0; for (const k of Object.keys(replies)) delete replies[k]; });

  it('includes an overdue follow-up, so it can be completed or rescheduled', async () => {
    replies[`${base}OVERDUE`] = { data: [{ id: 'f-old', status: 'OVERDUE', scheduledAt: '2026-12-10T11:15:00Z' }], pagination: {} };
    replies[`${base}SCHEDULED`] = { data: [], pagination: {} };
    const list = await getFollowUpsAction(LEAD);
    expect(calls.sort()).toEqual([`${base}OVERDUE`, `${base}SCHEDULED`]);
    expect(list.map((f: { id: string }) => f.id)).toEqual(['f-old']);
  });

  it('puts the earliest first, whatever its status, and accepts a bare list', async () => {
    replies[`${base}OVERDUE`] = [{ id: 'late', status: 'OVERDUE', scheduledAt: '2026-12-09T09:00:00Z' }];
    replies[`${base}SCHEDULED`] = { data: [{ id: 'next', status: 'SCHEDULED', scheduledAt: '2026-12-14T09:00:00Z' }] };
    expect((await getFollowUpsAction(LEAD)).map((f: { id: string }) => f.id)).toEqual(['late', 'next']);
  });

  it('is empty only when there is nothing open', async () => {
    replies[`${base}OVERDUE`] = { data: [] };
    replies[`${base}SCHEDULED`] = { data: [] };
    expect(await getFollowUpsAction(LEAD)).toEqual([]);
  });
});
