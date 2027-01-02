"use client";

import * as React from 'react';
import { Button } from '@/components/ui/Button';
import { agreedLabel } from '@/lib/agreed-hours';
import { buildInventory } from '../../handover-inventory';
import { addSubjectToList, mentoringApi } from '../../mentoring-client';
import { FieldCard, salesSuggestions, subjectEntry } from './InformationWorkspace';
import { StudentMeetLink } from './StudentMeetLink';
import { SubjectsPanel } from './SubjectsPanel';
import { tutorToolsFor } from './tutor-tools';

/**
 * The subjects of an Active student: each with its tutor and schedule, and a way to add another one. A subject whose classes have
 * started can get another tutor or other times from tomorrow; a new subject gets its own days, times and tutor, and its classes begin tomorrow or on the date chosen.
 */
export function ActiveSubjects({ activationId, onChanged }: { activationId: string; onChanged: () => void }) {
  const [ws, setWs] = React.useState<any>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const base = `/mentoring/students/${activationId}`;
  const load = React.useCallback(async () => {
    try {
      setWs(await mentoringApi(`/mentoring/students/${activationId}`));
      setError(null);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The subjects could not be loaded.');
    }
  }, [activationId]);
  React.useEffect(() => { void load(); }, [load]);
  const changed = async () => { await load(); onChanged(); };

  if (!ws) return error ? <p role="alert" className="text-sm text-red-700">{error}</p> : <p className="text-sm text-slate-600" aria-live="polite">Loading the subjects</p>;
  return (
    <div className="space-y-3">
      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{notice}</p>}
      <ActiveSubjectsView ws={ws} base={base} load={changed} setNotice={setNotice} />
    </div>
  );
}

export function ActiveSubjectsView({ ws, base, load, setNotice }: { ws: any; base: string; load: () => Promise<void>; setNotice: (text: string) => void }) {
  const viewer = ws.viewer ?? {};
  const canManage = Boolean(viewer.canManageSubjects);
  const held = ws.activation?.status === 'STUDENT_PAUSED' || ws.activation?.status === 'STUDENT_STOPPED';
  const rows = buildInventory(ws.handover).sections.flatMap((s) => s.rows);
  const schedule = rows.find((r) => r.fieldKey === 'timetable.schedule');
  const gradeRow = rows.find((r) => r.fieldKey === 'student.grade');
  const studentGrade = gradeRow && gradeRow.collection !== 'PENDING' && typeof gradeRow.rawValue === 'string' ? gradeRow.rawValue : null;
  const suggestions = React.useMemo(() => salesSuggestions(ws.handover), [ws.handover]);
  const tools = tutorToolsFor(base, ws, load, setNotice);
  const saver = React.useRef<(() => Promise<boolean>) | null>(null);
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const register = React.useCallback((_key: string, next: (() => Promise<boolean>) | null) => { saver.current = next; }, []);
  const markDirty = React.useCallback((_key: string, next: boolean) => setDirty(next), []);
  React.useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4" data-testid="active-subjects">
      <SubjectsPanel
        lines={subjectEntry(ws.handover)}
        assignments={tools.assignments}
        schedule={schedule?.rawValue}
        options={schedule?.editor?.schedule?.subjects ?? []}
        canAdd={canManage}
        active
        readOnlyNote={held ? 'Restart the student to add or change subjects.' : undefined}
        canApproveOverCapacity={Boolean(viewer.can?.authorizeException)}
        tutorTools={tools}
        onAdd={canManage ? async (subjectId, hours, overCapacityReason) => {
          const r = (await mentoringApi(`${base}/subjects`, 'POST', { subjectId, ...hours, ...(overCapacityReason ? { overCapacityReason } : {}) })) as { subjectName?: string };
          setNotice(`${r.subjectName ?? 'The subject'} added, ${agreedLabel(hours.monthlyHours, hours.hoursPeriod)}. Now set its days and time.`);
          await load();
        } : undefined}
        onRemove={canManage ? async (subjectId, reason) => {
          const r = (await mentoringApi(`${base}/subjects/${subjectId}/remove`, 'POST', { reason })) as { subjectName?: string };
          setNotice(`${r.subjectName || 'The subject'} removed. Its history is kept.`);
          await load();
        } : undefined}
      />
      {schedule && (
        <div className="mt-4" data-subsection="C. Preferred timetable">
          <ul role="list" className="grid gap-2">
            <FieldCard row={schedule} canEdit={canManage} onRefresh={load} onDirtyChange={markDirty} onRegister={register} studentGrade={studentGrade} onPrimaryPhone={() => undefined} primaryPhone="" suggestions={suggestions} tutorTools={tools}
              onSave={async (fieldKey, value, basedOn) => {
                await mentoringApi(`${base}/handover/fields/${fieldKey}`, 'PUT', { value, basedOn: basedOn ?? null });
                setNotice('Schedule saved. Choose a tutor for any subject that does not have one.');
                await load();
              }}
              onCreateSubject={async (name) => { await addSubjectToList(name); setNotice(`${name.trim()} added to the subject list.`); }} />
          </ul>
          {canManage && dirty && (
            <div className="mt-3 flex flex-wrap items-center justify-end gap-3">
              <p className="text-sm text-amber-800">The schedule has unsaved changes.</p>
              <Button type="button" className="min-h-11" isLoading={saving} onClick={async () => { setSaving(true); try { await saver.current?.(); } finally { setSaving(false); } }}>Save schedule</Button>
            </div>
          )}
        </div>
      )}
      <StudentMeetLink tools={tools} />
    </div>
  );
}
