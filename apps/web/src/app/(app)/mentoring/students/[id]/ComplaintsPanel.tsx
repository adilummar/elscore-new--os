"use client";

import * as React from 'react';
import { ChevronRight } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import {
  CATEGORY_CHOICES, RAISED_BY_CHOICES, RaisedBy, categoriesFor, whoOf, CHANNEL_CHOICES, COMMUNICATION_CHOICES, ComplaintDetail, ComplaintDraft, ComplaintList, ComplaintRow, ENTRY_LABELS, PRIORITY_CHOICES, PRIORITY_TONE, ResolutionDraft, SETTABLE_STATUS_CHOICES, SLA_CHOICES, STAGE_CHOICES, STAGE_TONE,
  ackStateLabel, ackText, ackTone, complaintProblems, emptyComplaintDraft, emptyResolutionDraft, minutesText, payloadOfComplaint, payloadOfResolution, resolutionProblems, stillToTellText,
} from '../../complaint-view';
import { mentoringApi } from '../../mentoring-client';
import { dayLabel, longDayLabel } from '../../timetable-view';
import { businessTodayIso, fmtDateTime } from '@/lib/time';

const AREA = 'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-slate-50';
/** A moment in business time, 12-hour, with India time beside it. */
const when = (iso: string | null | undefined) => (iso ? fmtDateTime(iso) : '');
export type Call = (label: string, path: string, body: unknown, done: string, after?: () => void) => void;

// ─── One complaint in the list ──────────────────────────────────────────────────────────────────────────────────
export function ComplaintCard({ c, onOpen }: { c: ComplaintRow; onOpen: () => void }) {
  return (
    <article aria-label={c.title} className="rounded-md border border-slate-200 bg-white p-3" data-testid="complaint-card" data-stage={c.stage}>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-sm font-semibold text-slate-900">{c.title}<span className="ml-2 font-normal text-slate-500">{c.number}</span></h3>
        <Badge variant={PRIORITY_TONE[c.priority] ?? 'default'}>{c.priorityLabel}</Badge>
        <Badge variant={STAGE_TONE[c.stage]} data-testid="complaint-stage">{c.stageLabel}</Badge>
      </div>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {([['Category', c.categoryLabel], ['Status', c.statusLabel], ['Raised by', c.raisedByLabel ?? 'Parent'], ['Parent', c.parentName || 'n/a'], ['Received', when(c.receivedAt)], ['Assigned to', c.assignedToName ?? 'No one'], ['Resolution time', c.resolutionMinutes !== null ? minutesText(c.resolutionMinutes) : 'Not resolved yet']] as Array<[string, string]>)
          .map(([k, v]) => <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="text-slate-900">{v}</dd></div>)}
      </dl>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {c.ack.state && <Badge variant={ackTone(c.ack)} data-testid="complaint-sla">{c.ack.state === 'RESOLVED' ? '' : 'Acknowledgement: '}{ackStateLabel(c.ack)}</Badge>}
        {c.stillToTell && <Badge variant="warning">{stillToTellText(c.raisedBy)}</Badge>}
        <span className="text-xs text-slate-600">{ackText(c.ack)}</span>
        <span className="ml-auto"><Button type="button" size="sm" variant="outline" onClick={onOpen}>Open</Button></span>
      </div>
    </article>
  );
}

// ─── Logging a complaint ────────────────────────────────────────────────────────────────────────────────────────
export function ComplaintForm({ draft, busy = false, error = null, tutors = [], onChange, onSubmit, onCancel }: { draft: ComplaintDraft; busy?: boolean; error?: string | null; tutors?: Array<{ userId: string; name: string }>; onChange: (d: ComplaintDraft) => void; onSubmit: () => void; onCancel: () => void }) {
  const set = <K extends keyof ComplaintDraft>(k: K, v: ComplaintDraft[K]) => onChange({ ...draft, [k]: v });
  const problems = complaintProblems(draft);
  const raisedBy = draft.raisedBy ?? 'PARENT';
  const who = whoOf(raisedBy);
  const categories = categoriesFor(raisedBy);
  const own = raisedBy === 'MENTOR';
  const pick = (v: RaisedBy) => onChange({ ...draft, raisedBy: v, category: categoriesFor(v).some(([c]) => c === draft.category) ? draft.category : '', tutorUserId: v === 'TUTOR' ? draft.tutorUserId : '' });
  return (
    <section aria-label="Log a complaint" className="rounded-md border border-slate-200 bg-slate-50 p-3" data-testid="complaint-form">
      <h3 className="mb-2 text-sm font-semibold text-slate-900">{raisedBy === 'TUTOR' ? 'Log a complaint from a tutor' : own ? 'Raise a complaint as a mentor' : 'Log a complaint for the parent'}</h3>
      <fieldset className="mb-3">
        <legend className="mb-1 text-sm font-medium text-slate-700">Who is complaining</legend>
        <div role="radiogroup" aria-label="Who is complaining" className="inline-flex overflow-hidden rounded-md border border-slate-300 bg-white" data-testid="raised-by">
          {RAISED_BY_CHOICES.map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={raisedBy === v} onClick={() => pick(v)}
              className={`min-h-11 px-4 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 ${raisedBy === v ? 'bg-brand-600 text-white' : 'text-slate-800 hover:bg-slate-50'}`}>{l}</button>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">Complaint title <span className="text-red-600">required</span></span><Input value={draft.title} onChange={(e) => set('title', e.target.value)} /></label>
        <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">{own && draft.category !== 'PARENT' ? 'Parent it is about, if any' : <>{raisedBy === 'PARENT' ? 'Parent' : 'Parent it is about'} <span className="text-red-600">required</span></>}</span><Input value={draft.parentName} onChange={(e) => set('parentName', e.target.value)} /></label>
        {raisedBy === 'TUTOR'
          ? <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">Tutor who complained <span className="text-red-600">required</span></span>
              <Select value={draft.tutorUserId ?? ''} onChange={(e) => set('tutorUserId', e.target.value)}><option value="">Choose a tutor</option>{tutors.map((t) => <option key={t.userId} value={t.userId}>{t.name}</option>)}</Select></label>
          : tutors.length > 0 && <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">Tutor it is about, if any</span>
              <Select value={draft.tutorUserId ?? ''} onChange={(e) => set('tutorUserId', e.target.value)}><option value="">Not about one tutor</option>{tutors.map((t) => <option key={t.userId} value={t.userId}>{t.name}</option>)}</Select></label>}
        <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">Category <span className="text-red-600">required</span></span>
          <Select value={draft.category} onChange={(e) => set('category', e.target.value)}><option value="">Choose a category</option>{categories.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></label>
        <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">Priority</span>
          <Select value={draft.priority} onChange={(e) => set('priority', e.target.value)}>{PRIORITY_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></label>
        {!own && <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">How the {who} made it <span className="text-red-600">required</span></span>
          <Select value={draft.channel} onChange={(e) => set('channel', e.target.value)}><option value="">Choose</option>{CHANNEL_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></label>}
        {!own && <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">When the {who} made it</span><Input type="datetime-local" value={draft.receivedAtLocal} onChange={(e) => set('receivedAtLocal', e.target.value)} /></label>}
        <label className="block text-sm sm:col-span-2"><span className="mb-1 block font-medium text-slate-700">{own ? 'What the complaint is about' : `What the ${who} complained about`} <span className="text-red-600">required</span></span><textarea className={AREA} rows={4} value={draft.description} onChange={(e) => set('description', e.target.value)} /></label>
        <label className="block text-sm sm:col-span-2"><span className="mb-1 block font-medium text-slate-700">Supporting material, if any</span><Input value={draft.supportingNote} placeholder="Say what exists, for example a screenshot you kept. Files are not stored here." onChange={(e) => set('supportingNote', e.target.value)} /></label>
      </div>
      <p className="mt-1 text-xs text-slate-600">{own ? 'This goes to the Mentoring Head, who has two working hours to acknowledge it. The parent and the tutor are not told.' : `The two-hour acknowledgement target counts working hours from the time the ${who} made the complaint. Leave the time empty if it is now.`}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" isLoading={busy} disabled={busy || problems.length > 0} onClick={onSubmit}>{own ? 'Raise the complaint' : 'Log the complaint'}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        {problems.length > 0 && <p className="text-xs text-slate-600" data-testid="complaint-missing">Still needed: {problems.join(', ')}.</p>}
      </div>
      {error && <p role="alert" className="mt-2 text-xs font-medium text-red-600">{error}</p>}
    </section>
  );
}

// ─── The two clocks ─────────────────────────────────────────────────────────────────────────────────────────────
export function ClockPanel({ c }: { c: ComplaintDetail }) {
  const { ack } = c;
  const answered = ack.state === 'RESOLVED';
  // After a reopening the first answer is older than the clock that is shown, so its time is left out.
  const at = ack.firstResponseAt && ack.firstResponseAt >= ack.startedAt ? `, ${when(ack.firstResponseAt)}` : '';
  return (
    <section aria-label="Response and resolution time" className="grid gap-3 rounded-md border border-slate-200 bg-white p-3 sm:grid-cols-2" data-testid="clock-panel">
      <div>
        <h4 className="text-sm font-semibold text-slate-900">Acknowledgement</h4>
        <p className="mt-1 text-sm text-slate-900" data-testid="ack-state">{answered ? `${ack.metSla === false ? `Late by ${minutesText(ack.overdueMinutes)}` : 'On time'}${at}` : ack.dueAt ? `Due ${when(ack.dueAt)}` : 'No target set'}</p>
        {!answered && ack.dueAt && <p className="mt-1 text-xs text-slate-600">{ackText(ack)}</p>}
      </div>
      <div>
        <h4 className="text-sm font-semibold text-slate-900">Resolution time</h4>
        <p className="mt-1 text-sm text-slate-900" data-testid="resolution-time">{c.resolutionMinutes !== null ? `${minutesText(c.resolutionMinutes)} after it was received` : 'Not resolved yet'}</p>
      </div>
    </section>
  );
}

// ─── The timeline for staff ─────────────────────────────────────────────────────────────────────────────────────
/** "Message from the parent" is the wrong name when a tutor or a mentor complained. */
const entryLabel = (kind: string, who: ReturnType<typeof whoOf>) => (ENTRY_LABELS[kind] ?? kind).replace('parent', who);

export function Timeline({ entries, who = 'parent' }: { entries: ComplaintDetail['entries']; who?: ReturnType<typeof whoOf> }) {
  // Parents have no login and tutors are not shown complaints, so nobody but staff reads this. The mark says what must stay with staff.
  return (
    <ol className="space-y-2" aria-label="History" data-testid="timeline">
      {entries.map((e, i) => (
        <li key={`${e.kind}-${i}`} className="border-l-2 border-slate-200 pl-3 text-sm" data-visibility={e.visibility}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-slate-900">{entryLabel(e.kind, who)}</span>
            {e.visibility === 'INTERNAL' && <Badge variant="default">Staff only</Badge>}
          </div>
          {e.text && <p className="whitespace-pre-wrap break-words text-slate-700">{e.text}</p>}
          <p className="text-xs text-slate-600">{when(e.at)}{e.by ? `, ${e.by}` : ''}</p>
        </li>
      ))}
    </ol>
  );
}

// ─── The actions ────────────────────────────────────────────────────────────────────────────────────────────────
const REQUIRED = <span className="text-red-600">required</span>;
const STEP_BOX = 'space-y-3 rounded-md border border-brand-200 bg-brand-50/40 p-3';

/** Where the complaint is: acknowledged, resolved, and the person who complained told. */
export function Steps({ c }: { c: ComplaintDetail }) {
  const resolved = c.status === 'RESOLVED';
  const done = [c.acknowledged !== null, resolved, resolved && !c.stillToTell];
  const now = done.indexOf(false);
  return (
    <ol aria-label="Progress" className="flex flex-wrap gap-x-4 gap-y-1 text-sm" data-testid="steps">
      {['Acknowledge', 'Resolve', `Tell the ${whoOf(c.raisedBy)}`].map((label, i) => (
        <li key={label} aria-current={i === now ? 'step' : undefined} className={`flex items-center gap-1.5 ${done[i] ? 'text-emerald-800' : i === now ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>
          <span aria-hidden="true" className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-xs font-semibold ${done[i] ? 'bg-emerald-100 text-emerald-800' : i === now ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-700'}`}>
            {done[i] ? <svg viewBox="0 0 20 20" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="3"><path d="M4 10l4 4 8-8" /></svg> : i + 1}
          </span>
          {label}{done[i] && <span className="sr-only">, done</span>}
        </li>
      ))}
    </ol>
  );
}

/** Acknowledging, and telling the person how it was resolved, ask the same thing: how you told them, and a note. */
function ToldForm({ title, hint, button, who, busy, testId, onSubmit, onDirty }: { title: string; hint?: string; button: string; who: string; busy: boolean; testId: string; onSubmit: (v: { channel: string; note: string }) => void; onDirty?: (dirty: boolean) => void }) {
  const [channel, setChannel] = React.useState('');
  const [note, setNote] = React.useState('');
  useDirty(!!(channel || note.trim()), onDirty);
  return (
    <section aria-label={title} className={STEP_BOX} data-testid={testId}>
      <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
      {hint && <p className="text-sm text-slate-700">{hint}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">How you told the {who} {REQUIRED}</span><Select value={channel} onChange={(e) => setChannel(e.target.value)}><option value="">Choose</option>{CHANNEL_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></label>
        <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">Note, if any</span><Input value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      <Button type="button" className="min-h-11" disabled={busy || !channel} onClick={() => onSubmit({ channel, note })}>{button}</Button>
    </section>
  );
}

/** Tells the screen around it whether something typed here is not saved yet. */
function useDirty(dirty: boolean, onDirty?: (dirty: boolean) => void) {
  const report = React.useRef(onDirty);
  report.current = onDirty;
  React.useEffect(() => { report.current?.(dirty); return () => report.current?.(false); }, [dirty]);
}

export function ResolveForm({ who = 'parent', busy, onSubmit, onDirty }: { who?: ReturnType<typeof whoOf>; busy: boolean; onSubmit: (d: ResolutionDraft) => void; onDirty?: (dirty: boolean) => void }) {
  const [d, setD] = React.useState<ResolutionDraft>(() => emptyResolutionDraft(businessTodayIso()));
  const problems = resolutionProblems(d, who);
  useDirty(!!(d.how.trim() || d.communication || d.communicationNote.trim()), onDirty);
  return (
    <section aria-label="Resolve the complaint" className={STEP_BOX} data-testid="resolve-form">
      <h4 className="text-sm font-semibold text-slate-900">Resolve the complaint</h4>
      <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">How was it resolved? {REQUIRED}</span>
        <textarea className={AREA} rows={3} value={d.how} placeholder={`Write it so you can tell the ${who}. Put staff-only details in a note.`} onChange={(e) => setD({ ...d, how: e.target.value })} /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">Has the {who} been told? {REQUIRED}</span>
          <Select value={d.communication} onChange={(e) => setD({ ...d, communication: e.target.value })}><option value="">Choose</option>{COMMUNICATION_CHOICES.map(([v, l]) => <option key={v} value={v}>{l.replace('parent', who)}</option>)}</Select></label>
        <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">Resolution date</span><Input type="date" value={d.resolutionDate} onChange={(e) => setD({ ...d, resolutionDate: e.target.value })} /></label>
      </div>
      {d.communication && d.communication !== 'INFORMED' && <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">Why the {who} has not been told {REQUIRED}</span><Input value={d.communicationNote} onChange={(e) => setD({ ...d, communicationNote: e.target.value })} /><span className="mt-1 block text-xs text-slate-600">The complaint stays marked until you record that the {who} was told.</span></label>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" className="min-h-11" isLoading={busy} disabled={busy || problems.length > 0} onClick={() => onSubmit(d)}>Resolve the complaint</Button>
        {problems.length > 0 && <p className="text-xs text-slate-600" data-testid="resolve-missing">Still needed: {problems.join(', ')}.</p>}
      </div>
    </section>
  );
}

/** One box for everything that is only written down. The type decides where it goes. */
export function NoteForm({ who, canAnswer, busy, onSubmit, onDirty }: { who: ReturnType<typeof whoOf>; canAnswer: boolean; busy: boolean; onSubmit: (path: string, text: string, done: string, clear: () => void) => void; onDirty?: (dirty: boolean) => void }) {
  const types: Array<{ path: string; label: string; done: string }> = [
    { path: 'action', label: 'Action taken, staff only', done: 'The action is recorded.' },
    { path: 'remark', label: 'Remark, staff only', done: 'The remark is added.' },
    { path: 'parent-message', label: `What the ${who} said`, done: `What the ${who} said is recorded.` },
    // Only a Mentor can read an answer here: parents have no login (owner decision 2026-12-17).
    ...(canAnswer ? [{ path: 'respond', label: 'Answer to the mentor', done: 'The answer is recorded. The mentor can read it here.' }] : []),
  ];
  const [path, setPath] = React.useState(types[0].path);
  const [text, setText] = React.useState('');
  const type = types.find((t) => t.path === path) ?? types[0];
  useDirty(!!text.trim(), onDirty);
  return (
    <section aria-label="Add a note" className="space-y-2" data-testid="note-form">
      <Select aria-label="Type of note" value={type.path} onChange={(e) => setPath(e.target.value)}>{types.map((t) => <option key={t.path} value={t.path}>{t.label}</option>)}</Select>
      <textarea aria-label="Note" className={AREA} rows={2} value={text} onChange={(e) => setText(e.target.value)} />
      <Button type="button" variant="outline" className="min-h-11" disabled={busy || !text.trim()} onClick={() => onSubmit(type.path, text, type.done, () => setText(''))}>Save the note</Button>
    </section>
  );
}

/** Something that is needed only now and then: one line until it is opened. */
function Fold({ title, testId, open = false, children }: { title: string; testId: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="group rounded-md border border-slate-200" data-testid={testId}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 px-3 text-sm font-medium text-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"><ChevronRight className="h-4 w-4 transition-transform motion-safe:duration-150 group-open:rotate-90" aria-hidden="true" />{title}</summary>
      <div className="space-y-4 border-t border-slate-200 p-3">{children}</div>
    </details>
  );
}

/** What a closed panel would lose, asked about once. */
export const confirmClose = (dirty: boolean) => !dirty || window.confirm('You typed something that is not saved. Close without saving it?');

export function ComplaintDetailView({ c, handlers, busy, error, notice = null, call, onClose, inDrawer = false, onDirty }: { c: ComplaintDetail; handlers: Array<{ userId: string; name: string }>; busy: boolean; error: string | null; notice?: string | null; call: Call; onClose: () => void; inDrawer?: boolean; onDirty?: (dirty: boolean) => void }) {
  const base = `/mentoring/complaints/${c.id}`;
  const a = c.actions;
  const who = whoOf(c.raisedBy);
  const [status, setStatus] = React.useState('');
  const [statusNote, setStatusNote] = React.useState('');
  const [assignee, setAssignee] = React.useState('');
  const [escalate, setEscalate] = React.useState(false);
  const [reason, setReason] = React.useState('');
  const [reopenReason, setReopenReason] = React.useState('');
  const dirty = React.useRef<Record<string, boolean>>({});
  const mark = (key: string) => (d: boolean) => { dirty.current[key] = d; onDirty?.(Object.values(dirty.current).some(Boolean)); };
  useDirty(!!(statusNote.trim() || reason.trim() || reopenReason.trim()), mark('more'));
  const resolved = c.status === 'RESOLVED';
  const tell = `Tell the ${who} how it was resolved`;
  const noteForm = <NoteForm who={who} canAnswer={a.canRespond && who === 'mentor'} busy={busy} onDirty={mark('note')} onSubmit={(path, text, done, clear) => call(path, `${base}/${path}`, { text }, done, clear)} />;
  return (
    <section aria-label="Complaint detail" className={inDrawer ? 'space-y-4' : 'space-y-4 rounded-md border border-brand-200 bg-white p-3'} data-testid="complaint-detail">
      {(notice || error) && (
        <div className={inDrawer ? 'sticky -top-5 z-10 -mx-1 bg-white px-1 py-1' : undefined}>
          {notice && <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800" data-testid="detail-notice">{notice}</p>}
          {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>}
        </div>
      )}
      {!inDrawer && (
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">{c.title}</h3>
            <p className="text-xs text-slate-600">{c.number}, {c.studentName}</p>
          </div>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>Close</Button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2"><Badge variant={STAGE_TONE[c.stage]}>{c.statusLabel}</Badge><Badge variant={PRIORITY_TONE[c.priority] ?? 'default'}>{c.priorityLabel} priority</Badge><Badge variant="default">{c.categoryLabel}</Badge>{c.stillToTell && <Badge variant="warning">{stillToTellText(c.raisedBy)}</Badge>}</div>
      <p className="whitespace-pre-wrap break-words text-sm text-slate-800">{c.description}</p>
      <Steps c={c} />

      {c.resolution && (
        <section aria-label="Resolution" className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm" data-testid="resolution">
          <h4 className="font-semibold text-emerald-900">How it was resolved</h4>
          <p className="whitespace-pre-wrap break-words text-emerald-900">{c.resolution.how}</p>
          {c.resolution.remarks && <p className="whitespace-pre-wrap break-words text-emerald-800">{c.resolution.remarks}</p>}
          <p className="mt-1 text-xs text-emerald-800">Resolved on {c.resolution.date ? longDayLabel(c.resolution.date) : 'an unknown date'} by {c.resolution.resolvedByName ?? 'a user'}. {c.resolution.communicationLabel}.{c.resolution.communicationNote ? ` ${c.resolution.communicationNote}` : ''}</p>
        </section>
      )}
      {a.canAcknowledge && <ToldForm testId="ack-form" title="Next: acknowledge the complaint" hint={`Tell the ${who} you received it, then record it here.`} button="Record the acknowledgement" who={who} busy={busy} onDirty={mark('step')} onSubmit={(v) => call('ack', `${base}/acknowledge`, v, 'The complaint is acknowledged.')} />}
      {a.canResolve && <ResolveForm who={who} busy={busy} onDirty={mark('step')} onSubmit={(d) => call('resolve', `${base}/resolve`, payloadOfResolution(d), d.communication === 'INFORMED' ? 'The complaint is resolved.' : `The complaint is resolved. The ${who} still has to be told.`)} />}
      {a.canTell && <ToldForm testId="tell-form" title={`Next: ${tell.charAt(0).toLowerCase()}${tell.slice(1)}`} button={`Record that the ${who} was told`} who={who} busy={busy} onDirty={mark('step')} onSubmit={(v) => call('told', `${base}/told`, v, `Recorded: the ${who} has been told.`)} />}
      {(!resolved || c.stillToTell) && !a.canAcknowledge && !a.canResolve && !a.canTell && <p className="rounded-md bg-slate-50 p-3 text-sm text-slate-700" data-testid="who-answers">Only {c.answeredBy ?? 'the Mentoring Head'} can {resolved ? `record that the ${who} was told` : c.acknowledged ? 'resolve this complaint' : 'acknowledge and resolve this complaint'}.{a.canHandle ? ' You can still add a note.' : ''}</p>}

      {/* One place for the form, open or folded, so a note being typed is not lost when the complaint is resolved. */}
      {a.canHandle && <Fold title="Add a note" testId="note-fold" open={!resolved}>{noteForm}</Fold>}

      {a.canHandle && (a.canSetStatus || a.canAssign || resolved) && (
        <Fold testId="more-actions" title={resolved ? 'Reopen the complaint' : a.canSetStatus ? 'Change the status, assign or escalate' : 'Assign or escalate'}>
          {a.canSetStatus && (
            <div className="space-y-2" data-testid="status-form">
              <h4 className="text-sm font-semibold text-slate-900">Change the status</h4>
              <div className="grid gap-2 sm:grid-cols-2">
                <Select aria-label="New status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Choose a status</option>{SETTABLE_STATUS_CHOICES.filter(([v]) => v !== c.status).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
                <Input aria-label="Status note" placeholder="Note, staff only" value={statusNote} onChange={(e) => setStatusNote(e.target.value)} />
              </div>
              <Button type="button" variant="outline" className="min-h-11" disabled={busy || !status} onClick={() => call('status', `${base}/status`, { status, note: statusNote }, 'The status is changed.', () => { setStatus(''); setStatusNote(''); })}>Change the status</Button>
            </div>
          )}
          {a.canAssign && (
            <div className="space-y-2" data-testid="assign-form">
              <h4 className="text-sm font-semibold text-slate-900">Assign or escalate</h4>
              <Select aria-label="Staff member" value={assignee} onChange={(e) => setAssignee(e.target.value)}><option value="">Choose a staff member</option>{handlers.filter((h) => h.userId !== c.assignedToUserId && !(who === 'mentor' && h.userId === c.loggedByUserId)).map((h) => <option key={h.userId} value={h.userId}>{h.name}</option>)}</Select>
              <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={escalate} onChange={(e) => setEscalate(e.target.checked)} />This is an escalation</label>
              <label className="block text-sm"><span className="mb-1 block text-slate-700">Reason {escalate && REQUIRED}</span><Input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
              <Button type="button" variant="outline" className="min-h-11" disabled={busy || !assignee || (escalate && !reason.trim())} onClick={() => call('assign', `${base}/assign`, { userId: assignee, escalate, reason }, escalate ? 'The complaint is escalated.' : 'The complaint is assigned.', () => { setAssignee(''); setEscalate(false); setReason(''); })}>{escalate ? 'Escalate' : 'Assign'}</Button>
            </div>
          )}
          {resolved && (
            <div className="space-y-2" data-testid="reopen-form">
              {a.canReopen ? (
                <>
                  <label className="block text-sm"><span className="mb-1 block text-slate-700">Why {REQUIRED}</span><Input value={reopenReason} onChange={(e) => setReopenReason(e.target.value)} /></label>
                  <Button type="button" variant="outline" className="min-h-11" disabled={busy || !reopenReason.trim()} onClick={() => call('reopen', `${base}/reopen`, { reason: reopenReason }, 'The complaint is reopened. A new response clock started.', () => setReopenReason(''))}>Reopen the complaint</Button>
                </>
              ) : <p className="text-sm text-slate-700">{a.reopenProblem}</p>}
            </div>
          )}
        </Fold>
      )}

      <dl className="grid gap-x-4 gap-y-1 text-sm text-slate-700 sm:grid-cols-2">
        {([['Raised by', c.raisedByLabel ?? 'Parent'], ['Parent', c.parentName], ['Received', when(c.receivedAt)], ['How it was made', who === 'mentor' ? null : c.channelLabel], ['Logged by', c.loggedByName ?? 'A user'], ['Assigned to', c.assignedToName ?? (c.assignedToUserId ? 'A user' : 'No one')], ['Subject', c.subjectName], [c.raisedBy === 'TUTOR' ? 'Tutor who complained' : 'Tutor', c.tutorName], ['Supporting material', c.supportingNote]] as Array<[string, string | null]>)
          .map(([k, v]) => v ? <div key={k}><dt className="inline font-medium">{k}: </dt><dd className="inline">{v}</dd></div> : null)}
      </dl>
      <ClockPanel c={c} />
      <section aria-label="History"><h4 className="mb-2 text-sm font-semibold text-slate-900">History</h4><Timeline entries={c.entries} who={who} /></section>
    </section>
  );
}

// ─── The page section ───────────────────────────────────────────────────────────────────────────────────────────
/** Parent complaints for one student, logged and handled by the Mentor on the parent's behalf. */
export function ComplaintsPanel({ activationId, parentName = '' }: { activationId: string; parentName?: string }) {
  const [stage, setStage] = React.useState('');
  const [category, setCategory] = React.useState('');
  const [priority, setPriority] = React.useState('');
  const [sla, setSla] = React.useState('');
  const [data, setData] = React.useState<ComplaintList | null>(null);
  const [open, setOpen] = React.useState<ComplaintDetail | null>(null);
  const [handlers, setHandlers] = React.useState<Array<{ userId: string; name: string }>>([]);
  const [creating, setCreating] = React.useState<ComplaintDraft | null>(null);
  const [tutors, setTutors] = React.useState<Array<{ userId: string; name: string }>>([]);
  React.useEffect(() => {
    if (!creating || tutors.length > 0) return;
    let live = true;
    mentoringApi(`/mentoring/students/${activationId}/complaint-tutors`).then((t: Array<{ userId: string; name: string }>) => { if (live) setTutors(t); }).catch(() => undefined);
    return () => { live = false; };
  }, [creating, activationId, tutors.length]);
  const [error, setError] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const query = `?activationId=${encodeURIComponent(activationId)}${stage ? `&stage=${stage}` : ''}${category ? `&category=${category}` : ''}${priority ? `&priority=${priority}` : ''}${sla ? `&sla=${sla}` : ''}`;

  const load = React.useCallback(async () => {
    try {
      setData(await mentoringApi(`/mentoring/complaints${query}`));
      setError(null);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The complaints could not be loaded.');
    }
  }, [query]);
  React.useEffect(() => { void load(); }, [load]);

  const dirty = React.useRef(false);
  const closeComplaint = () => { if (confirmClose(dirty.current)) { setOpen(null); setNotice(null); setActionError(null); } };
  const openComplaint = async (id: string) => {
    setActionError(null);
    try {
      const d: ComplaintDetail = await mentoringApi(`/mentoring/complaints/${id}`);
      setOpen(d);
      if (d.actions.canAssign && handlers.length === 0) setHandlers(await mentoringApi('/mentoring/complaints/handlers'));
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'The complaint could not be opened.');
    }
  };
  const act = async (label: string, run: () => Promise<unknown>, done: string, after?: () => void) => {
    setBusy(label);
    setActionError(null);
    setNotice(null);
    try {
      await run();
      setNotice(done);
      after?.();
      await load();
      if (open) await openComplaint(open.id);
    } catch (e) {
      setActionError(e instanceof Error && e.message ? e.message : 'That could not be done.');
    }
    setBusy(null);
  };
  const call: Call = (label, path, body, done, after) => void act(label, () => mentoringApi(path, 'POST', body), done, after);

  const counts = data?.counts;
  return (
    <section aria-label="Parent complaints" className="space-y-3" data-testid="complaints-panel">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-base font-semibold text-slate-900">Parent complaints</h2>
        {data?.canLog && !creating && <Button type="button" size="sm" onClick={() => { setActionError(null); setCreating(emptyComplaintDraft(parentName)); }}>Log a complaint</Button>}
      </div>
      <p className="text-xs text-slate-600">Parents have no login. You log a complaint for the parent and record every exchange with them. A tutor&apos;s complaint about a parent is logged the same way.</p>
      {counts && <p className="text-sm text-slate-700" data-testid="complaint-counts">Started {counts.STARTED}, ongoing {counts.ONGOING}, resolved {counts.RESOLVED}. Acknowledgement: {counts.APPROACHING} approaching, {counts.BREACHED} breached.</p>}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filters">
        <label className="text-sm"><span className="sr-only">Stage</span><Select value={stage} onChange={(e) => setStage(e.target.value)}><option value="">Any stage</option>{STAGE_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></label>
        <label className="text-sm"><span className="sr-only">Category</span><Select value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Any category</option>{CATEGORY_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></label>
        <label className="text-sm"><span className="sr-only">Priority</span><Select value={priority} onChange={(e) => setPriority(e.target.value)}><option value="">Any priority</option>{PRIORITY_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></label>
        <label className="text-sm"><span className="sr-only">Acknowledgement status</span><Select value={sla} onChange={(e) => setSla(e.target.value)}><option value="">Any acknowledgement status</option>{SLA_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></label>
      </div>
      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {notice && !open && <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
      {actionError && !creating && !open && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{actionError}</p>}
      {creating && <ComplaintForm draft={creating} tutors={tutors} busy={busy !== null} error={actionError} onChange={setCreating} onCancel={() => setCreating(null)} onSubmit={() => void act('create', () => mentoringApi(`/mentoring/students/${activationId}/complaints`, 'POST', payloadOfComplaint(creating)), creating.raisedBy === 'MENTOR' ? 'The complaint is raised. The Mentoring Head has 2 working hours to acknowledge it.' : 'The complaint is logged. The acknowledgement clock is running.', () => setCreating(null))} />}
      {!data && !error && <p className="text-sm text-slate-500">Loading the complaints</p>}
      {data && data.rows.length === 0 && <p className="rounded-md border border-dashed border-slate-300 p-3 text-sm text-slate-500" data-testid="no-complaints">{stage || category || priority || sla ? 'No complaints match these filters.' : 'No complaint has been logged for this student.'}</p>}
      <div className="space-y-2">{data?.rows.map((c) => <ComplaintCard key={c.id} c={c} onOpen={() => { if (!open || confirmClose(dirty.current)) { setNotice(null); void openComplaint(c.id); } }} />)}</div>
      {open && <ComplaintDetailView key={open.id} c={open} handlers={handlers} busy={busy !== null} error={actionError} notice={notice} call={call} onClose={closeComplaint} onDirty={(d) => { dirty.current = d; }} />}
    </section>
  );
}
