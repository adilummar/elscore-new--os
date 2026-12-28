'use client';

import * as React from 'react';

import { Button } from '@/components/ui/Button';
import { StarRating } from '@/components/ui/StarRating';
import { Modal } from '@/components/ui/Modal';

import { updateDemoReport } from '../actions';

type Field = { key: string; label: string; kind?: 'text' | 'long' | 'level' | 'rating' | 'number'; required?: boolean; from: 'fb' | 'rm' | 'ap'; source?: string };

/** What a completed demo's report holds, in the order the detail page shows it. */
const SECTIONS: { title: string; fields: Field[] }[] = [
  {
    title: 'Tutor feedback',
    fields: [
      { key: 'rating', label: 'Overall rating', kind: 'rating', required: true, from: 'fb' },
      { key: 'comments', label: 'Comments', kind: 'long', required: true, from: 'fb' },
      { key: 'strengths', label: 'Strengths', kind: 'long', from: 'fb' },
      { key: 'weaknesses', label: 'Weaknesses', kind: 'long', from: 'fb' },
      { key: 'tutorRecommendations', label: 'Tutor recommendations', kind: 'long', from: 'fb' },
    ],
  },
  {
    title: "About the tutor (internal, the tutor does not see it)",
    fields: [
      { key: 'tutorWentWell', label: 'What went well', kind: 'long', from: 'fb' },
      { key: 'tutorNeedsImprovement', label: 'What needs improvement', kind: 'long', from: 'fb' },
    ],
  },
  {
    title: 'Coordinator assessment',
    fields: [
      { key: 'academicAssessment', label: 'Academic assessment', kind: 'long', from: 'fb' },
      { key: 'engagementLevel', label: 'Engagement level', kind: 'level', from: 'fb' },
      { key: 'learningBehaviour', label: 'Learning behaviour', kind: 'long', from: 'fb' },
      { key: 'coordinatorRemarks', label: 'Coordinator remarks', kind: 'long', from: 'fb' },
    ],
  },
  {
    title: 'Parent feedback',
    fields: [
      { key: 'parentFeedback', label: 'Parent feedback', kind: 'long', from: 'fb' },
      { key: 'parentConcerns', label: 'Parent concerns', kind: 'long', from: 'fb' },
      { key: 'parentInterestLevel', label: 'Parent interest level', kind: 'level', from: 'fb' },
    ],
  },
  {
    title: 'Roadmap',
    fields: [
      { key: 'recommendationPlan', label: 'Recommended plan', kind: 'long', required: true, from: 'rm' },
      { key: 'recommendedClassCount', label: 'Number of classes', kind: 'number', from: 'rm' },
      { key: 'recommendedFrequency', label: 'How often', required: true, from: 'rm' },
      { key: 'preferredDurationMin', label: 'Class length (minutes)', kind: 'number', from: 'rm' },
      { key: 'preferredTiming', label: 'Preferred timing', required: true, from: 'rm' },
      { key: 'roadmapRemarks', label: 'Roadmap remarks', kind: 'long', from: 'rm', source: 'remarks' },
    ],
  },
  {
    title: 'Academic plan',
    fields: [
      { key: 'learningGoal', label: 'Learning goal', kind: 'long', required: true, from: 'ap' },
      { key: 'targetChapters', label: 'Target chapters', kind: 'long', required: true, from: 'ap' },
      { key: 'studyApproach', label: 'Study approach', kind: 'long', required: true, from: 'ap' },
      { key: 'milestones', label: 'Milestones', kind: 'long', from: 'ap' },
    ],
  },
];

const ALL_FIELDS = SECTIONS.flatMap((s) => s.fields);
const inputClass = 'w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500';

export function EditDemoReportModal({
  demoId,
  feedback,
  roadmap,
  academicPlan,
  onClose,
  onSuccess,
}: {
  demoId: string;
  feedback: Record<string, any> | null;
  roadmap: Record<string, any> | null;
  academicPlan: Record<string, any> | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const original = React.useMemo(() => {
    const sources = { fb: feedback ?? {}, rm: roadmap ?? {}, ap: academicPlan ?? {} };
    const values: Record<string, string> = {};
    for (const f of ALL_FIELDS) {
      const v = sources[f.from][f.source ?? f.key];
      values[f.key] = v === null || v === undefined ? '' : String(v);
    }
    return values;
  }, [feedback, roadmap, academicPlan]);

  const [values, setValues] = React.useState<Record<string, string>>(original);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const changes: Record<string, unknown> = {};
    for (const f of ALL_FIELDS) {
      const next = values[f.key].trim();
      if (next === original[f.key].trim()) continue;
      if (f.required && !next) return setError(`${f.label} cannot be empty.`);
      if ((f.kind === 'rating' || f.kind === 'number') && next !== '') {
        const n = Number(next);
        if (!Number.isInteger(n) || n < (f.kind === 'rating' ? 1 : 0) || (f.kind === 'rating' && n > 5)) {
          return setError(f.kind === 'rating' ? 'The rating must be a whole number from 1 to 5.' : `${f.label} must be a whole number.`);
        }
        changes[f.key] = n;
      } else {
        // An emptied optional field is cleared.
        changes[f.key] = next === '' ? null : next;
      }
    }
    if (Object.keys(changes).length === 0) return onClose();

    setBusy(true);
    const result = await updateDemoReport(demoId, changes);
    setBusy(false);
    if (!result.success) return setError(result.error);
    onSuccess();
  };

  return (
    <Modal isOpen onClose={onClose} size="2xl">
      <form onSubmit={submit} className="space-y-5 p-1" noValidate>
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Edit demo report</h2>
          <p className="mt-1 text-sm text-slate-500">
            Sales and the Demo team can correct the report until the student is handed over to Mentoring. Every change is recorded.
          </p>
        </div>

        <div className="max-h-[60vh] space-y-6 overflow-y-auto pr-1">
          {SECTIONS.map((section) => (
            <fieldset key={section.title} className="space-y-3">
              <legend className="text-sm font-semibold text-slate-800">{section.title}</legend>
              {section.fields.map((f) => {
                const id = `report-${f.key}`;
                const set = (v: string) => setValues((prev) => ({ ...prev, [f.key]: v }));
                return (
                  <div key={f.key}>
                    <label htmlFor={id} className="mb-1 block text-xs font-medium text-slate-700">
                      {f.label}
                      {f.required && <span className="text-red-600"> *</span>}
                    </label>
                    {f.kind === 'long' ? (
                      <textarea id={id} rows={2} className={inputClass} value={values[f.key]} onChange={(e) => set(e.target.value)} />
                    ) : f.kind === 'level' ? (
                      <select id={id} className={inputClass} value={values[f.key]} onChange={(e) => set(e.target.value)}>
                        <option value="">Not set</option>
                        <option value="HIGH">High</option>
                        <option value="MEDIUM">Medium</option>
                        <option value="LOW">Low</option>
                      </select>
                    ) : f.kind === 'rating' ? (
                      <StarRating id={id} label={f.label} value={Number(values[f.key]) || 0} onChange={(stars) => set(String(stars))} />
                    ) : (
                      <input
                        id={id}
                        className={inputClass}
                        inputMode={f.kind === 'number' ? 'numeric' : undefined}
                        value={values[f.key]}
                        onChange={(e) => set(e.target.value)}
                      />
                    )}
                  </div>
                );
              })}
            </fieldset>
          ))}
        </div>

        {error && (
          <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" isLoading={busy}>Save changes</Button>
        </div>
      </form>
    </Modal>
  );
}
