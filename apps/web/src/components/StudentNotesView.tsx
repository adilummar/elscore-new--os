import * as React from 'react';
import { STUDENT_NOTE_SECTIONS, parseStudentNotes } from '@/lib/student-notes';

export function StudentNotesView({ notes, emptyText = 'No notes recorded.' }: { notes?: string | null; emptyText?: string }) {
  const parsed = parseStudentNotes(notes);
  const items = [
    { label: 'General Notes', value: parsed.notes },
    ...STUDENT_NOTE_SECTIONS.map((s) => ({ label: s.label, value: parsed[s.key] })),
  ].filter((i) => i.value);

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
