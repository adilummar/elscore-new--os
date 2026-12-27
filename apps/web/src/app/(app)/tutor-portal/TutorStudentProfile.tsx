"use client";

import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { formatDate } from '../mentoring/learning-plan-view';
import { Banner, Empty, FOCUS, ListSkeleton, PANEL, ProgressBar, QueueTabs, Section, StatusChip } from '../mentoring/mentoring-ui';
import { formatRange } from '../mentoring/tutor-availability';
import { todayIso } from '../tutors/[id]/TutorTimetable';
import { Avatar } from './TutorStudents';
import { tutorPortalApi } from './client';
import { MonthlyPlan, STATUS, STUDENTS_HREF, StudentProfile, SubjectDetail, classDayText, levelOf, linesOf, nextClassText, planDates, planTime } from './students-view';

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs text-slate-600">{label}</dt><dd className="mt-0.5 break-words text-sm font-medium text-slate-900">{children}</dd></div>;
}

/** What the Mentor wrote: one line is a sentence, several lines are a list. */
function PlanText({ title, text }: { title: string; text: string }) {
  const lines = linesOf(text);
  if (lines.length === 0) return null;
  return (
    <div>
      <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
      {lines.length === 1
        ? <p className="mt-1 break-words text-sm leading-relaxed text-slate-700">{lines[0]}</p>
        : <ul className="mt-1 list-disc space-y-1 break-words pl-5 text-sm leading-relaxed text-slate-700 marker:text-brand-600">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
    </div>
  );
}

export function PlanCard({ plan, today }: { plan: MonthlyPlan | null; today: string }) {
  if (!plan) return <Empty title="No plan yet" testId="no-plan">Your Mentor is preparing it.</Empty>;
  const time = planTime(plan, today);
  return (
    <div className={`${PANEL} space-y-5 p-4 sm:p-5`} data-testid="monthly-plan">
      {plan.updating && <Banner tone="info">Your Mentor is updating this plan. This is the last approved version.</Banner>}
      <div className="space-y-2">
        <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm">
          <p className="font-medium text-slate-900">{planDates(plan)}</p>
          {time && <p className="tabular-nums text-slate-600">{time.text}</p>}
        </div>
        {time && <ProgressBar percent={time.percent} label="Plan time passed" />}
      </div>
      <PlanText title="Plan" text={plan.description} />
      <PlanText title="Topics to cover" text={plan.topics} />
      <div className="grid gap-5 sm:grid-cols-2 [&:empty]:hidden">
        <PlanText title="Objectives" text={plan.objectives} />
        <PlanText title="Expected outcomes" text={plan.outcomes} />
      </div>
    </div>
  );
}

export function SubjectPanel({ s, studentGrade, today }: { s: SubjectDetail; studentGrade: string | null; today: string }) {
  return (
    <div className="grid items-start gap-6 lg:grid-cols-3" data-testid="subject-panel">
      <Section title={`${s.name} monthly plan`} className="lg:col-span-2"><PlanCard plan={s.plan} today={today} /></Section>
      <Section title="Class times">
        <div className={`${PANEL} divide-y divide-slate-100`}>
          <dl className="grid grid-cols-2 gap-3 px-4 py-3 lg:grid-cols-1">
            <Fact label="Next class">{nextClassText(s.nextClass, today)}</Fact>
            {s.startDate && <Fact label={s.startDate > today ? 'Classes start' : 'Teaching since'}>{formatDate(s.startDate)}</Fact>}
            {s.grade && s.grade !== studentGrade && <Fact label="Level">{s.grade}</Fact>}
          </dl>
          {s.sessions.length > 0 && (
            <ul aria-label="Regular class times">
              {s.sessions.map((t, i) => (
                <li key={i} className="flex flex-wrap justify-between gap-x-3 px-4 py-2.5 text-sm"><span className="font-medium text-slate-900">{classDayText(t)}</span><span className="tabular-nums text-slate-700">{formatRange(t.startMinute, t.endMinute)}</span></li>
              ))}
            </ul>
          )}
        </div>
      </Section>
    </div>
  );
}

export function ProfileView({ p, today }: { p: StudentProfile; today: string }) {
  const [chosen, setChosen] = React.useState(p.subjectDetails[0]?.id ?? '');
  const subject = p.subjectDetails.find((s) => s.id === chosen) ?? p.subjectDetails[0];
  const status = STATUS[p.status];
  return (
    <div className="space-y-6">
      <header className={`${PANEL} p-4 sm:p-5`}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <Avatar name={p.name} large />
          <div className="mr-auto min-w-0">
            <h1 className="break-words text-2xl font-semibold tracking-tight text-slate-900">{p.name}</h1>
            <p className="text-sm text-slate-600">{levelOf(p) || 'Grade not set'}</p>
          </div>
          <StatusChip tone={status.tone}>{status.label}</StatusChip>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-slate-100 pt-4 sm:grid-cols-4">
          <Fact label="Mentor">{p.mentorName ?? 'Not assigned'}</Fact>
          <Fact label="Monthly review">{p.reviewDate ? formatDate(p.reviewDate) : 'Not scheduled'}</Fact>
          <Fact label="Teaching language">{p.language || 'Not set'}</Fact>
          <Fact label="School">{p.school?.trim() || 'Not set'}</Fact>
        </dl>
      </header>
      {p.subjectDetails.length > 1 && <QueueTabs label="Subjects you teach" value={subject.id} onChange={setChosen} items={p.subjectDetails.map((s) => ({ key: s.id, label: s.name }))} />}
      {subject && <SubjectPanel key={subject.id} s={subject} studentGrade={p.grade} today={today} />}
    </div>
  );
}

/** One of the signed-in tutor's students. The API answers "Student not found" for anyone else's. */
export function TutorStudentProfile({ id }: { id: string }) {
  const [profile, setProfile] = React.useState<StudentProfile | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const load = React.useCallback(() => {
    setError(null);
    tutorPortalApi(`/tutor-portal/students/${id}`).then(setProfile).catch((e: unknown) => setError(e instanceof Error && e.message ? e.message : 'This student could not be loaded.'));
  }, [id]);
  React.useEffect(load, [load]);
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6">
      <Link href={STUDENTS_HREF} className={`inline-flex min-h-11 items-center gap-1.5 rounded text-sm font-medium text-slate-700 hover:text-slate-900 ${FOCUS}`}><ArrowLeft className="h-4 w-4" aria-hidden="true" />My students</Link>
      {error && <Banner tone="error" onRetry={load}>{error}</Banner>}
      {!profile && !error && <ListSkeleton label="Loading the student" />}
      {profile && <ProfileView p={profile} today={todayIso()} />}
    </div>
  );
}
