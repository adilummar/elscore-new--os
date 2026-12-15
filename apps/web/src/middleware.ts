import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

import { resolveServerApiUrl } from '@/lib/api/server-api-url';
import { authCookieOptions } from '@/lib/auth/auth-cookie-options';
import { unwrapRefreshPayload } from '@/lib/auth/unwrap-refresh-payload';

export async function middleware(request: NextRequest) {
  const accessToken = request.cookies.get('accessToken')?.value;
  const refreshToken = request.cookies.get('refreshToken')?.value;
  const isAuthPage = request.nextUrl.pathname.startsWith('/login') || request.nextUrl.pathname.startsWith('/setup-password');
  
  // Public assets
  if (request.nextUrl.pathname.startsWith('/_next') || request.nextUrl.pathname.startsWith('/favicon.ico')) {
    return NextResponse.next();
  }

  // The sign-in form posts to its own page (a Server Action). Let that post through untouched: a redirect here
  // (old session still in the cookies, or a failed token refresh) makes the action return nothing, and the page
  // showed "Cannot read properties of undefined (reading 'error')". Signing in replaces the cookies anyway.
  if (isAuthPage && request.method !== 'GET' && request.method !== 'HEAD') {
    return NextResponse.next();
  }

  // If no tokens at all and trying to access protected route
  if (!accessToken && !refreshToken && !isAuthPage) {
    return NextResponse.redirect(new URL('/login', request.url), 303);
  }

  // If we have no access token but have a refresh token, we should refresh it
  if (!accessToken && refreshToken) {
    try {
      let apiUrl: string;
      try {
        apiUrl = resolveServerApiUrl();
      } catch {
        console.error('[CONFIG ERROR] API_URL is missing.');
        const response = NextResponse.redirect(new URL('/login', request.url), 303);
        response.cookies.delete('accessToken');
        response.cookies.delete('refreshToken');

        // A God View target set in the old session must never carry into the next sign-in.

        response.cookies.delete('godViewUserId');
        return response;
      }

      const res = await fetch(`${apiUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken })
      });

      if (res.ok) {
        const json = await res.json();
        const data = unwrapRefreshPayload(json);
        if (!data.accessToken) {
          const response = NextResponse.redirect(new URL('/login', request.url), 303);
          response.cookies.delete('accessToken');
          response.cookies.delete('refreshToken');

          // A God View target set in the old session must never carry into the next sign-in.

          response.cookies.delete('godViewUserId');
          return response;
        }
        // Seamlessly continue the request with new cookies
        const requestHeaders = new Headers(request.headers);
        
        // Reconstruct the Cookie header with the new tokens
        const currentCookies = request.cookies.getAll()
          .filter(c => c.name !== 'accessToken' && c.name !== 'refreshToken')
          .map(c => `${c.name}=${c.value}`);
          
        currentCookies.push(`accessToken=${data.accessToken}`);
        if (data.refreshToken) {
          currentCookies.push(`refreshToken=${data.refreshToken}`);
        }
        
        requestHeaders.set('Cookie', currentCookies.join('; '));

        const response = NextResponse.next({
          request: {
            headers: requestHeaders,
          },
        });
        
        response.cookies.set('accessToken', data.accessToken, authCookieOptions(15 * 60));

        if (data.refreshToken) {
          response.cookies.set('refreshToken', data.refreshToken, authCookieOptions(7 * 24 * 60 * 60));
        }
        
        return response;
      } else {
        // Failed to refresh, redirect to login. A locked-out tutor sees why (without the reason).
        const body = await res.json().catch(() => ({}));
        const inactive = body?.code === 'ACCOUNT_NOT_ACTIVE';
        const response = NextResponse.redirect(new URL(inactive ? '/login?notice=account-inactive' : '/login', request.url), 303);
        response.cookies.delete('accessToken');
        response.cookies.delete('refreshToken');

        // A God View target set in the old session must never carry into the next sign-in.

        response.cookies.delete('godViewUserId');
        return response;
      }
    } catch (error) {
      // Failed to refresh, redirect to login
      const response = NextResponse.redirect(new URL('/login', request.url), 303);
      response.cookies.delete('accessToken');
      response.cookies.delete('refreshToken');

      // A God View target set in the old session must never carry into the next sign-in.

      response.cookies.delete('godViewUserId');
      return response;
    }
  }

  // If authenticated and trying to access login page
  if (accessToken && request.nextUrl.pathname.startsWith('/login')) {
    return NextResponse.redirect(new URL('/dashboard', request.url), 303);
  }

  // Root redirect
  if (request.nextUrl.pathname === '/') {
    return NextResponse.redirect(new URL('/dashboard', request.url), 303);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};