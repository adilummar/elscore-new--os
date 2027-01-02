"use client";

import * as React from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { AvailabilityWindow } from '../../tutor-availability';
import { fmtDate } from '@/lib/time';
import { clock12 } from '../../subject-schedule';
import { AssignmentView, CandidateList, SESSION_TONE, STATUS_LABELS, TutorSessionView, TutorTools, TutorView, needsHours, zoneLabel } from '../../tutor-types';
import { NeededTime, TutorAvailabilityEditor } from './TutorAvailabilityEditor';

type Tone = 'green' | 'amber' | 'red' | 'neutral';

const TONE: Record<Tone, string> = {
  green: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  amber: 'border-amber-200 bg-amber-50 text-amber-800',
  red: 'border-red-200 bg-red-50 text-red-800',
  neutral: 'border-slate-200 bg-slate-50 text-slate-700',
};
const DOT: Record<Tone, string> = { green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-red-500', neutral: 'bg-slate-400' };

function Avatar({ name, initials, photoUrl, size = 'md' }: { name: string; initials: string; photoUrl: string | null; size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'h-8 w-8 text-xs' : 'h-10 w-10 text-sm';
  // eslint-disable-next-line @next/next/no-img-element
  if (photoUrl) return <img src={photoUrl} alt={name} className={`${box} shrink-0 rounded-full object-cover`} />;
  return (
    <span aria-hidden className={`${box} inline-flex shrink-0 items-center justify-center rounded-full bg-brand-100 font-semibold text-brand-800`}>
      {initials}
    </span>
  );
}

function Chip({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${TONE[tone]}`}>{children}</span>;
}

function verdictChip(t: TutorView) {
  switch (t.verdict) {
    case 'FULL':
      return <Chip tone="green">Recommended, fully available</Chip>;
    case 'PARTIAL':
      return <Chip tone="amber">Partial availability, {t.availableCount} of {t.total} sessions available</Chip>;
    case 'NONE':
      return <Chip tone="red">{t.total === 1 ? 'Not available' : 'Not available for any session'}</Chip>;
    default:
      return <Chip tone="neutral">Not eligible</Chip>;
  }
}

function SessionList({ sessions }: { sessions: TutorSessionView[] }) {
  return (
    <ul role="list" className="mt-2 space-y-1">
      {sessions.map((s) => (
        <li key={s.key} className="flex flex-wrap items-baseline gap-x-2 text-xs" data-session-status={s.status}>
          <span aria-hidden className={`mt-1 inline-block h-2 w-2 shrink-0 rounded-full ${DOT[SESSION_TONE[s.status]]}`} />
          <span className="font-medium text-slate-800">{s.label}</span>
          <span className={`rounded border px-1.5 py-px ${TONE[SESSION_TONE[s.status]]}`}>{s.statusLabel}</span>
          {s.status !== 'AVAILABLE' && <span className="text-slate-600">{s.reason}</span>}
          {s.dates && s.status !== 'AVAILABLE' && (
            <ul role="list" className="mt-1 w-full space-y-0.5 pl-4" data-testid="session-dates">
              {s.dates.filter((d) => d.status !== 'AVAILABLE').map((d) => (
                <li key={d.date} className="flex flex-wrap items-baseline gap-x-2" data-date-status={d.status}>
                  <span aria-hidden className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${DOT[SESSION_TONE[d.status]]}`} />
                  <span className="font-medium text-slate-800">{d.date}</span>
                  <span className={`rounded border px-1.5 py-px ${TONE[SESSION_TONE[d.status]]}`}>{STATUS_LABELS[d.status]}</span>
                  <span className="text-slate-600">{d.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

interface CardProps {
  tutor: TutorView;
  tools: TutorTools;
  busy: boolean;
  onSelect: (t: TutorView) => void;
  onUpdateHours: (t: TutorView) => void;
}

/** "Monday (occupied), Wednesday (not working this day)": the sessions that stop this tutor, in a few words. */
export function blockersOf(sessions: Array<{ label: string; status: string; statusLabel: string }>): string {
  return sessions.filter((x) => x.status !== 'AVAILABLE').map((x) => `${x.label.split(',')[0]} (${x.statusLabel.toLowerCase()})`).join(', ');
}

/** One bar, one segment per session: green when the tutor is free, red when not. The words beside it say the same, so colour is never alone. */
function FitBar({ tutor }: { tutor: TutorView }) {
  if (tutor.sessions.length === 0) return null;
  return (
    <div className="mt-2 flex items-center gap-2" role="img" aria-label={`${tutor.availableCount} of ${tutor.total} sessions free`}>
      <span className="flex h-1.5 w-28 gap-0.5" aria-hidden="true">
        {tutor.sessions.map((x) => <span key={x.key} className={`h-full flex-1 rounded-full ${x.status === 'AVAILABLE' ? 'bg-emerald-500' : 'bg-red-500'}`} />)}
      </span>
      <span className="text-xs font-medium text-slate-700">{tutor.availableCount} of {tutor.total} sessions free</span>
    </div>
  );
}

function TutorCard({ tutor, tools, busy, onSelect, onUpdateHours }: CardProps) {
  const fixable = tutor.verdict !== 'NOT_ELIGIBLE' && tutor.sessions.some((s) => needsHours(s.status));
  const full = tutor.verdict === 'FULL';
  const blockers = blockersOf(tutor.sessions);
  const needsHrText = fixable && !tools.canManageAvailability;
  return (
    <li className={`rounded-lg border p-3 ${full ? 'border-emerald-300 bg-emerald-50/30' : 'border-slate-200 bg-white'}`} data-tutor={tutor.tutorProfileId} data-verdict={tutor.verdict}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={tutor.name} initials={tutor.initials} photoUrl={tutor.photoUrl} />
          <div className="min-w-0">
            <p className="text-base font-semibold text-slate-900">{tutor.name}</p>
            <p className="text-xs text-slate-700">Teaches {tutor.subjects.join(', ') || 'no subjects listed'}</p>
            <p className="text-xs text-slate-700">Levels: {tutor.levels.join(', ') || 'none listed'}</p>
            {tutor.currentStudents !== undefined && <p className="text-xs text-slate-700">Teaches {tutor.currentStudents} {tutor.currentStudents === 1 ? 'student' : 'students'} now{tutor.experienceYears ? `, ${tutor.experienceYears} years of teaching` : ''}</p>}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          {tutor.recommended && <Chip tone="green">Best match</Chip>}
          {verdictChip(tutor)}
          {tutor.isCurrent && <Chip tone="neutral">Current tutor</Chip>}
        </div>
      </div>
      <FitBar tutor={tutor} />
      {!full && blockers && <p className="mt-1 text-xs text-slate-800" data-testid="tutor-blockers"><span className="font-medium">Not free:</span> {blockers}</p>}
      {tutor.ineligible && <p className="mt-1 text-xs font-medium text-slate-700">{tutor.ineligible}</p>}

      {full ? <SessionList sessions={tutor.sessions} /> : (
        <details className="group mt-2 text-xs">
          <summary className="inline-flex min-h-8 cursor-pointer list-none items-center rounded font-medium text-brand-700 hover:underline [&::-webkit-details-marker]:hidden"><ChevronRight className="mr-1 h-3.5 w-3.5 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" />See each session</summary>
          <SessionList sessions={tutor.sessions} />
        </details>
      )}

      <details className="group mt-1 text-xs text-slate-700">
        <summary className="inline-flex min-h-8 cursor-pointer list-none items-center rounded font-medium text-brand-700 hover:underline [&::-webkit-details-marker]:hidden"><ChevronRight className="mr-1 h-3.5 w-3.5 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" />Working hours{tutor.dateTotals ? `, ${tutor.dateTotals.available} of ${tutor.dateTotals.total} class dates free` : ''}</summary>
        <p className="mt-1">
          Working hours: {tutor.hours}
          <a href={`/tutors/${tutor.tutorProfileId}`} target="_blank" rel="noreferrer" className="ml-2 text-brand-700 hover:underline">View timetable</a>
        </p>
      </details>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" disabled={!tutor.canAssign || busy || tutor.isCurrent} blockedReason={!tutor.isCurrent && !tools.canAssign && 'You cannot choose the tutor here.'} onClick={() => onSelect(tutor)}>
          {tutor.isCurrent ? 'Selected' : 'Select tutor'}
        </Button>
        {fixable && tools.canManageAvailability && (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onUpdateHours(tutor)}>Update tutor availability</Button>
        )}
        {(needsHrText || (!tutor.canAssign && tutor.verdict !== 'NOT_ELIGIBLE')) && (
          <span className="text-xs text-slate-700">
            {needsHrText ? 'Ask HR or the tutor to add working hours. ' : ''}
            {!needsHrText && !tutor.canAssign && tutor.verdict !== 'NOT_ELIGIBLE' ? 'Not free for every session.' : ''}
          </span>
        )}
      </div>
    </li>
  );
}

/** The sessions of a tutor that need working hours, as exact times to add. */
function neededTimes(tutor: TutorView): NeededTime[] {
  return tutor.sessions
    .filter((s) => needsHours(s.status))
    .map((s) => ({ dayNumber: s.dayNumber as NeededTime['dayNumber'], startMinute: s.startMinute, endMinute: s.endMinute }));
}

interface ChoicesProps {
  data: CandidateList;
  tools: TutorTools;
  busy: boolean;
  onSelect: (t: TutorView) => void;
  onUpdateHours: (t: TutorView) => void;
}

/** The ranked tutors for one subject: the recommended ones first, then every other tutor with the reason. */
export function TutorChoices({ data, tools, busy, onSelect, onUpdateHours }: ChoicesProps) {
  if (!data.ready) return <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{data.notReady}</p>;
  const demo = data.tutors.filter((t) => t.demoTutor);
  const recommended = data.tutors.filter((t) => t.verdict === 'FULL' && !t.demoTutor);
  const others = data.tutors.filter((t) => t.verdict !== 'FULL' && !t.demoTutor);
  return (
    <div className="space-y-3" data-testid="tutor-choices">
      <p className="text-xs text-slate-600">
        Class times ({zoneLabel(tools.timeZone)}): {data.sessions.map((s) => s.label).join('; ')}
      </p>
      {data.demoTutorNote && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="demo-tutor-note"><span className="font-medium">Demo tutor:</span> {data.demoTutorNote}</p>}
      {data.tutors.length === 0 && <p className="text-sm text-slate-600">No active tutor teaches {data.subjectName} yet. Ask HR.</p>}
      {demo.length > 0 && (
        <div data-testid="demo-tutor-choice">
          <h4 className="text-sm font-semibold text-slate-900">First choice: took the demo</h4>
          <ul role="list" className="mt-1 space-y-2">
            {demo.map((t) => <TutorCard key={t.tutorProfileId} tutor={t} tools={tools} busy={busy} onSelect={onSelect} onUpdateHours={onUpdateHours} />)}
          </ul>
        </div>
      )}
      {recommended.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-slate-900">Recommended ({recommended.length})</h4>
          <ul role="list" className="mt-1 space-y-2">
            {recommended.map((t) => <TutorCard key={t.tutorProfileId} tutor={t} tools={tools} busy={busy} onSelect={onSelect} onUpdateHours={onUpdateHours} />)}
          </ul>
        </div>
      )}
      {!data.tutors.some((t) => t.verdict === 'FULL') && data.tutors.length > 0 && (
        <div className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="nobody-free">
          <p>No tutor is free for every session.</p>
          <FreeTimes times={data.freeTimes} />
        </div>
      )}
      {others.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-slate-900">Other tutors ({others.length})</h4>
          <ul role="list" className="mt-1 space-y-2">
            {others.map((t) => <TutorCard key={t.tutorProfileId} tutor={t} tools={tools} busy={busy} onSelect={onSelect} onUpdateHours={onUpdateHours} />)}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Start times at which somebody is free for every class. With `onUse` each one is a button that sets the time. */
function FreeTimes({ times, onUse }: { times: CandidateList['freeTimes']; onUse?: (start: string) => void }) {
  if (!times || times.length === 0) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2" data-testid="free-times">
      <span>Free times:</span>
      {times.map((t) => onUse
        ? <Button key={t.start} type="button" size="sm" variant="outline" onClick={() => onUse(t.start)}>{clock12(t.start)}, {t.tutorName}</Button>
        : <span key={t.start} className="font-medium">{clock12(t.start)}, {t.tutorName}</span>)}
    </div>
  );
}

interface ModalProps {
  subjectId: string;
  subjectName: string;
  tools: TutorTools;
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
}

/** Tutors who teach the subject, ranked against the saved schedule, with the reason for every session that does not fit. */
export function TutorSelectionModal({ subjectId, subjectName, tools, open, onClose, onChanged }: ModalProps) {
  const [data, setData] = React.useState<CandidateList | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [editing, setEditing] = React.useState<{ tutor: TutorView; name: string; windows: AvailabilityWindow[] } | null>(null);
  // Classes are running: the change is confirmed first, because both tutors are told at once.
  const [confirming, setConfirming] = React.useState<TutorView | null>(null);

  // Always the latest tools: a reload after saving working hours must not use an older copy.
  const latest = React.useRef(tools);
  latest.current = tools;
  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await latest.current.loadCandidates(subjectId));
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The tutors could not be loaded. Please try again.');
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjectId]);

  React.useEffect(() => {
    if (open) {
      setNotice(null);
      setEditing(null);
      setConfirming(null);
      void load();
    }
  }, [open, load]);

  const select = async (tutor: TutorView) => {
    setBusy(true);
    setError(null);
    try {
      await tools.assign(subjectId, tutor.tutorProfileId);
      onChanged();
      onClose();
    } catch (e) {
      const message = e instanceof Error && e.message ? e.message : 'The tutor could not be assigned.';
      setConfirming(null);
      await load(); // what the Mentor saw may be out of date
      setError(message);
    }
    setBusy(false);
  };

  const startEditing = async (tutor: TutorView) => {
    setBusy(true);
    setError(null);
    try {
      const current = await tools.loadAvailability(tutor.tutorProfileId);
      setEditing({ tutor, name: current.name, windows: current.windows });
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The working hours could not be loaded.');
    }
    setBusy(false);
  };

  return (
    <Modal isOpen={open} onClose={onClose} size="xl">
      <section aria-label={`Select tutor for ${subjectName}`} className="space-y-3 pr-6">
        <h3 className="text-base font-semibold text-slate-900">{subjectName}: select tutor</h3>

        {editing ? (
          <div className="space-y-2">
            <button type="button" className="text-xs text-brand-700 hover:underline" onClick={() => setEditing(null)}>Back to the tutors</button>
            <TutorAvailabilityEditor
              name={editing.name}
              initial={editing.windows}
              needed={neededTimes(editing.tutor)}
              onCancel={() => setEditing(null)}
              onSave={async (windows) => {
                await tools.saveAvailability(editing.tutor.tutorProfileId, windows);
                setEditing(null);
                setNotice(`Working hours for ${editing.name} saved. The tutors below are checked again.`);
                await load();
              }}
            />
          </div>
        ) : confirming && data?.startsOn ? (
          <div className="space-y-4" data-testid="confirm-tutor-change">
            <p className="text-sm text-slate-900"><span className="font-semibold">{confirming.name}</span> teaches from {fmtDate(data.startsOn)}.{data.current ? <> <span className="font-semibold">{data.current.tutorName}</span> keeps the classes before that.</> : null} Both tutors are told.</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" isLoading={busy} onClick={() => select(confirming)}>Change tutor</Button>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirming(null)}>Back</Button>
            </div>
          </div>
        ) : (
          <>
            {notice && <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">{notice}</p>}
            {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</p>}
            {loading && <p className="text-sm text-slate-500">Checking tutors</p>}
            {!loading && data && <TutorChoices data={data} tools={tools} busy={busy} onSelect={(t) => (data.startsOn ? setConfirming(t) : void select(t))} onUpdateHours={startEditing} />}
          </>
        )}
      </section>
    </Modal>
  );
}

/**
 * The Google Meet link of this subject. It belongs to the subject's schedule: every class of the subject shows it and every reminder uses it.
 * Only the assigned Mentor can change it (the server checks again); everyone else sees it as a link.
 */
export function SubjectMeetLink({ subjectId, link, tools }: { subjectId: string; link: string | null; tools?: TutorTools }) {
  const [value, setValue] = React.useState(link ?? '');
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { setValue(link ?? ''); }, [link]);
  const editable = Boolean(tools?.canEditMeetLink && tools.setMeetLink);
  const id = `subject-meet-link-${subjectId}`;
  const save = async () => {
    if (!tools?.setMeetLink) return;
    setBusy(true);
    setError(null);
    try {
      await tools.setMeetLink(subjectId, value.trim());
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The link could not be saved.');
    }
    setBusy(false);
  };
  return (
    <div className="mt-3 border-t border-slate-100 pt-3" data-testid="subject-meet-link">
      {editable ? (
        <>
          <label htmlFor={id} className="block text-xs font-semibold uppercase tracking-wide text-slate-600">Google Meet link for this subject</label>
          <div className="mt-1 flex flex-wrap gap-2">
            <input id={id} type="url" inputMode="url" value={value} placeholder="https://meet.google.com/abc-defg-hij" onChange={(e) => setValue(e.target.value)} aria-describedby={`${id}-hint`}
              className="min-w-[14rem] flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500" />
            <Button type="button" size="sm" variant="outline" disabled={busy} blockedReason={value.trim() === (link ?? '') && 'Paste a new link to save.'} onClick={save}>Save link</Button>
          </div>
          <p id={`${id}-hint`} className="mt-1 text-xs text-slate-600">Used for every class and reminder.</p>
        </>
      ) : (
        <>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Google Meet link</p>
          {link ? <a href={link} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block break-all text-sm font-medium text-brand-700 underline">{link}</a> : <p className="mt-1 text-sm text-slate-600">Not added yet</p>}
        </>
      )}
      {error && <p role="alert" className="mt-1 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}

interface AssignedProps {
  subjectId: string;
  subjectName: string;
  tools: TutorTools;
  /** The card matches the saved schedule, so tutors can be matched against it. */
  saved: boolean;
  /** The subject's schedule as it is on the page now, saved or not: tutors are suggested from it as the days and times are chosen. */
  draft?: unknown;
  /** Sets every class of the draft to this start time. */
  onUseTime?: (start: string) => void;
}

/** True when every chosen session has a start and an end, so a draft can be matched. */
function draftReady(draft: unknown): boolean {
  const d = draft as { subjectId?: string; sessions?: Array<{ start?: string; end?: string }> } | null | undefined;
  return !!d && !!d.subjectId && Array.isArray(d.sessions) && d.sessions.length > 0 && d.sessions.every((x) => !!x.start && !!x.end);
}

interface LiveProps { subjectId: string; draft: unknown; tools: TutorTools; currentTutorId?: string; busy: boolean; onPick?: (t: TutorView) => void; onUseTime?: (start: string) => void }

/** Tutors for a schedule that is not saved yet. Choosing one saves the schedule and the tutor together. */
function LiveSuggestions(props: LiveProps) {
  const { subjectId, draft, tools } = props;
  const [data, setData] = React.useState<CandidateList | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const key = JSON.stringify(draft ?? null);
  React.useEffect(() => {
    if (!tools.previewCandidates || !draftReady(draft)) { setData(null); setError(null); return; }
    let live = true;
    const timer = window.setTimeout(() => {
      tools.previewCandidates!(subjectId, draft).then((d) => { if (live) { setData(d); setError(null); } }).catch((e: unknown) => { if (live) { setData(null); setError(e instanceof Error && e.message ? e.message : 'Tutors could not be matched.'); } });
    }, 500);
    return () => { live = false; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, subjectId]);
  if (!tools.previewCandidates || !draftReady(draft)) return <p className="mt-2 text-xs text-slate-600">Set the days and times to see who is free.</p>;
  if (error) return <p className="mt-2 text-xs text-amber-900" data-testid="tutor-live-note">{error}</p>;
  if (!data) return <p className="mt-2 text-xs text-slate-600">Looking for tutors who fit...</p>;
  if (!data.ready) return <p className="mt-2 text-xs text-amber-900">{data.notReady}</p>;
  return <LiveTutors data={data} {...props} />;
}

/** The tutors who are free for every class, each with one button, then the ones who are not. */
export function LiveTutors({ data, currentTutorId, busy, onPick, onUseTime }: LiveProps & { data: CandidateList }) {
  // The demo tutor leads each list, as the family already knows them.
  const demoFirst = (list: TutorView[]) => [...list.filter((t) => t.demoTutor), ...list.filter((t) => !t.demoTutor)];
  const free = demoFirst(data.tutors.filter((t) => t.canAssign));
  const notFree = demoFirst(data.tutors.filter((t) => !t.canAssign && (t.demoTutor || t.verdict !== 'NOT_ELIGIBLE'))).slice(0, free.length > 0 ? 2 : 3);
  const top = [...free, ...notFree];
  const row = (t: TutorView) => (
    <li key={t.tutorProfileId} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-800" data-free={t.canAssign || undefined}>
      <span className="font-medium">{t.name}</span>
      {t.demoTutor && <Chip tone="neutral">Demo tutor</Chip>}
      {t.recommended && <Chip tone="green">Best match</Chip>}
      <span className="text-xs text-slate-600">{t.canAssign ? '' : `${t.summary}, `}{t.currentStudents !== undefined ? `teaches ${t.currentStudents} ${t.currentStudents === 1 ? 'student' : 'students'}` : ''}</span>
      {t.canAssign && onPick && <Button type="button" size="sm" variant={t.recommended ? 'primary' : 'outline'} className="ml-auto" disabled={busy} onClick={() => onPick(t)}>{t.tutorProfileId === currentTutorId ? 'Save and keep' : 'Save and select'}</Button>}
    </li>
  );
  if (top.length === 0 && !data.demoTutorNote) return <p className="mt-2 text-xs text-slate-700" data-testid="tutor-live">No active tutor teaches this subject at this level yet.</p>;
  return (
    <div className="mt-2" data-testid="tutor-live">
      {data.demoTutorNote && <p className="mt-1 text-xs text-amber-900" data-testid="demo-tutor-note"><span className="font-medium">Demo tutor:</span> {data.demoTutorNote}</p>}
      {top.length === 0 && <p className="mt-1 text-xs text-slate-700">No active tutor teaches this subject at this level yet.</p>}
      {free.length > 0 && (
        <>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Free at these times</p>
          <ul role="list" className="mt-1 space-y-2">{free.slice(0, 4).map(row)}</ul>
        </>
      )}
      {free.length === 0 && top.length > 0 && (
        <div className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <p>No tutor is free at these times.</p>
          <FreeTimes times={data.freeTimes} onUse={onUseTime} />
        </div>
      )}
      {notFree.length > 0 && (
        <>
          <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-600">Not free</p>
          <ul role="list" className="mt-1 space-y-1">{notFree.map(row)}</ul>
        </>
      )}
    </div>
  );
}

/** "Assigned tutor" inside a subject card. */
export function AssignedTutor({ subjectId, subjectName, tools, saved, draft, onUseTime }: AssignedProps) {
  const [open, setOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const current: AssignmentView | undefined = tools.assignments.find((a) => a.subjectId === subjectId && a.status !== 'ENDED');
  const needsReview = current?.status === 'NEEDS_REVIEW';

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await tools.remove(subjectId);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The tutor could not be removed.');
    }
    setBusy(false);
  };

  // A message about the earlier times does not belong to the corrected ones.
  React.useEffect(() => setError(null), [draft]);

  const saveAndPick = async (tutor: TutorView) => {
    setBusy(true);
    setError(null);
    try {
      if (!(await tools.saveSchedule!())) setError('The schedule was not saved. The reason is below the timetable.');
      // The same tutor is checked again by the save itself.
      else if (tutor.tutorProfileId !== current?.tutorProfileId) await tools.assign(subjectId, tutor.tutorProfileId);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The schedule is saved, but the tutor could not be assigned.');
    }
    setBusy(false);
  };

  return (
    <div className="mt-3 rounded-md border border-slate-200 bg-white p-3" data-assigned-tutor={subjectId}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-600">Assigned tutor</h5>
        {tools.canAssign && saved && (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setOpen(true)}>
            {current ? 'Change tutor' : (<><Plus aria-hidden className="mr-1 h-3.5 w-3.5" />Select tutor</>)}
          </Button>
        )}
      </div>

      {current ? (
        <div className="mt-2 flex flex-wrap items-start gap-3">
          <Avatar name={current.tutorName} initials={current.initials} photoUrl={current.photoUrl} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-slate-900">{current.tutorName}</p>
              <Chip tone={needsReview ? 'amber' : 'green'}>{needsReview ? 'Needs review' : 'Confirmed for every session'}</Chip>
            </div>
            <p className="text-xs text-slate-600">Teaches {current.subjects.join(', ') || 'no subjects listed'}. Levels: {current.levels.join(', ') || 'none listed'}.</p>
            <ul role="list" className="mt-1 flex flex-wrap gap-1">
              {current.sessions.map((s) => <li key={s} className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-700">{s}</li>)}
            </ul>
            {needsReview && (
              <div role="alert" className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="tutor-review">
                <p className="font-medium">This tutor no longer fits the schedule.</p>
                {current.reviewDetail?.reason && <p>{current.reviewDetail.reason}</p>}
                {(current.reviewDetail?.sessions ?? []).map((s) => <p key={s.key}>{s.label}: {s.reason}</p>)}
                <p className="mt-1">The booking stays until you change the tutor or the schedule.</p>
              </div>
            )}
          </div>
          {tools.canAssign && !tools.lockedSubjectIds?.includes(subjectId) && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={remove}>Remove tutor</Button>}
        </div>
      ) : (
        <p className="mt-2 text-sm text-slate-500">No tutor selected for {subjectName}.</p>
      )}

      {current && <SubjectMeetLink subjectId={subjectId} link={current.meetLink ?? null} tools={tools} />}

      {!saved && tools.canAssign && <LiveSuggestions subjectId={subjectId} draft={draft} tools={tools} currentTutorId={current?.tutorProfileId} busy={busy} onPick={tools.saveSchedule ? saveAndPick : undefined} onUseTime={onUseTime} />}
      {!saved && tools.canAssign && !tools.saveSchedule && <p className="mt-2 text-xs text-slate-600">Save the schedule to {current ? 're-check this tutor' : 'choose a tutor'}.</p>}
      {error && <p role="alert" className="mt-2 text-xs font-medium text-red-600">{error}</p>}

      <TutorSelectionModal subjectId={subjectId} subjectName={subjectName} tools={tools} open={open} onClose={() => setOpen(false)} onChanged={() => undefined} />
    </div>
  );
}

