"use client";

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Repeat } from 'lucide-react';
import { switchActiveRole } from '@/lib/api/active-role';
import { defaultActiveRole } from '@/lib/rbac/active-role';

/**
 * The switch for a person who holds several roles. Choosing one makes the whole app that role only: its dashboard, its menu,
 * and only its permissions on every request. After switching, the person lands on the dashboard of the new role.
 */
export function RoleSwitcher({ roles, activeRole, label }: { roles: string[]; activeRole: string | null; label: (role: string) => string }) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  const choose = React.useCallback((role: string, goHome = true) => {
    setError(null);
    startTransition(async () => {
      const res = await switchActiveRole(role);
      if (res.error) {
        setError(res.error);
        return;
      }
      if (goHome) router.push('/dashboard');
      router.refresh();
    });
  }, [router]);

  // Someone signed in before the switch existed, or whose chosen role was taken away, starts in their most senior role.
  const start = !activeRole ? defaultActiveRole(roles) : null;
  React.useEffect(() => {
    if (start) choose(start, false);
  }, [start, choose]);

  if (roles.length < 2) return null;

  return (
    <div className="flex items-center gap-1.5">
      <label htmlFor="role-switcher" className="sr-only">Working as</label>
      <Repeat className="hidden h-4 w-4 text-slate-500 sm:block" aria-hidden="true" />
      <select
        id="role-switcher"
        value={activeRole ?? ''}
        disabled={pending}
        onChange={(e) => {
          if (e.target.value !== activeRole) choose(e.target.value);
        }}
        className="h-9 max-w-[11rem] rounded-lg border border-slate-200 bg-white px-2 text-sm font-medium text-slate-800 shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-60"
        title="Switch the role you are working in"
      >
        {!activeRole && <option value="" disabled>Choose a role</option>}
        {roles.map((r) => (
          <option key={r} value={r}>{label(r)}</option>
        ))}
      </select>
      {error && <span role="alert" className="text-xs text-red-600">{error}</span>}
    </div>
  );
}
