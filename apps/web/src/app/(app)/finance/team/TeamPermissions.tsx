'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { TeamHistoryRow, TeamMember, TeamPermissionState, TeamView } from '@/lib/finance/team';
import { cn } from '@/lib/utils';

import { setTeamPermissionAction } from '../actions';

const STATE_LABEL: Record<TeamPermissionState, string> = { ROLE: 'As role', GRANT: 'Given', REMOVE: 'Taken away' };
const when = (v: string | null) => (v ? new Date(v).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

interface Pending {
  member: TeamMember;
  code: string;
  label: string;
  state: TeamPermissionState;
}

export function TeamPermissions({ view, history }: { view: TeamView; history: TeamHistoryRow[] }) {
  const router = useRouter();
  const [openId, setOpenId] = React.useState<string | null>(view.members[0]?.userId ?? null);
  const [pending, setPending] = React.useState<Pending | null>(null);
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const label = React.useMemo(() => {
    const m = new Map<string, string>();
    for (const g of view.catalog) for (const p of g.permissions) m.set(p.code, p.description ?? p.code);
    return m;
  }, [view.catalog]);

  const ask = (member: TeamMember, code: string, state: TeamPermissionState) => {
    setError(null);
    setReason('');
    setPending({ member, code, label: label.get(code) ?? code, state });
  };

  const save = async () => {
    if (!pending) return;
    setBusy(true);
    const res = await setTeamPermissionAction(pending.member.userId, { code: pending.code, state: pending.state, ...(reason.trim() ? { reason: reason.trim() } : {}) });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setPending(null);
    router.refresh();
  };

  if (view.members.length === 0) {
    return <p className="rounded-md border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">No Finance Managers or Executives yet.</p>;
  }

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        {view.members.map((member) => {
          const open = openId === member.userId;
          const perms = new Map(member.permissions.map((p) => [p.code, p]));
          return (
            <section key={member.userId} className="rounded-lg border border-slate-200 bg-white">
              <button
                type="button"
                onClick={() => setOpenId(open ? null : member.userId)}
                aria-expanded={open}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
              >
                <div>
                  <div className="font-medium text-slate-900">{member.name ?? member.email}</div>
                  <div className="text-xs text-slate-500">
                    {member.roles.map((r) => r.name).join(', ')}
                    {member.employeeNumber ? ` · ${member.employeeNumber}` : ''} · {member.email}
                  </div>
                </div>
                <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', member.changes ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600')}>
                  {member.changes ? `${member.changes} change${member.changes === 1 ? '' : 's'} from role` : 'Same as role'}
                </span>
              </button>
              {open && (
                <div className="border-t border-slate-100 px-4 py-3">
                  {view.catalog.map((group) => (
                    <div key={group.group} className="mb-4 last:mb-0">
                      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{group.group}</h3>
                      <table className="w-full text-sm">
                        <thead className="sr-only">
                          <tr><th>Permission</th><th>Role gives it</th><th>Can do now</th><th>Change</th></tr>
                        </thead>
                        <tbody>
                          {group.permissions.map(({ code, description }) => {
                            const p = perms.get(code);
                            if (!p) return null;
                            return (
                              <tr key={code} className="border-b border-slate-50 last:border-0">
                                <td className="py-1.5 pr-3">
                                  <div className="text-slate-800">{description ?? code}</div>
                                  <div className="font-mono text-[11px] text-slate-400">{code}</div>
                                  {p.state !== 'ROLE' && p.reason && <div className="text-xs text-amber-700">{STATE_LABEL[p.state]}: {p.reason}</div>}
                                </td>
                                <td className="w-28 py-1.5 text-xs text-slate-500">{p.fromRole ? 'Role gives it' : 'Not in role'}</td>
                                <td className="w-24 py-1.5">
                                  <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', p.effective ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-500')}>
                                    {p.effective ? 'Can' : 'Cannot'}
                                  </span>
                                </td>
                                <td className="w-40 py-1.5 text-right">
                                  {p.state !== 'ROLE' ? (
                                    <Button size="sm" variant="outline" onClick={() => ask(member, code, 'ROLE')}>Put back to role</Button>
                                  ) : p.fromRole ? (
                                    <Button size="sm" variant="outline" onClick={() => ask(member, code, 'REMOVE')}>Take away</Button>
                                  ) : (
                                    <Button size="sm" variant="outline" onClick={() => ask(member, code, 'GRANT')}>Give</Button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>

      <section>
        <h2 className="mb-2 text-lg font-semibold text-slate-900">History</h2>
        {history.length === 0 ? (
          <p className="text-sm text-slate-500">No changes yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white text-sm">
            {history.map((h) => (
              <li key={h.id} className="px-4 py-2">
                <span className="font-medium text-slate-900">{h.person}</span>{' '}
                <span className={h.effect === 'GRANT' ? 'text-emerald-700' : 'text-red-700'}>{h.effect === 'GRANT' ? 'was given' : 'lost'}</span>{' '}
                <span className="text-slate-800">{label.get(h.code) ?? h.code}</span>
                <div className="text-xs text-slate-500">
                  {when(h.setAt)} by {h.setBy}
                  {h.reason ? ` · ${h.reason}` : ''}
                  {h.endedAt ? ` · put back to role ${when(h.endedAt)} by ${h.endedBy}` : ' · still in place'}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Modal isOpen={!!pending} onClose={() => setPending(null)} size="md">
        {pending && (
          <div className="space-y-4 p-1">
            <h2 className="text-lg font-semibold text-slate-900">
              {pending.state === 'GRANT' ? 'Give' : pending.state === 'REMOVE' ? 'Take away' : 'Put back to role'}: {pending.label}
            </h2>
            <p className="text-sm text-slate-600">
              {pending.state === 'GRANT'
                ? `${pending.member.name ?? pending.member.email} will be able to do this although their role does not include it.`
                : pending.state === 'REMOVE'
                  ? `${pending.member.name ?? pending.member.email} will no longer be able to do this although their role includes it.`
                  : `${pending.member.name ?? pending.member.email} goes back to what their role gives for this permission.`}
            </p>
            {pending.state !== 'ROLE' && (
              <label className="block text-sm">
                <span className="font-medium text-slate-700">Reason</span>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  maxLength={500}
                  className="mt-1 w-full rounded-md border border-slate-300 p-2 text-sm"
                  placeholder="For example: covering expense checks while the Finance Manager is on leave"
                />
              </label>
            )}
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setPending(null)} disabled={busy}>Cancel</Button>
              <Button onClick={save} disabled={busy} blockedReason={pending.state !== 'ROLE' && !reason.trim() && 'Write a reason first.'}>{busy ? 'Saving…' : 'Save'}</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
