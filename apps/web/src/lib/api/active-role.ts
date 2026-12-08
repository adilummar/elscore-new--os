'use server';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';

import { authCookieOptions } from '@/lib/auth/auth-cookie-options';
import { ACTIVE_ROLE_COOKIE, ACTIVE_ROLE_MAX_AGE } from '@/lib/rbac/active-role';

import { fetchApi } from './client';

/**
 * Switches the signed-in person to another of their roles. The role must be one they hold; every screen and every request
 * after this counts only that role's permissions.
 */
export async function switchActiveRole(role: string): Promise<{ error?: string }> {
  const me = await fetchApi<{ allRoles?: string[] }>('/auth/me', { skipGodView: true }).catch(() => null);
  if (!me?.allRoles?.includes(role)) return { error: 'You do not hold that role.' };
  cookies().set(ACTIVE_ROLE_COOKIE, role, authCookieOptions(ACTIVE_ROLE_MAX_AGE));
  revalidatePath('/', 'layout');
  return {};
}
