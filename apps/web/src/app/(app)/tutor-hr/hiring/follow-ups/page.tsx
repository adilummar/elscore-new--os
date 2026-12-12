"use client";

import { useCallback, useEffect, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { useAuth, usePermissions } from '@/components/providers/AuthProvider';
import { cn } from '@/lib/utils';
import { getFollowUpSummary, listFollowUps } from '../actions';
import { FOLLOW_UP_TABS } from '../follow-up-view';
import { FollowUpAction, FollowUpActionDialogs, FollowUpItem } from '../_components/FollowUps';
import { Empty, ErrorNote, NoAccess, PageHeader, SkeletonRows } from '../_components/kit';

type Tab = (typeof FOLLOW_UP_TABS)[number]['value'];

const EMPTY: Record<Tab, { title: string; hint: string }> = {
  OVERDUE: { title: 'Nothing overdue', hint: 'Follow-ups whose time has passed appear here until they are completed.' },
  TODAY: { title: 'Nothing else due today', hint: 'Add a follow-up from a candidate profile, or when you log a call.' },
  UPCOMING: { title: 'No upcoming follow-ups', hint: 'Follow-ups after today appear here.' },
  DONE: { title: 'No completed follow-ups yet', hint: 'Completed and cancelled follow-ups appear here.' },
};

export default function FollowUpsPage() {
  const { effectiveUser } = useAuth();
  const { hasPermission } = usePermissions();
  const [tab, setTab] = useState<Tab>('OVERDUE');
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [items, setItems] = useState<any[] | null>(null);
  const [summary, setSummary] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [active, setActive] = useState<{ kind: FollowUpAction; f: any } | null>(null);
  const canRead = hasPermission('tutor_lead.read');
  const canAct = hasPermission('tutor_lead.update');

  const load = useCallback(async () => {
    if (!canRead) return;
    setItems(null);
    const [l, s] = await Promise.all([listFollowUps(`view=${tab}&scope=${scope}`), getFollowUpSummary(`scope=${scope}`)]);
    if (l.ok) { setItems(l.data.items); setError(null); } else { setItems([]); setError(l.message); }
    if (s.ok) setSummary(s.data);
  }, [canRead, tab, scope]);
  useEffect(() => { load(); }, [load]);

  if (!canRead) return <NoAccess what="Follow-ups" />;
  const count = (t: Tab) => (t === 'DONE' || !summary ? null : summary[t.toLowerCase()]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Follow-ups"
        subtitle={scope === 'all' ? 'Follow-ups with candidates for the whole team.' : 'Your follow-ups with candidates. You get a reminder in notifications when one is due.'}
        actions={summary?.canSeeAll && (
          <div role="group" aria-label="Whose follow-ups" className="inline-flex rounded-md border border-slate-200 bg-white p-0.5">
            {(['mine', 'all'] as const).map((s) => (
              <button key={s} type="button" aria-pressed={scope === s} onClick={() => setScope(s)}
                className={cn('h-8 px-3 rounded text-sm font-medium', scope === s ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100')}>
                {s === 'mine' ? 'Mine' : 'Everyone'}
              </button>
            ))}
          </div>
        )}
      />
      {notice && <div role="status" className="rounded-md border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-800">{notice}</div>}
      <ErrorNote message={error} />

      <div role="tablist" aria-label="Follow-up views" className="flex gap-1 border-b border-slate-200 overflow-x-auto">
        {FOLLOW_UP_TABS.map((t) => {
          const n = count(t.value);
          return (
            <button key={t.value} role="tab" aria-selected={tab === t.value} onClick={() => setTab(t.value)}
              className={cn('px-4 h-10 text-sm font-medium border-b-2 -mb-px whitespace-nowrap inline-flex items-center gap-1.5',
                tab === t.value ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-600 hover:text-slate-900')}>
              {t.label}
              {n ? (
                <span className={cn('rounded-full px-1.5 text-xs tabular-nums', t.value === 'OVERDUE' ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-700')}>{n}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      <Card>
        {items === null ? <SkeletonRows rows={4} /> : items.length === 0 ? (
          <Empty title={EMPTY[tab].title} hint={EMPTY[tab].hint} />
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map((f) => (
              <FollowUpItem key={f.id} f={f} showCandidate canAct={canAct} onAction={(kind, x) => setActive({ kind, f: x })} />
            ))}
          </ul>
        )}
      </Card>

      <FollowUpActionDialogs active={active} currentUserId={effectiveUser?.id} onClose={() => setActive(null)} onDone={(m) => { setNotice(m ?? null); load(); }} />
    </div>
  );
}
