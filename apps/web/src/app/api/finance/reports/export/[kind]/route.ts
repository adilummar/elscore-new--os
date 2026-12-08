import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';

const BASE_URL = process.env.API_URL || (process.env.NODE_ENV === 'development' ? 'http://localhost:3001/api/v1' : '');
const KINDS = new Set(['months', 'records']);

/** Downloads a report CSV with the signed-in person's session; the API checks finance.report.read. */
export async function GET(request: NextRequest, { params }: { params: { kind: string } }) {
  if (!KINDS.has(params.kind)) return new NextResponse('Not found', { status: 404 });
  const cookieStore = cookies();
  const token = cookieStore.get('accessToken')?.value;
  const godViewUserId = cookieStore.get('godViewUserId')?.value;
  if (!token) return new NextResponse('Unauthorized', { status: 401 });

  try {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (godViewUserId) headers['X-God-View-Target'] = godViewUserId;

    else if (cookieStore.get('activeRole')?.value) headers['X-Active-Role'] = cookieStore.get('activeRole')!.value;
    const query = request.nextUrl.searchParams.toString();
    const res = await fetch(`${BASE_URL}/finance/reports/export/${params.kind}${query ? `?${query}` : ''}`, { headers });
    if (!res.ok) return new NextResponse(`Could not create the file (${res.status})`, { status: res.status });

    const out = new Headers();
    out.set('Content-Type', 'text/csv; charset=utf-8');
    out.set('Content-Disposition', res.headers.get('Content-Disposition') ?? 'attachment; filename="finance.csv"');
    return new NextResponse(await res.arrayBuffer(), { status: 200, headers: out });
  } catch (err) {
    return new NextResponse(err instanceof Error ? err.message : 'Could not create the file', { status: 500 });
  }
}
