"use client";

import { fmtDateTimeMedium } from '@/lib/time';
import * as React from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';

function personName(user: any): string {
  const name = [user?.employee?.firstName, user?.employee?.lastName].filter(Boolean).join(' ');
  return name || user?.email || 'Unknown';
}

function fmt(date: string | Date) {
  return fmtDateTimeMedium(date);
}

function statusOf(fup: any): { label: string; variant: 'success' | 'danger' | 'warning' } {
  if (fup.status === 'COMPLETED') return { label: 'COMPLETED', variant: 'success' };
  if (fup.status === 'OVERDUE' || new Date(fup.scheduledAt) < new Date()) return { label: 'OVERDUE', variant: 'danger' };
  return { label: 'SCHEDULED', variant: 'warning' };
}

function historyDetail(fup: any): string {
  const created = `Created by ${personName(fup.createdByUser)} on ${fmt(fup.createdAt)}`;
  if (fup.status !== 'COMPLETED' || !fup.completedAt) return created;
  return `${created}\nCompleted by ${personName(fup.completedByUser)} on ${fmt(fup.completedAt)}`;
}

export function FollowUpHistory({ followUps }: { followUps: any[] }) {
  const items = [...(followUps || [])].sort(
    (a, b) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime(),
  );
  const completed = items.filter(f => f.status === 'COMPLETED').length;
  const open = items.length - completed;
  const rescheduled = items.reduce((n, f) => n + (f.rescheduleHistory?.length || 0), 0);

  return (
    <Card className="border-slate-200 shadow-sm">
      <CardHeader className="flex flex-row items-center justify-between py-4 bg-slate-50/50 border-b border-slate-100">
        <CardTitle>Follow-up History</CardTitle>
        <div className="flex items-center gap-2 text-xs">
          <Badge variant="default">Total {items.length}</Badge>
          <Badge variant="success">Completed {completed}</Badge>
          <Badge variant="warning">Open {open}</Badge>
          {rescheduled > 0 && <Badge variant="default">Reschedules {rescheduled}</Badge>}
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {items.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-8">No follow-ups recorded for this lead yet.</p>
        ) : (
          <ol className="divide-y divide-slate-100">
            {items.map(fup => {
              const st = statusOf(fup);
              return (
                <li key={fup.id} className="p-4 sm:p-5 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-800">{fup.businessId}</span>
                    <Badge variant={st.variant} className="text-[10px] px-1.5 py-0">{st.label}</Badge>
                    {fup.classification && <Badge variant="default" className="text-[10px] px-1.5 py-0">{fup.classification}</Badge>}
                    <span className="text-xs text-slate-500">Due {fmt(fup.scheduledAt)}</span>
                  </div>
                  {fup.remarks && (
                    <p className="text-sm text-slate-700 whitespace-pre-wrap">
                      <span className="font-medium text-slate-500">Plan: </span>{fup.remarks}
                    </p>
                  )}
                  {fup.status === 'COMPLETED' && (
                    <p className="text-sm text-slate-700 whitespace-pre-wrap">
                      <span className="font-medium text-slate-500">Outcome: </span>
                      {fup.completionRemarks || 'No notes recorded.'}
                    </p>
                  )}
                  {fup.rescheduleHistory?.length > 0 && (
                    <ul className="text-xs text-slate-500 space-y-0.5">
                      {fup.rescheduleHistory.map((r: any) => (
                        <li key={r.id}>
                          Rescheduled {fmt(r.previousScheduledAt)} → {fmt(r.newScheduledAt)}{r.reason ? `: ${r.reason}` : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                  {/* Only who. The exact times are on hover here, and in the lead's timeline. */}
                  <p className="text-xs text-slate-500" title={historyDetail(fup)}>
                    {fup.status === 'COMPLETED' && fup.completedByUser ? `Done by ${personName(fup.completedByUser)}` : `Added by ${personName(fup.createdByUser)}`}
                  </p>
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
