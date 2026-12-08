import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';

const BASE_URL = process.env.API_URL || (process.env.NODE_ENV === 'development' ? 'http://localhost:3001/api/v1' : '');
const UUID = /^[0-9a-f-]{36}$/i;

/** Opens a proof file. The API decides who may see it and sets the content type from the stored file. */
export async function GET(_request: NextRequest, { params }: { params: { id: string } }) {
  if (!UUID.test(params.id)) return new NextResponse('Not found', { status: 404 });
  const cookieStore = cookies();
  const token = cookieStore.get('accessToken')?.value;
  const godViewUserId = cookieStore.get('godViewUserId')?.value;
  if (!token) return new NextResponse('Unauthorized', { status: 401 });

  try {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (godViewUserId) headers['X-God-View-Target'] = godViewUserId;

    else if (cookieStore.get('activeRole')?.value) headers['X-Active-Role'] = cookieStore.get('activeRole')!.value;
    const res = await fetch(`${BASE_URL}/finance/documents/${params.id}`, { headers });
    if (!res.ok) return new NextResponse(res.status === 404 ? 'File not found' : `Could not open the file (${res.status})`, { status: res.status });

    const out = new Headers();
    for (const h of ['Content-Type', 'Content-Disposition', 'Content-Length', 'X-Content-Type-Options', 'Content-Security-Policy', 'Cache-Control']) {
      const v = res.headers.get(h);
      if (v) out.set(h, v);
    }
    return new NextResponse(res.body, { status: 200, headers: out });
  } catch {
    return new NextResponse('Could not open the file', { status: 500 });
  }
}
