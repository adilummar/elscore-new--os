import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

import { authCookieOptions } from '@/lib/auth/auth-cookie-options';

const RETRIED = 'sessionRetried';

/** A path, not a full address: behind nginx, request.url is the address the server listens on (0.0.0.0:3000). */
const goTo = (path: string) => new NextResponse(null, { status: 303, headers: { Location: path, 'Cache-Control': 'no-store' } });

/**
 * Where the app layout sends someone whose sign-in was refused. An access token that has just run out can still be
 * renewed, so the first time only that is dropped and the middleware renews it. If the renewed one is refused too,
 * everything is cleared and the person signs in again.
 */
export async function GET() {
  const cookieStore = cookies();
  if (cookieStore.get('refreshToken')?.value && !cookieStore.get(RETRIED)?.value) {
    cookieStore.delete('accessToken');
    cookieStore.set(RETRIED, '1', authCookieOptions(30));
    return goTo('/dashboard');
  }
  for (const name of ['accessToken', 'refreshToken', 'godViewUserId', 'activeRole', RETRIED]) cookieStore.delete(name);
  return goTo('/login');
}
