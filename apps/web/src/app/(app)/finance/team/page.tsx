import * as React from 'react';

import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import type { TeamHistoryRow, TeamView } from '@/lib/finance/team';

import { TeamPermissions } from './TeamPermissions';

/** Finance Head: what each Finance Manager and Executive may do, and every change made to it. */
export default async function FinanceTeamPage() {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  if (!access.canManageTeam) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">Only the Finance Head manages team permissions</h1>
        <p className="mt-2 text-sm text-slate-500">Ask the Finance Head if you need a permission changed.</p>
      </div>
    );
  }

  let view: TeamView | null = null;
  let history: TeamHistoryRow[] = [];
  let error: string | null = null;
  try {
    [view, history] = await Promise.all([financeApi.team(), financeApi.teamHistory()]);
  } catch (e) {
    error = e instanceof Error ? e.message : 'Could not load the team';
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Finance team</h1>
        <p className="mt-1 text-sm text-slate-500">
          What each Finance Manager and Executive can do. Their role sets the starting point; you can give a permission the role
          does not have, or take away one it does. Every change needs a reason and is kept in the history below.
        </p>
      </div>
      {error || !view ? (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">{error ?? 'Could not load the team'}</p>
      ) : (
        <TeamPermissions view={view} history={history} />
      )}
    </div>
  );
}
