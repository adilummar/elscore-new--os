'use client';

import * as React from 'react';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Calendar, PhoneCall, Trophy, AlertTriangle } from 'lucide-react';
import { getFollowUpsSummary, getFollowUpsByCounsellor } from '../actions';
import { usePermissions } from '@/components/providers/AuthProvider';
import { FollowUpList } from './FollowUpList';
import { CreateFollowUpModal } from './CreateFollowUpModal';
import { showLoadError } from '@/lib/errors/notify';

type TabView = 'today' | 'upcoming' | 'overdue' | 'all';

type CounsellorRow = {
  userId: string | null;
  name: string;
  today: number;
  upcoming: number;
  overdue: number;
  completedToday: number;
  totalOpen: number;
};

export function FollowUpDashboardClient() {
  const [activeTab, setActiveTab] = React.useState<TabView>('today');
  const [summary, setSummary] = React.useState<{ today: number; upcoming: number; overdue: number; completedToday: number } | null>(null);
  const [isCreateOpen, setIsCreateOpen] = React.useState(false);
  const { hasPermission } = usePermissions();
  const canFilterByCounsellor = hasPermission('followup.read-all');
  const [ownerUserId, setOwnerUserId] = React.useState('');
  const [counsellors, setCounsellors] = React.useState<CounsellorRow[]>([]);

  const loadSummary = React.useCallback(async () => {
    try {
      const [data, breakdown] = await Promise.all([
        getFollowUpsSummary(ownerUserId || undefined),
        canFilterByCounsellor ? getFollowUpsByCounsellor() : Promise.resolve(null),
      ]);
      setSummary(data);
      if (breakdown) setCounsellors(breakdown);
    } catch (e) {
      showLoadError(e, 'Could not load the follow-up counts.');
    }
  }, [ownerUserId, canFilterByCounsellor]);

  React.useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  // Unassigned leads have no owner id, so they cannot be filtered on.
  const filterableCounsellors = counsellors.filter(c => c.userId);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
        {canFilterByCounsellor ? (
          <div className="flex items-center gap-2">
            <label htmlFor="followup-counsellor" className="text-sm font-medium text-slate-700">Counsellor</label>
            <select
              id="followup-counsellor"
              value={ownerUserId}
              onChange={e => setOwnerUserId(e.target.value)}
              className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700"
            >
              <option value="">All counsellors</option>
              {filterableCounsellors.map(c => (
                <option key={c.userId!} value={c.userId!}>{c.name} ({c.totalOpen})</option>
              ))}
            </select>
          </div>
        ) : <span />}
        {hasPermission('followup.create') && (
          <Button onClick={() => setIsCreateOpen(true)}>New Follow-up</Button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { title: 'Today', value: summary?.today ?? '--', icon: PhoneCall, color: 'text-blue-500' },
          { title: 'Upcoming', value: summary?.upcoming ?? '--', icon: Calendar, color: 'text-emerald-500' },
          { title: 'Overdue', value: summary?.overdue ?? '--', icon: AlertTriangle, color: 'text-red-500' },
          { title: 'Completed Today', value: summary?.completedToday ?? '--', icon: Trophy, color: 'text-emerald-500' },
        ].map((kpi, i) => (
          <Card key={i}>
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <kpi.icon className={`w-5 h-5 ${kpi.color}`} />
              </div>
              <div className="mt-4">
                <h3 className="text-3xl font-bold text-slate-900">{kpi.value}</h3>
                <p className="text-sm font-medium text-slate-500 mt-1">{kpi.title}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {canFilterByCounsellor && counsellors.length > 0 && (
        <div className="bg-white rounded-lg border border-slate-200 overflow-hidden shadow-sm">
          <div className="px-4 py-3 border-b border-slate-100 text-sm font-semibold text-slate-700">Follow-ups by counsellor</div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="text-left px-4 py-2 font-medium">Counsellor</th>
                  <th className="text-right px-4 py-2 font-medium">Today</th>
                  <th className="text-right px-4 py-2 font-medium">Upcoming</th>
                  <th className="text-right px-4 py-2 font-medium">Overdue</th>
                  <th className="text-right px-4 py-2 font-medium">Completed today</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {counsellors.map(c => {
                  const selectable = !!c.userId;
                  const selected = selectable && c.userId === ownerUserId;
                  return (
                    <tr
                      key={c.userId ?? 'unassigned'}
                      onClick={selectable ? () => setOwnerUserId(selected ? '' : c.userId!) : undefined}
                      className={`${selectable ? 'cursor-pointer hover:bg-slate-50' : ''} ${selected ? 'bg-brand-50' : ''}`}
                    >
                      <td className="px-4 py-2 font-medium text-slate-800">{c.name}</td>
                      <td className="px-4 py-2 text-right">{c.today}</td>
                      <td className="px-4 py-2 text-right">{c.upcoming}</td>
                      <td className={`px-4 py-2 text-right ${c.overdue > 0 ? 'text-red-600 font-semibold' : ''}`}>{c.overdue}</td>
                      <td className="px-4 py-2 text-right">{c.completedToday}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden shadow-sm">
        <div className="flex items-center overflow-x-auto border-b border-slate-200 hide-scrollbar">
          {(['today', 'upcoming', 'overdue', 'all'] as TabView[]).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-6 py-4 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
                activeTab === tab
                  ? 'border-brand-600 text-brand-700'
                  : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
              }`}
            >
              {tab.charAt(0).toUpperCase() + tab.slice(1)}
              {tab === 'overdue' && summary && summary.overdue > 0 && (
                <span className="ml-2 inline-flex items-center justify-center bg-red-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full min-w-[20px]">
                  {summary.overdue}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="p-0">
          <FollowUpList 
            view={activeTab} 
            ownerUserId={ownerUserId || undefined}
            onChange={() => loadSummary()} 
          />
        </div>
      </div>

      {isCreateOpen && (
        <CreateFollowUpModal 
          isOpen={isCreateOpen} 
          onClose={() => setIsCreateOpen(false)} 
          onSuccess={() => {
            setIsCreateOpen(false);
            loadSummary();
            // We would also need to refresh the list, but FollowUpList manages its own fetch. 
            // We can handle refresh via a context or simply forcing a key change if needed.
          }} 
        />
      )}
    </div>
  );
}
