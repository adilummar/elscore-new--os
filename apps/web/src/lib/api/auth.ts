'use server';
import { cookies } from 'next/headers';

import { authCookieOptions } from '@/lib/auth/auth-cookie-options';
import { ACTIVE_ROLE_COOKIE, ACTIVE_ROLE_MAX_AGE, defaultActiveRole } from '@/lib/rbac/active-role';

import { fetchApi } from './client';
import { ApiUrlNotConfiguredError, resolveServerApiUrl } from './server-api-url';

export async function login(credentials: { email: string; password: string }): Promise<{ mustChangePassword?: boolean; error?: string }> {
  let apiBase: string;
  try {
    apiBase = resolveServerApiUrl();
  } catch (error) {
    if (error instanceof ApiUrlNotConfiguredError) {
      console.error('[CONFIG ERROR] API_URL is missing.');
      return { error: 'Unable to sign in because the service is not configured.' };
    }
    throw error;
  }
  
  let res;
  try {
    res = await fetch(`${apiBase}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(credentials),
    });
  } catch (fetchErr: any) {
    console.error('Fetch to NestJS completely failed:', fetchErr);
    return { error: 'Could not connect to server. Please try again.' };
  }

  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    console.error('API returned non-ok status:', res.status, errJson);
    const errData = errJson.message || errJson.data?.message || 'Invalid credentials. Please try again.';
    return { error: errData };
  }

  let json;
  try {
    json = await res.json();
  } catch {
    return { error: 'Unexpected server response. Please try again.' };
  }

  // NestJS TransformInterceptor wraps all responses: { data: {...}, timestamp: "..." }
  const data = json.data ?? json;

  const cookieStore = cookies();

  cookieStore.set('accessToken', data.accessToken, authCookieOptions(15 * 60));
  cookieStore.set('refreshToken', data.refreshToken, authCookieOptions(7 * 24 * 60 * 60));

  // A new sign-in always starts as the person who signed in: a God View left over from an expired session
  // would otherwise make every request act as that other user (or be refused for someone without God View).
  cookieStore.delete('godViewUserId');

  // A person with several roles starts in their most senior one; anyone else works with every role they hold, as before.
  cookieStore.delete(ACTIVE_ROLE_COOKIE);
  try {
    const meRes = await fetch(`${apiBase}/auth/me`, { headers: { Authorization: `Bearer ${data.accessToken}` }, cache: 'no-store' });
    const meJson = meRes.ok ? await meRes.json() : null;
    const start = defaultActiveRole((meJson?.data ?? meJson)?.allRoles ?? []);
    if (start) cookieStore.set(ACTIVE_ROLE_COOKIE, start, authCookieOptions(ACTIVE_ROLE_MAX_AGE));
  } catch {
    // Without the list the person signs in with every role; the switch in the header still works.
  }

  // Return data so client can decide where to navigate
  return {
    mustChangePassword: data.mustChangePassword ?? false,
  };
}

export async function logout() {
  const cookieStore = cookies();
  const refreshToken = cookieStore.get('refreshToken')?.value;

  if (refreshToken) {
    try {
      await fetchApi('/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken }),
      });
    } catch (e) {
      // Ignore logout errors
    }
  }

  cookieStore.delete('accessToken');
  cookieStore.delete('refreshToken');
  cookieStore.delete('godViewUserId');
  cookieStore.delete(ACTIVE_ROLE_COOKIE);
}

export async function getSession() {
  try {
    return await fetchApi<any>('/auth/me');
  } catch (error: any) {
    if (error.message === 'UNAUTHORIZED') {
      return null;
    }
    return null;
  }
}
