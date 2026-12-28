import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';

const BASE_URL = process.env.API_URL || (process.env.NODE_ENV === 'development' ? 'http://localhost:3001/api/v1' : '');

/** Passes the signed-in person's session to the API, which applies the same visibility rules as the student's payments. */
export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const cookieStore = cookies();
  const token = cookieStore.get('accessToken')?.value;
  const godViewUserId = cookieStore.get('godViewUserId')?.value;
  if (!token) return new NextResponse('Unauthorized', { status: 401 });

  try {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (godViewUserId) headers['X-God-View-Target'] = godViewUserId;
    else if (cookieStore.get('activeRole')?.value) headers['X-Active-Role'] = cookieStore.get('activeRole')!.value;

    const query = new URLSearchParams();
    for (const key of ['from', 'to']) {
      const value = request.nextUrl.searchParams.get(key);
      if (value) query.set(key, value);
    }
    const res = await fetch(`${BASE_URL}/finance/student-accounts/${encodeURIComponent(params.id)}/class-statement/pdf?${query}`, { headers });
    if (!res.ok) return new NextResponse(res.status === 404 ? 'Student not found' : `Could not create the PDF (${res.status})`, { status: res.status });

    const buffer = await res.arrayBuffer();
    const out = new Headers();
    out.set('Content-Type', 'application/pdf');
    out.set('Content-Disposition', res.headers.get('Content-Disposition') ?? 'attachment; filename="class-statement.pdf"');
    return new NextResponse(buffer, { status: 200, headers: out });
  } catch (err) {
    return new NextResponse(err instanceof Error ? err.message : 'Could not create the PDF', { status: 500 });
  }
}
