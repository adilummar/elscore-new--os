"use client";

import * as React from 'react';
import { getMentoringHandoverAction } from '../../actions';

interface MentorNote {
  field: string;
  label: string;
  value: string;
  updatedBy: string | null;
  updatedAt: string;
}

interface StudentNotes {
  studentId: string;
  studentName: string;
  studentBusinessId: string;
  handover: { mentorNotes?: MentorNote[] } | null;
}

function when(value: string) {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** What the Mentor learned from the parents after enrolment, for Sales to read. Hidden until the Mentor has entered something. */
export function MentorNotes({ leadId }: { leadId: string }) {
  const [rows, setRows] = React.useState<StudentNotes[]>([]);

  React.useEffect(() => {
    let live = true;
    getMentoringHandoverAction(leadId)
      .then((res) => { if (live) setRows(Array.isArray(res) ? res : (res?.data ?? [])); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [leadId]);

  const withNotes = rows.filter((r) => (r.handover?.mentorNotes?.length ?? 0) > 0);
  if (withNotes.length === 0) return null;

  return (
    <section aria-label="From the Mentor" className="mb-6 rounded-lg border border-gray-200 bg-white p-4">
      <h3 className="text-sm font-semibold text-gray-900">From the Mentor</h3>
      <p className="mt-0.5 text-xs text-gray-500">Collected from the parents after enrolment.</p>
      {withNotes.map((row) => (
        <div key={row.studentId} className="mt-3">
          {withNotes.length > 1 && (
            <p className="text-sm font-medium text-gray-800">
              {row.studentName} <span className="text-gray-500">({row.studentBusinessId})</span>
            </p>
          )}
          <dl className="mt-1 space-y-3">
            {row.handover!.mentorNotes!.map((note) => (
              <div key={note.field}>
                <dt className="text-xs font-medium text-gray-500">{note.label}</dt>
                <dd className="mt-0.5 whitespace-pre-line text-sm text-gray-900">{note.value}</dd>
                <dd className="mt-0.5 text-xs text-gray-400">{[note.updatedBy, when(note.updatedAt)].filter(Boolean).join(' · ')}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </section>
  );
}
