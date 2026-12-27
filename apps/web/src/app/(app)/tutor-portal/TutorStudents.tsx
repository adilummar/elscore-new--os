"use client";

import * as React from 'react';
import Link from 'next/link';
import { CalendarClock, ChevronRight, Search } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { cn } from '@/lib/utils';
import { Banner, Empty, FOCUS, ListSkeleton, PANEL, PageHeader, QueueTabs, StatusChip } from '../mentoring/mentoring-ui';
import { todayIso } from '../tutors/[id]/TutorTimetable';
import { tutorPortalApi } from './client';
import { STATUS, STUDENTS_HREF, StudentRow, findStudents, initials, levelOf, nextClassText, subjectsOf } from './students-view';

export function Avatar({ name, large = false }: { name: string; large?: boolean }) {
  return <span aria-hidden="true" className={cn('inline-flex shrink-0 items-center justify-center rounded-full bg-brand-50 font-semibold text-brand-800', large ? 'h-14 w-14 text-lg' : 'h-11 w-11 text-sm')}>{initials(name)}</span>;
}

export function StudentCard({ s, today }: { s: StudentRow; today: string }) {
  const status = STATUS[s.status];
  return (
    <Link href={`${STUDENTS_HREF}/${s.id}`} className={cn(PANEL, FOCUS, 'group flex h-full flex-col p-4 transition-shadow hover:shadow-floating')} data-testid="student-card">
      <span className="flex items-start gap-3">
        <Avatar name={s.name} />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-base font-semibold text-slate-900">{s.name}</span>
          <span className="block text-sm text-slate-600">{levelOf(s) || 'Grade not set'}</span>
        </span>
      </span>
      <span className="mt-3 flex flex-wrap items-center gap-1.5">
        <StatusChip tone={status.tone}>{status.label}</StatusChip>
        {s.subjects.map((x) => <span key={x.id} className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-800">{x.name}</span>)}
      </span>
      <span className="mt-auto flex items-center gap-2 pt-3 text-sm text-slate-700">
        <CalendarClock className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
        <span className="min-w-0 flex-1"><span className="sr-only">Next class </span>{nextClassText(s.nextClass, today)}</span>
        <ChevronRight className="h-4 w-4 shrink-0 text-slate-600 transition-transform motion-safe:group-hover:translate-x-0.5" aria-hidden="true" />
      </span>
    </Link>
  );
}

export function StudentList({ rows, today }: { rows: readonly StudentRow[]; today: string }) {
  const [search, setSearch] = React.useState('');
  const [subject, setSubject] = React.useState('');
  const subjects = subjectsOf(rows);
  const shown = findStudents(rows, search, subject);
  if (rows.length === 0) return <Empty title="No students yet">Students appear here once a Mentor assigns you to them.</Empty>;
  return (
    <div className="space-y-4">
      <div className="relative max-w-sm">
        <label htmlFor="student-search" className="sr-only">Search students by name</label>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600" aria-hidden="true" />
        <Input id="student-search" type="search" className="h-11 pl-9" placeholder="Search by name" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {subjects.length > 1 && (
        <QueueTabs label="Subject" value={subject} onChange={setSubject}
          items={[{ key: '', label: 'All', count: rows.length }, ...subjects.map((x) => ({ key: x.id, label: x.name, count: findStudents(rows, '', x.id).length }))]} />
      )}
      <p role="status" className="text-sm text-slate-600">{shown.length} {shown.length === 1 ? 'student' : 'students'}</p>
      {shown.length === 0 ? <Empty title="No student matches" /> : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{shown.map((s) => <li key={s.id}><StudentCard s={s} today={today} /></li>)}</ul>
      )}
    </div>
  );
}

/** Every student the signed-in tutor teaches now. */
export function TutorStudents() {
  const [rows, setRows] = React.useState<StudentRow[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const load = React.useCallback(() => {
    setError(null);
    tutorPortalApi('/tutor-portal/students').then(setRows).catch((e: unknown) => setError(e instanceof Error && e.message ? e.message : 'Your students could not be loaded.'));
  }, []);
  React.useEffect(load, [load]);
  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
      <PageHeader title="My students" />
      {error && <Banner tone="error" onRetry={load}>{error}</Banner>}
      {!rows && !error && <ListSkeleton label="Loading your students" />}
      {rows && <StudentList rows={rows} today={todayIso()} />}
    </div>
  );
}
