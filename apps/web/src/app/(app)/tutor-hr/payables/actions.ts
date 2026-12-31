"use server";

import { fetchApi } from '@/lib/api/client';
import { plainError } from '@/lib/errors/plain-error';

/** Tutor payables server actions. Errors are returned as values so business messages reach the UI. */
export type ActionResult<T = any> = { ok: true; data: T } | { ok: false; message: string; code?: string };

async function run<T = any>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e: any) {
    return { ok: false, message: plainError(e), code: e?.code };
  }
}

const B = '/tutor-payables';
const json = (method: string, body?: unknown) => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), cache: 'no-store' as const });

export const listPayableRuns = () => run(() => fetchApi<any[]>(`${B}/runs`, { cache: 'no-store' }));
export const getPayableRun = (id: string) => run(() => fetchApi<any>(`${B}/runs/${id}`, { cache: 'no-store' }));
export const createPayableRun = (body: { periodStart: string; periodEnd: string; notes?: string }) => run(() => fetchApi<any>(`${B}/runs`, json('POST', body)));
export const finalizePayableRun = (id: string) => run(() => fetchApi<any>(`${B}/runs/${id}/finalize`, json('PATCH')));
export const cancelPayableRun = (id: string) => run(() => fetchApi<any>(`${B}/runs/${id}/cancel`, json('PATCH')));
