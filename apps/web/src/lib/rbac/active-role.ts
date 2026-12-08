/**
 * A person with several roles works in one at a time. The chosen role code lives in this cookie and is sent to the API as
 * X-Active-Role, which then counts only that role's permissions. Nothing here grants anything: the API checks the person holds the role.
 */
export const ACTIVE_ROLE_COOKIE = 'activeRole';
export const ACTIVE_ROLE_HEADER = 'X-Active-Role';

/** How long the choice is kept: as long as a sign-in lasts. */
export const ACTIVE_ROLE_MAX_AGE = 7 * 24 * 60 * 60;

function rank(role: string): number {
  if (role === 'CEO') return 0;
  if (role === 'CO_FOUNDER') return 1;
  if (role.endsWith('_HEAD') || role.endsWith('_MANAGER')) return 2;
  return 3;
}

/**
 * The role a person with several starts in after signing in: the most senior one (CEO, then Co-Founder, then a head or
 * manager role), keeping the given order between equals. Null when there is nothing to choose between.
 */
export function defaultActiveRole(roles: readonly string[]): string | null {
  if (roles.length < 2) return null;
  return [...roles].map((role, i) => ({ role, i })).sort((a, b) => rank(a.role) - rank(b.role) || a.i - b.i)[0].role;
}
