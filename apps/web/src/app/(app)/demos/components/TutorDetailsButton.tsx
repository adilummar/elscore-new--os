'use client';

import * as React from 'react';
import { createPortal } from 'react-dom';

import { TutorComplaints } from '@/components/tutor/TutorComplaints';
import { Modal } from '@/components/ui/Modal';
import { Skeleton } from '@/components/ui/Skeleton';
import { plainWords } from '@/lib/plain-words';
import { fmtClock } from '@/lib/time';

import { getTutorDetails, type TutorDetails } from '../actions';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Days with the same hours share one line, Monday first. */
export function hoursByDay(hours: TutorDetails['weeklyHours']): Array<{ days: string; hours: string }> {
  const lines = new Map<string, string[]>();
  for (const day of [1, 2, 3, 4, 5, 6, 0]) {
    const text = hours.filter((h) => h.day === day).map((h) => `${fmtClock(h.start)} to ${fmtClock(h.end)}`).join(', ');
    if (text) lines.set(text, [...(lines.get(text) ?? []), DAYS[day]]);
  }
  return [...lines].map(([text, days]) => ({ days: days.length === 7 ? 'Every day' : days.join(', '), hours: text }));
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="py-2.5 sm:grid sm:grid-cols-3 sm:gap-3">
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className="min-w-0 break-words text-sm text-slate-900 sm:col-span-2">{children}</dd>
    </div>
  );
}

const none = <span className="text-slate-500">Not added</span>;

function Chips({ items }: { items: string[] }) {
  if (items.length === 0) return none;
  return (
    <span className="flex flex-wrap gap-1.5">
      {items.map((i) => <span key={i} className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-800">{i}</span>)}
    </span>
  );
}

export function TutorDetailsView({ tutor }: { tutor: TutorDetails }) {
  const hours = hoursByDay(tutor.weeklyHours);
  return (
    <>
      <h2 className="pr-10 text-lg font-semibold text-slate-900">{tutor.name}</h2>
      {tutor.tutorCode && <p className="text-sm text-slate-500">{tutor.tutorCode}</p>}
      <dl className="mt-3 divide-y divide-slate-100">
        <Row label="Mobile">{tutor.phone ? <a className="font-medium text-brand-700 underline" href={`tel:${tutor.phone.replace(/\s/g, '')}`}>{tutor.phone}</a> : none}</Row>
        <Row label="Email"><a className="text-brand-700 underline" href={`mailto:${tutor.email}`}>{tutor.email}</a></Row>
        <Row label="Grades"><Chips items={tutor.grades} /></Row>
        <Row label="Subjects"><Chips items={tutor.subjects} /></Row>
        <Row label="Curriculum"><Chips items={tutor.curricula} /></Row>
        <Row label="Languages"><Chips items={tutor.languages} /></Row>
        <Row label="Experience">{tutor.experienceYears === null ? none : `${tutor.experienceYears} ${tutor.experienceYears === 1 ? 'year' : 'years'}`}</Row>
        <Row label="Demos completed">{tutor.demosCompleted}</Row>
        <Row label="Weekly hours (IST)">{hours.length ? hours.map((h) => <p key={h.hours}><span className="font-medium">{h.days}:</span> {h.hours}</p>) : none}</Row>
        {tutor.qualifications.length > 0 && (
          <Row label="Qualifications">{tutor.qualifications.map((q, i) => <p key={i}>{[q.name, q.institution, q.year].filter(Boolean).join(', ')}</p>)}</Row>
        )}
        {tutor.gender && <Row label="Gender">{plainWords(tutor.gender)}</Row>}
        {tutor.bio && <Row label="About"><span className="whitespace-pre-line">{tutor.bio}</span></Row>}
      </dl>
      <div className="mt-3"><TutorComplaints tutorId={tutor.id} /></div>
    </>
  );
}

/** Opens everything the Demo team needs to know about a tutor, on top of whatever is open. */
export function TutorDetailsButton({ tutorId, name }: { tutorId: string; name?: string }) {
  const [open, setOpen] = React.useState(false);
  const [tutor, setTutor] = React.useState<TutorDetails | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    let live = true;
    setTutor(null);
    setError(null);
    getTutorDetails(tutorId)
      .then((r) => { if (live) { if (r.success) setTutor(r.data); else setError(r.error); } })
      .catch(() => { if (live) setError('The tutor details could not be loaded.'); });
    return () => { live = false; };
  }, [open, tutorId]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={name ? `View details of ${name}` : undefined}
        className="shrink-0 rounded px-1.5 py-1 text-xs font-medium text-brand-700 underline hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
      >
        View details
      </button>
      {open && createPortal(
        <Modal isOpen onClose={() => setOpen(false)} size="lg">
          {error ? <p role="alert" className="pr-10 text-sm text-red-700">{error}</p> : tutor ? <TutorDetailsView tutor={tutor} /> : <div className="space-y-3 pr-10"><Skeleton className="h-6 w-40" /><Skeleton className="h-40 w-full" /></div>}
        </Modal>,
        document.body,
      )}
    </>
  );
}
