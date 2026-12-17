'use client';

import * as React from 'react';
import Link from 'next/link';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';

import { getTutorRecord, type TutorRecord as TutorRecordData, type TutorRecordItem } from './tutor-record-actions';

type Filter = 'ALL' | TutorRecordItem['kind'];

const KIND_LABEL: { [K in TutorRecordItem['kind']]: string } = {
  DEMO_REVIEW: 'Demo review',
  OBSERVATION: 'Class observation',
  MENTOR_FEEDBACK: 'Mentor feedback',
  REVIEW_NOTE: 'Monthly review note',
  COMPLAINT: 'Complaint',
};

const KIND_TONE: { [K in TutorRecordItem['kind']]: string } = {
  DEMO_REVIEW: 'bg-sky-50 text-sky-800 border-sky-200',
  OBSERVATION: 'bg-violet-50 text-violet-800 border-violet-200',
  MENTOR_FEEDBACK: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  REVIEW_NOTE: 'bg-slate-50 text-slate-700 border-slate-200',
  COMPLAINT: 'bg-red-50 text-red-800 border-red-200',
};

const FEEDBACK_TYPE: { [k: string]: string } = { MENTOR_DAILY: 'Daily remark', MENTOR_WEEKLY: 'Weekly rating', DEMO_POST: 'After a demo' };
const plain = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
const fmt = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));

function Good({ label = 'Went well', text }: { label?: string; text: string | null }) {
  if (!text) return null;
  return (
    <div className="rounded-md border border-emerald-100 bg-emerald-50/50 p-2.5">
      <p className="text-xs font-semibold text-emerald-900">{label}</p>
      <p className="mt-0.5 whitespace-pre-line text-sm text-slate-800">{text}</p>
    </div>
  );
}

function Bad({ label = 'Needs improvement', text }: { label?: string; text: string | null }) {
  if (!text) return null;
  return (
    <div className="rounded-md border border-amber-100 bg-amber-50/50 p-2.5">
      <p className="text-xs font-semibold text-amber-900">{label}</p>
      <p className="mt-0.5 whitespace-pre-line text-sm text-slate-800">{text}</p>
    </div>
  );
}

function Body({ item }: { item: TutorRecordItem }) {
  switch (item.kind) {
    case 'DEMO_REVIEW':
      return (
        <div className="space-y-2">
          <p className="text-sm text-slate-600">
            {item.student ?? 'Student'}{item.subjects.length ? `, ${item.subjects.join(', ')}` : ''}.{' '}
            <Link href={`/demos/${item.demoId}`} className="text-brand-700 underline underline-offset-2">Open the demo</Link>
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Good text={item.wentWell} />
            <Bad text={item.needsImprovement} />
          </div>
        </div>
      );
    case 'OBSERVATION':
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          <Good label="Positive" text={item.positive} />
          <Bad label="Negative" text={item.negative} />
        </div>
      );
    case 'MENTOR_FEEDBACK':
      return (
        <p className="text-sm text-slate-800">
          <span className="font-medium">{FEEDBACK_TYPE[item.feedbackType] ?? plain(item.feedbackType)}</span>
          {item.rating ? `, rated ${item.rating} of 5` : ''}
          {item.remarks ? `: ${item.remarks}` : '.'}
        </p>
      );
    case 'REVIEW_NOTE':
      return (
        <p className="whitespace-pre-line text-sm text-slate-800">
          {item.student ? <span className="text-slate-600">{item.student}: </span> : null}
          {item.note}
        </p>
      );
    case 'COMPLAINT':
      return (
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-slate-900">
            {item.title}
            <span className="ml-2 text-xs font-normal text-slate-500">
              {item.raisedBy === 'TUTOR' ? 'Raised by the tutor' : item.raisedBy === 'MENTOR' ? 'Raised by the Mentor' : 'From the parent'}
              {item.student ? `, ${item.student}` : ''}. {plain(item.category)}, {plain(item.priority)} priority. Status: {plain(item.status)}.
            </span>
          </p>
          <p className="whitespace-pre-line text-sm text-slate-800">{item.description}</p>
          {item.resolution && (
            <p className="text-sm text-slate-700">
              <span className="font-medium">Resolved{item.resolvedAt ? ` on ${fmt(item.resolvedAt)}` : ''}:</span> {item.resolution}
            </p>
          )}
        </div>
      );
  }
}

/**
 * Everything recorded about a tutor in one place: demo reviews, class observations, Mentor feedback, monthly-review notes
 * and complaints. Internal; the API serves it only to people with tutor.record.read.
 */
export function TutorRecord({ tutorProfileId, hideObservations = false }: { tutorProfileId: string; hideObservations?: boolean }) {
  const [record, setRecord] = React.useState<TutorRecordData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [hidden, setHidden] = React.useState(false);
  const [filter, setFilter] = React.useState<Filter>('ALL');

  React.useEffect(() => {
    let cancelled = false;
    setRecord(null);
    setError(null);
    setHidden(false);
    getTutorRecord(tutorProfileId).then((r) => {
      if (cancelled) return;
      if (!r.ok) setError(r.message);
      else if ('hidden' in r.data) setHidden(true);
      else setRecord(r.data);
    });
    return () => {
      cancelled = true;
    };
  }, [tutorProfileId]);

  const counts: { kind: TutorRecordItem['kind']; label: string; n: number; note?: string }[] = record
    ? [
        { kind: 'DEMO_REVIEW', label: 'Demo reviews', n: record.summary.demoReviews },
        ...(hideObservations ? [] : [{ kind: 'OBSERVATION' as const, label: 'Observations', n: record.summary.observations }]),
        { kind: 'MENTOR_FEEDBACK', label: 'Mentor feedback', n: record.summary.mentorFeedback },
        { kind: 'REVIEW_NOTE', label: 'Review notes', n: record.summary.reviewNotes },
        { kind: 'COMPLAINT', label: 'Complaints', n: record.summary.complaints, note: record.summary.openComplaints ? `${record.summary.openComplaints} open` : undefined },
      ]
    : [];

  const items = (record?.items ?? []).filter(
    (i) => (filter === 'ALL' || i.kind === filter) && !(hideObservations && i.kind === 'OBSERVATION'),
  );

  // Nothing for the tutor themself, and nothing until we know who is asking (owner decision 2026-12-17).
  if (hidden || (!record && !error)) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tutor record</CardTitle>
        <p className="text-xs text-slate-500">Everything recorded about this tutor, newest first. Internal: the tutor does not see this.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        {record && (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
              <button
                type="button"
                onClick={() => setFilter('ALL')}
                aria-pressed={filter === 'ALL'}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${filter === 'ALL' ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-300 bg-white text-slate-700'}`}
              >
                Everything
              </button>
              {counts.map((c) => (
                <button
                  key={c.kind}
                  type="button"
                  onClick={() => setFilter(c.kind)}
                  aria-pressed={filter === c.kind}
                  className={`rounded-full border px-3 py-1 text-xs font-medium ${filter === c.kind ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-300 bg-white text-slate-700'}`}
                >
                  {c.label} ({c.n}){c.note ? `, ${c.note}` : ''}
                </button>
              ))}
            </div>

            {items.length === 0 ? (
              <p className="text-sm text-slate-500">Nothing recorded {filter === 'ALL' ? 'about this tutor yet' : 'of this kind yet'}.</p>
            ) : (
              <ol className="space-y-3">
                {items.map((item) => (
                  <li key={`${item.kind}-${item.id}`} className="rounded-lg border border-slate-200 p-3">
                    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className={`rounded-full border px-2 py-0.5 font-medium ${KIND_TONE[item.kind]}`}>{KIND_LABEL[item.kind]}</span>
                      <span>{fmt(item.at)}</span>
                      {item.by && <span>by {item.by}</span>}
                    </div>
                    <Body item={item} />
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
