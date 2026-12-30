import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';

import { plainApiMessage } from '@/lib/errors/plain-error';

const BASE_URL = process.env.API_URL || (process.env.NODE_ENV === 'development' ? 'http://localhost:3001/api/v1' : '');

/** Forwards a proof upload to the API with the signed-in person's session. The API checks the file and who may upload. */
export async function POST(request: NextRequest) {
  const cookieStore = cookies();
  const token = cookieStore.get('accessToken')?.value;
  const godViewUserId = cookieStore.get('godViewUserId')?.value;
  if (!token) return NextResponse.json({ message: 'Sign in again to upload' }, { status: 401 });

  try {
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof Blob)) return NextResponse.json({ message: 'Choose a file to upload' }, { status: 400 });
    const body = new FormData();
    body.append('file', file, file instanceof File ? file.name : 'proof');

    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (godViewUserId) headers['X-God-View-Target'] = godViewUserId;

    else if (cookieStore.get('activeRole')?.value) headers['X-Active-Role'] = cookieStore.get('activeRole')!.value;
    const res = await fetch(`${BASE_URL}/finance/documents`, { method: 'POST', headers, body });
    const data = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
    if (!res.ok || !data) return NextResponse.json({ message: plainApiMessage(res.ok ? 502 : res.status, data?.message) }, { status: res.ok ? 502 : res.status });
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ message: 'The file could not be uploaded' }, { status: 500 });
  }
}
