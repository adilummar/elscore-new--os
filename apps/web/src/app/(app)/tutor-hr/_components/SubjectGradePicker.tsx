"use client";

import * as React from 'react';
import { X } from 'lucide-react';
import { GradeRef, SubjectGrades, describeGrades, shortGrade, splitGrades, tapLadder, withLadder } from './grade-ladder';

interface Props {
  subjects: { id: string; name: string }[];
  grades: GradeRef[];
  value: SubjectGrades[];
  onChange: (next: SubjectGrades[]) => void;
}

/**
 * Subjects, then the grades for each subject. Tap a grade to select every grade up to it; tap a selected grade to
 * remove it and the grades below it; tap the highest to remove just that one. Only school grades (KG to Grade 12) are
 * offered; other levels from the grade list (O Level, A Level, IB) are not.
 */
export function SubjectGradePicker({ subjects, grades, value, onChange }: Props) {
  const { ladder, other } = React.useMemo(() => splitGrades(grades), [grades]);
  const ladderIds = React.useMemo(() => ladder.map((g) => g.id), [ladder]);
  const byId = React.useMemo(() => new Map(grades.map((g) => [g.id, g])), [grades]);
  const nameOf = (id: string) => subjects.find((s) => s.id === id)?.name ?? 'Subject';

  // Every change builds on the latest value, so quick taps never overwrite each other.
  const latest = React.useRef(value);
  latest.current = value;
  const change = (next: SubjectGrades[]) => {
    latest.current = next;
    onChange(next);
  };
  const setGrades = (subjectId: string, gradeIds: string[]) =>
    change(latest.current.map((s) => (s.subjectId === subjectId ? { ...s, gradeIds } : s)));
  const gradesOf = (subjectId: string) => latest.current.find((s) => s.subjectId === subjectId)?.gradeIds ?? [];

  const toggleSubject = (id: string) =>
    change(latest.current.some((s) => s.subjectId === id) ? latest.current.filter((s) => s.subjectId !== id) : [...latest.current, { subjectId: id, gradeIds: [] }]);

  return (
    <fieldset className="space-y-3">
      <legend className="mb-1.5 text-sm font-medium text-slate-700">Subjects and grades</legend>
      {subjects.length === 0 ? (
        <p className="text-xs text-slate-500">No subjects available.</p>
      ) : (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Subjects">
          {subjects.map((s) => {
            const on = value.some((v) => v.subjectId === s.id);
            return (
              <button
                type="button"
                key={s.id}
                aria-pressed={on}
                onClick={() => toggleSubject(s.id)}
                className={`h-8 rounded-full border px-3 text-xs font-medium transition-colors ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}
              >
                {s.name}
              </button>
            );
          })}
        </div>
      )}

      {value.length > 0 && (
        <p className="text-xs text-slate-500">
          For each subject, tap the highest grade taught: every grade up to it is selected. Tap a selected grade to remove it and the grades below it. Tap the highest one to remove just that grade.
        </p>
      )}

      <ul role="list" className="space-y-2">
        {value.map(({ subjectId, gradeIds }) => {
          const summary = describeGrades(gradeIds.map((id) => byId.get(id)).filter((g): g is GradeRef => !!g), ladder);
          const allOn = ladderIds.length > 0 && ladderIds.every((id) => gradeIds.includes(id));
          const subject = nameOf(subjectId);
          return (
            <li key={subjectId} className="rounded-lg border border-slate-200 bg-white p-3" data-subject={subjectId}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{subject}</p>
                  <p className={`text-xs ${summary ? 'text-slate-600' : 'text-amber-700'}`}>{summary || 'No grades picked yet'}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    aria-pressed={allOn}
                    onClick={() => setGrades(subjectId, withLadder(ladderIds, gradesOf(subjectId), allOn ? [] : ladderIds))}
                    className={`rounded-md border px-2 py-1 text-xs font-medium ${allOn ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}
                  >
                    All grades
                  </button>
                  {gradeIds.length > 0 && (
                    <button type="button" onClick={() => setGrades(subjectId, [])} className="rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100">
                      Clear
                    </button>
                  )}
                  {value.length > 1 && gradeIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => change(latest.current.map((s) => ({ ...s, gradeIds: [...gradesOf(subjectId)] })))}
                      className="rounded-md px-2 py-1 text-xs text-brand-700 hover:bg-brand-50"
                    >
                      Use for all subjects
                    </button>
                  )}
                  <button type="button" aria-label={`Remove ${subject}`} onClick={() => toggleSubject(subjectId)} className="rounded-md p-1 text-slate-500 hover:bg-slate-100">
                    <X aria-hidden className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {ladder.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label={`${subject} grades`}>
                  {ladder.map((g) => {
                    const on = gradeIds.includes(g.id);
                    return (
                      <button
                        type="button"
                        key={g.id}
                        aria-pressed={on}
                        aria-label={`${subject}: ${g.name}`}
                        title={g.name}
                        onClick={() => setGrades(subjectId, withLadder(ladderIds, gradesOf(subjectId), tapLadder(ladderIds, gradesOf(subjectId), g.id)))}
                        className={`h-9 min-w-[2.5rem] rounded-md border px-2 text-xs font-medium tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${on ? 'border-brand-600 bg-brand-600 text-white hover:bg-brand-700' : 'border-slate-200 bg-white text-slate-600 hover:border-brand-300 hover:bg-brand-50'}`}
                      >
                        {shortGrade(g)}
                      </button>
                    );
                  })}
                </div>
              )}

              {(() => {
                // Only KG to Grade 12 are offered. Levels saved before (O Level, A Level, IB) are kept and can be removed.
                const earlier = other.filter((g) => gradeIds.includes(g.id));
                if (!earlier.length) return null;
                return (
                  <div className="mt-2 flex flex-wrap items-center gap-1 text-xs text-slate-500">
                    <span className="mr-1">Saved earlier:</span>
                    {earlier.map((g) => (
                      <span key={g.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-0.5 pl-2 pr-1 text-slate-700">
                        {g.name}
                        <button type="button" aria-label={`Remove ${g.name} from ${subject}`} className="rounded-full p-0.5 hover:bg-slate-200" onClick={() => setGrades(subjectId, gradesOf(subjectId).filter((x) => x !== g.id))}>
                          <X aria-hidden className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                );
              })()}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
