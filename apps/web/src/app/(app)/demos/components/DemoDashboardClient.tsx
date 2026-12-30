'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { usePermissions } from '@/components/providers/AuthProvider';
import { demoViewOf } from '@/components/dashboard/demo-home-view';
import { getDemosSummary } from '../actions';
import { DemoList } from './DemoList';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { BookDemoModal } from './BookDemoModal';
import { Sparkles, Users, Clock, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { showLoadError } from '@/lib/errors/notify';

export function DemoDashboardClient() {
  const { hasPermission } = usePermissions();
  const searchParams = useSearchParams();
  const router = useRouter();
  // A home tile or a sidebar link opens a queue directly with ?view=; the tab follows the address, also when only ?view= changes.
  const urlView = demoViewOf(searchParams?.get('view'));
  const [view, setViewState] = React.useState<string>(urlView);
  React.useEffect(() => setViewState(urlView), [urlView]);
  // Picking a tab puts it in the address, so the sidebar lights the matching link and Back returns to the previous tab.
  const setView = (next: string) => {
    setViewState(next);
    router.push(next === 'all' ? '/demos' : `/demos?view=${next}`, { scroll: false });
  };
  const [summary, setSummary] = React.useState<any>(null);
  const [isBookModalOpen, setIsBookModalOpen] = React.useState(false);

  React.useEffect(() => {
    async function loadSummary() {
      try {
        const res = await getDemosSummary();
        setSummary(res.data || res);
      } catch (err) {
        showLoadError(err, 'Could not load the demo counts.');
      }
    }
    loadSummary();
  }, []);

  interface QueueTab {
    id: string;
    label: string;
    highlight?: boolean;
    count?: number;
    alert?: boolean;
  }

  const queueTabs: QueueTab[] = [
    { id: 'all', label: 'All Demos' },
    { id: 'ready_for_sales', label: '★ Ready for Sales', highlight: true, count: summary?.readyForSales },
    { id: 'my_queue', label: 'My Queue', count: summary?.myQueue },
    { id: 'pending', label: 'No tutor', count: summary?.pending, alert: (summary?.pending || 0) > 0 },
    { id: 'unassigned', label: 'Unassigned', count: summary?.unassigned, alert: (summary?.unassigned || 0) > 0 },
    { id: 'overdue', label: 'Overdue', count: summary?.overdue, alert: (summary?.overdue || 0) > 0 },
    { id: 'today', label: 'Today', count: summary?.today },
    { id: 'upcoming', label: 'Upcoming', count: summary?.upcoming },
    { id: 'completed', label: 'Completed' },
  ];

  const canBook = hasPermission('demo.book');

  return (
    <div className="space-y-6">
      {/* Operations KPI Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {[
          {
            label: 'Ready for Sales',
            value: summary?.readyForSales,
            color: 'text-indigo-600',
            bg: 'bg-indigo-50/70',
            icon: Sparkles,
            border: 'border-indigo-100',
          },
          {
            label: 'Unassigned Queue',
            value: summary?.unassigned,
            color: 'text-amber-600',
            bg: 'bg-amber-50/70',
            icon: Users,
            border: 'border-amber-100',
          },
          {
            label: "Today's Schedule",
            value: summary?.today,
            color: 'text-blue-600',
            bg: 'bg-blue-50/70',
            icon: Clock,
            border: 'border-blue-100',
          },
          {
            label: 'Completed Today',
            value: summary?.completedToday,
            color: 'text-emerald-600',
            bg: 'bg-emerald-50/70',
            icon: CheckCircle2,
            border: 'border-emerald-100',
          },
          {
            label: 'Overdue Demos',
            value: summary?.overdue,
            color: 'text-rose-600',
            bg: 'bg-rose-50/70',
            icon: AlertTriangle,
            border: 'border-rose-100',
          },
        ].map((stat, i) => {
          const Icon = stat.icon;
          return (
            <div
              key={i}
              className={`bg-white rounded-xl border ${stat.border} p-4 shadow-sm flex items-center justify-between`}
            >
              <div>
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">{stat.label}</p>
                {summary ? (
                  <p className={`mt-1.5 text-2xl font-bold ${stat.color}`}>{stat.value ?? 0}</p>
                ) : (
                  <Skeleton className="h-8 w-14 mt-1.5" />
                )}
              </div>
              <div className={`w-10 h-10 rounded-xl ${stat.bg} ${stat.color} flex items-center justify-center shrink-0`}>
                <Icon className="w-5 h-5" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Main Operational Queues & Book Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="bg-slate-100 p-1 rounded-xl inline-flex flex-wrap gap-1">
          {queueTabs.map((t) => {
            const isSelected = view === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setView(t.id)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-white text-slate-900 shadow-sm font-semibold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
                } ${t.highlight && !isSelected ? 'text-indigo-600 font-semibold' : ''}`}
              >
                <span>{t.label}</span>
                {t.count !== undefined && t.count > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                      t.alert
                        ? 'bg-rose-100 text-rose-700'
                        : isSelected
                        ? 'bg-slate-200 text-slate-800'
                        : 'bg-slate-200/80 text-slate-700'
                    }`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {canBook && (
          <Button onClick={() => setIsBookModalOpen(true)} className="shrink-0">
            Book Demo
          </Button>
        )}
      </div>

      {/* Demos Table List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        <DemoList view={view} />
      </div>

      {canBook && (
        <BookDemoModal
          isOpen={isBookModalOpen}
          onClose={() => setIsBookModalOpen(false)}
          onSuccess={() => {
            setIsBookModalOpen(false);
            window.location.reload();
          }}
        />
      )}
    </div>
  );
}
