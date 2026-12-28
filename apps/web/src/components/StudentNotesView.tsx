import * as React from 'react';
import { STUDENT_NOTE_SECTIONS, parseStudentNotes } from '@/lib/student-notes';

/** The filled-in parts of the notes, each with its name. */
function notePartsOf(notes?: string | null) {
  const parsed = parseStudentNotes(notes);
  return [
    { label: 'General Notes', value: parsed.notes },
    ...STUDENT_NOTE_SECTIONS.map((s) => ({ label: s.label, value: parsed[s.key] })),
  ].filter((i) => i.value);
}

/** The notes inside a card that already has a heading: each part under its own small name, never the stored "--- Title ---" lines. */
export function StudentNoteParts({ notes }: { notes: string }) {
  const items = notePartsOf(notes);
  if (items.length === 1 && items[0].label === 'General Notes') return <p className="whitespace-pre-line break-words text-sm text-slate-900 [overflow-wrap:anywhere]">{items[0].value}</p>;
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2" data-testid="student-note-parts">
      {items.map((i) => (
        <div key={i.label} className="min-w-0 border-l-2 border-slate-300 pl-3">
          <dt className="text-xs font-medium text-slate-600">{i.label}</dt>
          <dd className="mt-0.5 whitespace-pre-line break-words text-sm leading-relaxed text-slate-900 [overflow-wrap:anywhere]">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function StudentNotesView({ notes, emptyText = 'No notes recorded.' }: { notes?: string | null; emptyText?: string }) {
  const items = notePartsOf(notes);

  if (items.length === 0) return <p className="text-sm text-slate-500 italic">{emptyText}</p>;

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {items.map((i) => (
        <div key={i.label} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{i.label}</p>
          <p className="mt-1 text-sm text-slate-900 whitespace-pre-wrap">{i.value}</p>
        </div>
      ))}
    </div>
  );
}
