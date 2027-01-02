"use client";

import * as React from 'react';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { fmtClock } from '@/lib/time';
import { EditableFieldMeta } from '../../handover-presentation';
import { AssignmentView, TutorTools, zoneLabel } from '../../tutor-types';
import { AssignedTutor, SubjectMeetLink } from './TutorPanel';
import {
  FREQUENCIES,
  FREQUENCY_LABELS,
  OCCURRENCES,
  OCCURRENCE_LABELS,
  PERIOD_LABELS,
  PERIODS_IN_MONTH,
  WEEKDAYS,
  AgreedHours,
  Frequency,
  Occurrence,
  ScheduleValue,
  SubjectSchedule,
  Weekday,
  agreedHours,
  agreedHoursProblem,
  agreedText,
  classesIn,
  conflictMessage,
  findConflicts,
  formatMinutes,
  hoursMismatch,
  hoursToMinutes,
  isScheduleValue,
  minutesToHoursText,
  monthlyMinutes,
  newSubject,
  planTotals,
  restoreEqualSplit,
  scheduleProblem,
  scheduledMinutes,
  scheduledPerAgreed,
  sessionLabel,
  setAllEnds,
  setAllStarts,
  setFrequency,
  setOccurrences,
  setSessionDuration,
  setSessionEnd,
  setSessionStart,
  setTotalMinutes,
  sharedTime,
  subjectProblem,
  suggestedClasses,
  toggleDay,
  totalClasses,
} from '../../subject-schedule';

/** One Sales subject line, offered as a quick way to add a subject card. */
export interface ScheduleSuggestion {
  subjectId?: string | null;
  subject: string;
  grade: string;
  monthlyHours: string | null;
  hoursPeriod?: string | null;
}

interface EditorProps {
  id: string;
  label: string;
  meta: EditableFieldMeta;
  value: ScheduleValue;
  onChange: (value: ScheduleValue) => void;
  disabled?: boolean;
  /** What is stored now. A timetable saved before subject schedules is shown as an earlier timetable. */
  previous?: unknown;
  suggestions?: ScheduleSuggestion[];
  /** The student's Grade / Class. Every subject uses it as its level, so the card does not ask for one. */
  studentGrade?: string | null;
  /** Adds a subject to the master list. Offered only to people who may manage reference data; the API checks again. */
  onCreateSubject?: (name: string) => Promise<void>;
  /** Tutor selection for each subject. Omitted where tutors cannot be chosen. */
  tutorTools?: TutorTools;
}

/** Compares what matters for matching a tutor: level, frequency, hours and the classes with their times. */
function matchKey(s: SubjectSchedule): string {
  const sessions = s.sessions.map((x) => `${x.week ?? ''}|${x.day}|${(x.occurrences ?? []).join('+')}|${x.durationMinutes}|${x.start ?? ''}|${x.end ?? ''}`).sort();
  return JSON.stringify([s.gradeId, s.frequency, s.totalMinutes, s.distribution, sessions, s.startDate ?? '']);
}

const SHORT_DAY: Record<Weekday, string> = { Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu', Friday: 'Fri', Saturday: 'Sat', Sunday: 'Sun' };
const DURATION_PRESETS = [30, 60, 90, 120];
const FIELD_LABEL = 'mb-1 block text-xs font-medium text-slate-700';
const dayChip = (on: boolean) => `min-h-10 rounded-md border px-0 text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-1 sm:min-w-[3.25rem] sm:px-3 sm:text-sm ${on ? 'border-brand-700 bg-brand-700 font-medium text-white hover:bg-brand-800' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'} disabled:opacity-60`;
const chip = (on: boolean) => `rounded-md border px-2.5 py-1 text-xs ${on ? 'border-brand-600 bg-brand-50 font-medium text-slate-900' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'} disabled:opacity-60`;

function DayChips({ label, days, onToggle, disabled }: { label: string; days: ReadonlySet<Weekday>; onToggle: (day: Weekday) => void; disabled?: boolean }) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-7 gap-1 sm:flex sm:flex-wrap sm:gap-1.5">
      {WEEKDAYS.map((day) => (
        <button key={day} type="button" aria-label={day} aria-pressed={days.has(day)} disabled={disabled} className={dayChip(days.has(day))} onClick={() => onToggle(day)}>
          {SHORT_DAY[day]}
        </button>
      ))}
    </div>
  );
}

/** The most a subject can be given in its own period: what the parent pays for. Null when no hours are agreed. */
export const mostMinutes = (agreed: AgreedHours | null, frequency: Frequency): number | null =>
  agreed ? Math.floor((agreed.minutes * PERIODS_IN_MONTH[agreed.period]) / PERIODS_IN_MONTH[frequency]) : null;

/** Hours as typed, held to the most allowed. */
export const capHours = (minutes: number, max: number | null): { minutes: number; capped: boolean } => (max !== null && minutes > max ? { minutes: max, capped: true } : { minutes, capped: false });

/** A new frequency or subject starts again from what the parent pays for, so 4 hours a week becomes 8 in two weeks and never 4 a month times four. */
export const toAgreedHours = (subject: SubjectSchedule, agreed: AgreedHours | null): SubjectSchedule => {
  const most = mostMinutes(agreed, subject.frequency);
  return most === null ? subject : setTotalMinutes(subject, most);
};

/** Total hours as typed text ("1.5"). The text is kept while typing, so "1." is not rewritten under the cursor.
 * More than `max`, the hours the parent pays for, goes back to `max` at once and says why. */
function HoursInput({ id, label, minutes, max, period, onMinutes, disabled }: { id: string; label: string; minutes: number; max: number | null; period: string; onMinutes: (minutes: number) => void; disabled?: boolean }) {
  const [capped, setCapped] = React.useState(false);
  const [text, setText] = React.useState(minutesToHoursText(minutes));
  const emitted = React.useRef(minutes);
  React.useEffect(() => {
    if (minutes !== emitted.current) {
      emitted.current = minutes;
      setCapped(false);
      setText(minutesToHoursText(minutes));
    }
  }, [minutes]);
  const bad = text.trim() !== '' && hoursToMinutes(text) === null;
  return (
    <>
    <Input
      id={id}
      aria-label={label}
      inputMode="decimal"
      placeholder="e.g. 4 or 1.5"
      disabled={disabled}
      value={text}
      error={bad ? 'Enter hours as a number, for example 1.5' : undefined}
      onChange={(e) => {
        const typed = hoursToMinutes(e.target.value) ?? 0;
        const { minutes: next, capped: over } = capHours(typed, max);
        setCapped(over);
        setText(over ? minutesToHoursText(next) : e.target.value);
        emitted.current = next;
        onMinutes(next);
      }}
    />
    {capped && max !== null && <p role="status" className="mt-1 text-xs font-medium text-amber-800">The parent pays for {formatMinutes(max)} {period}, so {minutesToHoursText(max)} is the most.</p>}
    </>
  );
}

/** A class length: 30 minutes, 1 hour, 1 hour 30 minutes, 2 hours, or any other length in minutes. */
function DurationControl({ label, minutes, onChange, disabled }: { label: string; minutes: number; onChange: (minutes: number) => void; disabled?: boolean }) {
  const [custom, setCustom] = React.useState(!DURATION_PRESETS.includes(minutes));
  const showCustom = custom || !DURATION_PRESETS.includes(minutes);
  return (
    <span className="inline-flex items-center gap-1">
      <Select
        aria-label={`${label} length`}
        disabled={disabled}
        className="h-9 w-auto min-w-[8.5rem]"
        value={showCustom ? 'custom' : String(minutes)}
        onChange={(e) => {
          if (e.target.value === 'custom') setCustom(true);
          else {
            setCustom(false);
            onChange(Number(e.target.value));
          }
        }}
      >
        {DURATION_PRESETS.map((m) => <option key={m} value={m}>{formatMinutes(m)}</option>)}
        <option value="custom">Custom</option>
      </Select>
      {showCustom && (
        <Input aria-label={`${label} length in minutes`} type="number" min={5} step={5} disabled={disabled} className="h-9 w-20" value={minutes || ''} onChange={(e) => onChange(Number(e.target.value) || 0)} />
      )}
    </span>
  );
}

/** "1 hour", "1.5 hours". */
const hoursWords = (minutes: number) => { const h = minutesToHoursText(minutes) || '0'; return `${h} ${h === '1' ? 'hour' : 'hours'}`; };

/** What the parent pays for beside what this schedule gives, in the same period. When it gives too much, it says what would fit. */
function AgreedHoursMeter({ subject, agreed, saved, disabled, onFit, fits }: { subject: SubjectSchedule; agreed: AgreedHours | null; saved: boolean; disabled?: boolean; onFit: (minutes: number) => void; fits: (minutes: number) => boolean }) {
  if (!agreed) {
    return (
      <p role="alert" className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="agreed-hours-problem">
        <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{agreedHoursProblem(subject, null)}</span>
      </p>
    );
  }
  const period = PERIOD_LABELS[agreed.period];
  const given = scheduledPerAgreed(subject, agreed);
  const over = monthlyMinutes(subject) > agreed.minutes * PERIODS_IN_MONTH[agreed.period];
  // The same amount in the period this schedule uses.
  const fit = mostMinutes(agreed, subject.frequency) as number;
  const free = agreed.minutes - given;
  return (
    <div className={`rounded-md border px-3 py-2.5 ${over ? 'border-amber-200 bg-amber-50' : 'border-slate-200 bg-slate-50'}`} data-testid="agreed-hours">
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div className="flex justify-between gap-3 sm:block"><dt className="text-slate-600">Parent pays for</dt><dd className="font-semibold text-slate-900">{agreedText(agreed)}</dd></div>
        <div className="flex justify-between gap-3 sm:block"><dt className="text-slate-600">This schedule gives</dt><dd className={`font-semibold ${over ? 'text-amber-900' : 'text-slate-900'}`}>{given > 0 ? `${formatMinutes(given)} ${period}` : 'No classes yet'}</dd></div>
      </dl>
      <div aria-hidden className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
        <div className={`h-full rounded-full ${over ? 'bg-amber-500' : 'bg-brand-600'}`} style={{ width: `${Math.min(100, Math.round((given / agreed.minutes) * 100))}%` }} />
      </div>
      {over ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2" data-testid="agreed-hours-problem">
          <p role="alert" className="min-w-0 flex-1 basis-56 text-sm text-amber-900">
            <span className="font-semibold">{formatMinutes(given - agreed.minutes)} {period} too many.</span> Up to {formatMinutes(fit)} {PERIOD_LABELS[subject.frequency]} fits.
            {saved && <span className="mt-0.5 block text-xs">The saved schedule stays until you change it.</span>}
          </p>
          {fits(fit) && <Button type="button" size="sm" variant="outline" className="h-10" disabled={disabled} onClick={() => onFit(fit)}>Change to {formatMinutes(fit)}</Button>}
        </div>
      ) : (
        <p className="mt-1.5 text-xs text-slate-600">
          {given === 0 ? 'Choose the days below.' : free > 0 ? `${formatMinutes(free)} ${period} still to schedule.` : 'Matches the agreed hours.'}
          {subject.frequency !== agreed.period && ' A month counts as four weeks.'}
        </p>
      )}
    </div>
  );
}

interface CardProps {
  index: number;
  baseId: string;
  subject: SubjectSchedule;
  meta: NonNullable<EditableFieldMeta['schedule']>;
  takenIds: ReadonlySet<string>;
  /** What the parent agreed to pay for, which the schedule may not go over. Null when no hours are set. */
  agreed: AgreedHours | null;
  agreedFor: (subject: Pick<SubjectSchedule, 'subjectId'>) => AgreedHours | null;
  disabled?: boolean;
  /** Its classes have started: the subject and its start date stay, and new times begin tomorrow. */
  running?: boolean;
  tutorTools?: TutorTools;
  /** This card matches the saved schedule, so tutors can be matched against it. */
  saved: boolean;
  onChange: (next: SubjectSchedule) => void;
  onRemove: () => void;
}

function SubjectCard({ index, baseId, subject, meta, takenIds, agreed, agreedFor, disabled, running = false, tutorTools, saved, onChange, onRemove }: CardProps) {
  const [customizing, setCustomizing] = React.useState(false);
  const id = `${baseId}-subject-${index}`;
  const period = PERIOD_LABELS[subject.frequency];
  const planned = scheduledMinutes(subject);
  const matches = subject.totalMinutes > 0 && planned === subject.totalMinutes;
  const mismatch = subject.totalMinutes > 0 && subject.sessions.length > 0 ? hoursMismatch(subject) : null;
  const problem = subjectProblem(subject, { subjects: meta.subjects, grades: meta.grades });
  const editingLengths = subject.distribution === 'CUSTOM' || customizing;
  const allStart = sharedTime(subject, 'start');
  const allEnd = sharedTime(subject, 'end');
  const hoursText = (m: number) => minutesToHoursText(m) || '0';
  const daysIn = (week?: 1 | 2) => new Set(subject.sessions.filter((s) => week === undefined || s.week === week).map((s) => s.day));
  const suggested = subject.sessions.length === 0 ? suggestedClasses(subject.totalMinutes, meta.defaultSessionMinutes) : null;

  const title = subject.subjectName || 'New subject';
  const refs = { subjects: meta.subjects, grades: meta.grades };
  /** True when simply lowering the total gives a schedule that can be saved, so it can be offered as one button. */
  const fits = (minutes: number) => { const next = setTotalMinutes(subject, minutes); return next.sessions.length > 0 && subjectProblem(next, refs) === null; };
  return (
    <section aria-label={`${title} schedule`} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm" data-subject-card={subject.subjectId || 'new'}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-base font-semibold text-slate-900">{title}</h4>
          <p className="text-sm text-slate-600">{[subject.gradeName, FREQUENCY_LABELS[subject.frequency], subject.totalMinutes ? `${hoursWords(subject.totalMinutes)} ${period}` : null].filter(Boolean).join(' · ')}</p>
        </div>
        {!running && <Button type="button" size="sm" variant="ghost" className="h-10 shrink-0 text-slate-600 hover:bg-red-50 hover:text-red-700 focus-visible:ring-2 focus-visible:ring-red-500" disabled={disabled} onClick={onRemove}>
          <Trash2 aria-hidden className="h-4 w-4 sm:mr-1.5" /><span className="sr-only sm:not-sr-only">Remove subject</span>
        </Button>}
      </div>
      {running && !saved && <p role="status" className="mt-2 text-sm text-amber-800" data-testid="running-note">The new times start tomorrow.</p>}

      <div className="mt-4 grid items-start gap-3 sm:grid-cols-3">
        <label className="block">
          <span className={FIELD_LABEL}>Subject</span>
          <Select
            aria-label={`Subject ${index + 1}`}
            disabled={disabled || running}
            value={subject.subjectId}
            onChange={(e) => {
              const ref = meta.subjects.find((s) => s.id === e.target.value);
              const next = { ...subject, subjectId: ref?.id ?? '', subjectName: ref?.name ?? '' };
              onChange(toAgreedHours(next, agreedFor(next)));
            }}
          >
            <option value="">Select a subject</option>
            {meta.subjects.map((s) => (
              <option key={s.id} value={s.id} disabled={s.id !== subject.subjectId && takenIds.has(s.id)}>
                {s.name}{s.id !== subject.subjectId && takenIds.has(s.id) ? ' (already added)' : ''}
              </option>
            ))}
          </Select>
        </label>
        <label className="block">
          <span className={FIELD_LABEL}>How often</span>
          <Select aria-label={`Frequency ${index + 1}`} disabled={disabled} value={subject.frequency} onChange={(e) => { setCustomizing(false); onChange(toAgreedHours(setFrequency(subject, e.target.value as Frequency), agreed)); }}>
            {FREQUENCIES.map((f) => <option key={f} value={f}>{FREQUENCY_LABELS[f]}</option>)}
          </Select>
        </label>
        <div>
          <label htmlFor={`${id}-hours`} className={FIELD_LABEL}>Hours {period}</label>
          <HoursInput id={`${id}-hours`} label={`Total required hours ${index + 1}`} minutes={subject.totalMinutes} max={mostMinutes(agreed, subject.frequency)} period={period} disabled={disabled} onMinutes={(m) => onChange(setTotalMinutes(subject, m))} />
        </div>
      </div>

      {subject.subjectId && (
        <div className="mt-3">
          <AgreedHoursMeter subject={subject} agreed={agreed} saved={saved} disabled={disabled} fits={fits} onFit={(m) => onChange(setTotalMinutes(subject, m))} />
        </div>
      )}

      <div className="mt-5 space-y-2">
        <p className="text-sm font-semibold text-slate-900">Preferred days</p>
        {subject.frequency === 'WEEKLY' && <DayChips label={`${title} days`} days={daysIn()} disabled={disabled} onToggle={(day) => onChange(toggleDay(subject, day))} />}
        {subject.frequency === 'BIWEEKLY' &&
          ([1, 2] as const).map((week) => (
            <div key={week} className="flex flex-wrap items-center gap-2">
              <span className="w-14 text-xs text-slate-600">Week {week}</span>
              <DayChips label={`${title} week ${week} days`} days={daysIn(week)} disabled={disabled} onToggle={(day) => onChange(toggleDay(subject, day, week))} />
            </div>
          ))}
        {subject.frequency === 'MONTHLY' && (
          <>
            <DayChips label={`${title} days`} days={daysIn()} disabled={disabled} onToggle={(day) => onChange(toggleDay(subject, day))} />
            {subject.sessions.map((s) => (
              <div key={s.day} className="flex flex-wrap items-center gap-2">
                <span className="w-20 text-xs text-slate-600">{s.day}</span>
                <div role="group" aria-label={`${s.day} pattern`} className="flex flex-wrap gap-1">
                  {OCCURRENCES.map((o: Occurrence) => {
                    const on = (s.occurrences ?? []).includes(o);
                    return (
                      <button
                        key={o}
                        type="button"
                        aria-pressed={on}
                        disabled={disabled}
                        className={chip(on)}
                        onClick={() => {
                          const current = s.occurrences ?? [];
                          const next = o === 'EVERY' ? ['EVERY' as Occurrence] : current.includes(o) ? current.filter((x) => x !== o) : [...current.filter((x) => x !== 'EVERY'), o];
                          onChange(setOccurrences(subject, s.day, next.length ? next : ['EVERY']));
                        }}
                      >
                        {OCCURRENCE_LABELS[o]}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </>
        )}
        {suggested !== null && <p className="text-xs text-slate-600">At {formatMinutes(meta.defaultSessionMinutes)} a class, {formatMinutes(subject.totalMinutes)} is {suggested} {suggested === 1 ? 'class' : 'classes'} {period}.</p>}
      </div>

      {subject.sessions.length > 0 && (
        <div className="mt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-900">Class times <span className="font-normal text-slate-600">({zoneLabel(tutorTools?.timeZone)})</span></p>
            {editingLengths
              ? <Button type="button" size="sm" variant="ghost" className="h-10 text-brand-700" disabled={disabled} onClick={() => { setCustomizing(false); onChange(restoreEqualSplit(subject)); }}>Restore equal distribution</Button>
              : <Button type="button" size="sm" variant="ghost" className="h-10 text-brand-700" disabled={disabled} onClick={() => setCustomizing(true)}>Edit session durations</Button>}
          </div>
          <ul role="list" className="mt-1 divide-y divide-slate-200 rounded-md border border-slate-200">
            {subject.sessions.length > 1 && (
              <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-t-md bg-brand-50 px-3 py-2.5 text-sm" data-testid="all-days-time">
                <div className="min-w-[6rem]">
                  <p className="font-semibold text-slate-900">Same time every day</p>
                  <p className="text-slate-600">{allStart || subject.sessions.every((s) => !s.start) ? 'Fills every day below' : 'Days differ now'}</p>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
                    <span className="w-8 sm:w-auto">From</span>
                    <Input aria-label="Every day start time" type="time" disabled={disabled} className="w-auto" value={allStart ?? ''} onChange={(e) => onChange(setAllStarts(subject, e.target.value))} />
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
                    <span className="w-8 sm:w-auto">To</span>
                    <Input aria-label="Every day end time" type="time" disabled={disabled || !allStart || !allEnd} className="w-auto" value={allEnd ?? ''} onChange={(e) => onChange(setAllEnds(subject, e.target.value))} />
                  </label>
                </div>
              </li>
            )}
            {subject.sessions.map((s, i) => (
              <li key={`${s.week ?? 0}-${s.day}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2.5 text-sm">
                <div className="min-w-[6rem]">
                  <p className="font-medium text-slate-900">
                    {sessionLabel(s, subject.frequency)}
                    {subject.frequency === 'MONTHLY' && classesIn(s, 'MONTHLY') > 1 && <span className="ml-1 text-xs font-normal text-slate-600">x {classesIn(s, 'MONTHLY')} a month</span>}
                  </p>
                  {editingLengths ? (
                    <div className="mt-1"><DurationControl label={sessionLabel(s, subject.frequency)} minutes={s.durationMinutes} disabled={disabled} onChange={(m) => onChange(setSessionDuration(subject, i, m))} /></div>
                  ) : (
                    <p className="text-slate-600">{formatMinutes(s.durationMinutes)}</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
                    <span className="w-8 sm:w-auto">From</span>
                    <Input aria-label={`${sessionLabel(s, subject.frequency)} start time`} type="time" disabled={disabled} className="w-auto" value={s.start ?? ''} onChange={(e) => onChange(setSessionStart(subject, i, e.target.value))} />
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
                    <span className="w-8 sm:w-auto">To</span>
                    <Input aria-label={`${sessionLabel(s, subject.frequency)} end time`} type="time" disabled={disabled || !s.start} className="w-auto" value={s.end ?? ''} onChange={(e) => onChange(setSessionEnd(subject, i, e.target.value))} />
                  </label>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="text-xs text-slate-600">{subject.sessions.some((s) => !s.start) ? 'Set the times to choose a tutor.' : ''}</p>
            <p role="status" className={`text-sm font-medium ${matches ? 'text-slate-700' : 'text-amber-800'}`} data-total-status={matches ? 'ok' : 'off'}>
              Total: {hoursText(planned)} / {hoursWords(subject.totalMinutes)} {period}
              {subject.frequency === 'MONTHLY' && <span className="ml-2 text-xs font-normal text-slate-600">{totalClasses(subject)} classes a month</span>}
            </p>
          </div>
        </div>
      )}
      {mismatch && <p role="alert" className="mt-2 text-sm font-medium text-amber-800">{mismatch}</p>}
      {!mismatch && problem && <p className="mt-3 text-sm text-amber-800">Still needed: {problem === 'Choose the required level.' ? "Set the student's Grade / Class first." : problem}</p>}

      <div className="mt-5 flex flex-wrap items-end gap-x-4 gap-y-2 border-t border-slate-100 pt-4">
        <div className="w-full sm:w-48">
          <label htmlFor={`${id}-start`} className={FIELD_LABEL}>Classes start on <span className="font-normal text-slate-600">(optional)</span></label>
          <Input
            id={`${id}-start`}
            aria-label={`Start date ${index + 1}`}
            type="date"
            disabled={disabled || running}
            value={subject.startDate ?? ''}
            onChange={(e) => {
              const { startDate: _previous, ...rest } = subject;
              void _previous;
              onChange(e.target.value ? { ...rest, startDate: e.target.value } : rest);
            }}
          />
        </div>
      </div>

      {tutorTools && subject.subjectId && <AssignedTutor subjectId={subject.subjectId} subjectName={subject.subjectName} tools={tutorTools} saved={saved} draft={subject} onUseTime={disabled ? undefined : (start) => onChange(setAllStarts(subject, start))} />}
    </section>
  );
}

/** What the parent agreed for a subject. More than one line for a subject adds up, as in the API. */
const agreedOf = (subjects: ReadonlyArray<{ id: string; name: string }>, suggestions: ScheduleSuggestion[], subjectId: string): AgreedHours | null =>
  agreedHours(suggestions.filter((s) => (s.subjectId ?? subjects.find((r) => r.name.toLowerCase() === s.subject.trim().toLowerCase())?.id) === subjectId));

/** A new card starts with the hours the parent agreed to, so only the days and times are left to choose. */
const startFrom = (subject: { id: string; name: string } | undefined, agreed: AgreedHours | null): SubjectSchedule => ({
  ...newSubject(agreed?.period ?? 'WEEKLY'), subjectId: subject?.id ?? '', subjectName: subject?.name ?? '', totalMinutes: agreed?.minutes ?? 0,
});

/** Stage 2 editor for the preferred timetable: one card per subject, each with its own frequency, hours and days. */
export function SubjectScheduleEditor({ id, label, meta, value, onChange, disabled = false, previous, suggestions = [], studentGrade, onCreateSubject, tutorTools }: EditorProps) {
  const lists = meta.schedule ?? { subjects: [], grades: [], defaultSessionMinutes: 60, canAddSubject: false };
  const [newName, setNewName] = React.useState('');
  const [adding, setAdding] = React.useState(false);
  const [addError, setAddError] = React.useState<string | null>(null);

  const subjects = value.subjects;
  const set = (next: SubjectSchedule[]) => onChange({ ...value, subjects: next });
  const taken = new Set(subjects.map((s) => s.subjectId).filter(Boolean));
  const totals = planTotals(subjects);
  const conflicts = findConflicts(subjects);
  const storedKeys = new Map((isScheduleValue(previous) ? previous.subjects : []).map((s) => [s.subjectId, matchKey(s)]));
  const legacy = Array.isArray(previous) ? previous.filter((r): r is Record<string, string> => !!r && typeof r === 'object') : [];

  const byName = (list: Array<{ id: string; name: string }>, name: string) => list.find((r) => r.name.toLowerCase() === name.trim().toLowerCase());
  // One grade only: the student's Grade / Class. A subject never asks for its own level.
  const grade = studentGrade ? byName(lists.grades, studentGrade) : undefined;
  const withGrade = (s: SubjectSchedule): SubjectSchedule => (grade ? { ...s, gradeId: grade.id, gradeName: grade.name } : s);
  const fromSales = (s: ScheduleSuggestion) => {
    const subject = byName(lists.subjects, s.subject);
    set([...subjects, withGrade(startFrom(subject, agreedOf(lists.subjects, suggestions, subject?.id ?? '')))]);
  };
  // The Subjects panel asks for a subject's schedule card here, so the Mentor goes straight from a subject to how often, which days, which time and the tutor.
  const latest = React.useRef({ subjects, lists, set, withGrade, disabled, suggestions });
  latest.current = { subjects, lists, set, withGrade, disabled, suggestions };
  React.useEffect(() => {
    const onAdd = (e: Event) => {
      const subjectId = (e as CustomEvent<{ subjectId?: string }>).detail?.subjectId;
      const c = latest.current;
      if (!subjectId || c.disabled || c.subjects.some((s) => s.subjectId === subjectId) || c.subjects.length >= 15) return;
      const ref = c.lists.subjects.find((s) => s.id === subjectId);
      c.set([...c.subjects, c.withGrade(startFrom({ id: subjectId, name: ref?.name ?? '' }, agreedOf(c.lists.subjects, c.suggestions, subjectId)))]);
    };
    window.addEventListener('mentoring:schedule-add-subject', onAdd);
    return () => window.removeEventListener('mentoring:schedule-add-subject', onAdd);
  }, []);
  // A subject that has no level yet (added before the student's grade was set, or saved by an older version) takes the student's grade.
  const needsGrade = !!grade && subjects.some((s) => !s.gradeId);
  React.useEffect(() => {
    if (needsGrade) set(subjects.map((s) => (s.gradeId ? s : withGrade(s))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsGrade, grade?.id]);
  const pending = suggestions.filter((s) => {
    const ref = byName(lists.subjects, s.subject);
    return !ref || !taken.has(ref.id);
  });
  const agreedFor = (subject: Pick<SubjectSchedule, 'subjectId'>) => agreedOf(lists.subjects, suggestions, subject.subjectId);
  const isSaved = (subject: SubjectSchedule) => storedKeys.get(subject.subjectId) === matchKey(subject);
  const ready = scheduleProblem(value, { subjects: lists.subjects, grades: lists.grades })
    ?? subjects.filter((s) => !isSaved(s)).map((s) => agreedHoursProblem(s, agreedFor(s))).find((p) => p !== null) ?? null;

  // An overlap that was already saved does not stop other edits. A new one does, here and on the server.
  const newClash = subjects.some((s) => !isSaved(s) && subjects.some((o) => o !== s && findConflicts([s, o]).length > 0));

  const create = async () => {
    if (!onCreateSubject || !newName.trim()) return;
    setAdding(true);
    setAddError(null);
    try {
      await onCreateSubject(newName.trim());
      setNewName('');
    } catch (e) {
      setAddError(e instanceof Error && e.message ? e.message : 'The subject could not be added. Check that you have access to reference data.');
    }
    setAdding(false);
  };

  return (
    <div id={id} className="space-y-3" aria-label={label}>
      {legacy.length > 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <p className="font-medium">Earlier timetable, without subjects</p>
          <p className="mt-0.5">{legacy.map((r) => `${r.day ?? ''} ${fmtClock(r.start)}${r.end ? ` to ${fmtClock(r.end)}` : ''}`.trim()).join(', ')}</p>
          <p className="mt-0.5">Saving a subject schedule replaces it.</p>
        </div>
      )}

      {subjects.length === 0 && <p className="text-sm text-slate-500">No subjects yet.</p>}

      {subjects.map((subject, index) => (
        <SubjectCard
          key={index}
          index={index}
          baseId={id}
          subject={subject}
          meta={lists}
          takenIds={taken}
          agreed={agreedFor(subject)}
          agreedFor={agreedFor}
          disabled={disabled}
          running={!!subject.subjectId && !!tutorTools?.lockedSubjectIds?.includes(subject.subjectId)}
          tutorTools={tutorTools}
          saved={isSaved(subject)}
          onChange={(next) => set(subjects.map((s, i) => (i === index ? next : s)))}
          onRemove={() => set(subjects.filter((_, i) => i !== index))}
        />
      ))}

      {!tutorTools?.addFromListOnly && <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" disabled={disabled} blockedReason={subjects.length >= 15 && 'You can add at most 15 subjects.'} onClick={() => set([...subjects, withGrade(newSubject('WEEKLY'))])}>
          <Plus aria-hidden className="mr-1 h-3.5 w-3.5" />Add subject
        </Button>
        {pending.map((s) => (
          <button key={`${s.subject}-${s.grade}`} type="button" disabled={disabled} className={chip(false)} onClick={() => fromSales(s)}>
            Add {s.subject} from Sales
          </button>
        ))}
      </div>}

      {lists.canAddSubject && onCreateSubject ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-slate-600">
            Subject not in the list?
            <Input aria-label="New subject name" placeholder="New subject name" disabled={disabled || adding} className="h-9 w-56" value={newName} maxLength={100} onChange={(e) => setNewName(e.target.value)} />
          </label>
          <Button type="button" size="sm" variant="outline" isLoading={adding} disabled={disabled} blockedReason={!newName.trim() && 'Type the subject name first.'} onClick={create}>Add to subject list</Button>
          {addError && <p role="alert" className="text-xs font-medium text-red-600">{addError}</p>}
        </div>
      ) : null}

      {subjects.length > 0 && (
        <div className="rounded-md bg-slate-50 px-3 py-2.5 text-sm text-slate-700" data-testid="schedule-plan-totals">
          <p className="font-medium text-slate-800">Learning plan: {totals.subjects} {totals.subjects === 1 ? 'subject' : 'subjects'}</p>
          <ul role="list" className="mt-0.5 space-y-0.5">
            {FREQUENCIES.filter((f) => totals.byFrequency[f].subjects > 0).map((f) => (
              <li key={f}>{FREQUENCY_LABELS[f]}: {hoursWords(totals.byFrequency[f].minutes)} {PERIOD_LABELS[f]} across {totals.byFrequency[f].subjects} {totals.byFrequency[f].subjects === 1 ? 'subject' : 'subjects'}</li>
            ))}
          </ul>
          <p className="mt-0.5 text-slate-600">About {hoursWords(totals.monthlyEquivalentMinutes)} a month in all (4 weeks).</p>
        </div>
      )}

      {conflicts.length > 0 && (
        <div role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="schedule-conflicts">
          <p className="font-medium">Overlapping times</p>
          <ul role="list" className="mt-0.5 list-disc pl-4">
            {conflicts.map((c, i) => <li key={i}>{conflictMessage(c)}</li>)}
          </ul>
          {newClash && <p className="mt-0.5 font-medium">Change one of these times to save.</p>}
        </div>
      )}

      {ready && subjects.length > 0 && <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="schedule-not-ready">Not ready to save: {ready}</p>}
    </div>
  );
}

/** The saved schedule for people who cannot edit it: one block per subject with its classes. */
export function SubjectScheduleView({ value, assignments = [], tools }: { value: ScheduleValue; assignments?: AssignmentView[]; tools?: TutorTools }) {
  return (
    <div className="space-y-2" data-testid="schedule-view">
      {value.subjects.map((subject) => (
        <div key={subject.subjectId} className="rounded-md bg-slate-50 px-3 py-2">
          <p className="text-sm font-medium text-slate-900">{subject.subjectName}</p>
          <p className="text-xs text-slate-500">{[subject.gradeName, FREQUENCY_LABELS[subject.frequency], `${minutesToHoursText(subject.totalMinutes)} hours ${PERIOD_LABELS[subject.frequency]}`].join(' · ')}</p>
          {assignments.filter((a) => a.subjectId === subject.subjectId).map((a) => (
            <p key={a.id} className="mt-1 text-xs text-slate-700" data-testid="schedule-view-tutor">
              Tutor: <span className="font-medium text-slate-900">{a.tutorName}</span>{a.status === 'NEEDS_REVIEW' ? ', needs review' : ''}
            </p>
          ))}
          {/* The subject's Meet link: the assigned Mentor can change it here while the student is being activated or is Active. */}
          {assignments.filter((a) => a.subjectId === subject.subjectId).slice(0, 1).map((a) => <SubjectMeetLink key={`link-${a.id}`} subjectId={subject.subjectId} link={a.meetLink ?? null} tools={tools} />)}
          <ul role="list" className="mt-1 flex flex-wrap gap-1">
            {subject.sessions.map((s) => (
              <li key={`${s.week ?? 0}-${s.day}`} className="rounded border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-700">
                {sessionLabel(s, subject.frequency)}, {formatMinutes(s.durationMinutes)}
                {s.start ? `, ${fmtClock(s.start)}${s.end ? ` to ${fmtClock(s.end)}` : ''}` : ''}
                {subject.frequency === 'MONTHLY' && classesIn(s, 'MONTHLY') > 1 ? `, ${classesIn(s, 'MONTHLY')} a month` : ''}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
