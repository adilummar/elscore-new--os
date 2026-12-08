import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  const cookieStore = cookies();
  cookieStore.delete('accessToken');
  cookieStore.delete('refreshToken');
  cookieStore.delete('godViewUserId');
  cookieStore.delete('activeRole');
  
  return NextResponse.redirect(new URL('/login', request.url));
}
