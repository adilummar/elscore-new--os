import { EditorRow, EditorValue } from './handover-editing';
import { EditableFieldMeta, isMeaningfulValue } from './handover-presentation';

/** Previous marks and upcoming examinations: one fixed row for each subject the student takes, all of them compulsory. The API repeats the rule. */
export const SUBJECT_ROW_FIELDS: ReadonlySet<string> = new Set(['academic.previousPerformance', 'examination.upcoming']);

const same = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The saved rows, arranged under the current subjects: every subject has at least one row, in the order of the student's subject list.
 * A saved row for a subject no longer on the list keeps its place at the end, and an empty one is dropped.
 */
export function withSubjectRows(value: EditorValue, subjects: readonly string[]): EditorValue {
  if (!Array.isArray(value)) return value;
  const rows = value as EditorRow[];
  const names = subjects.filter((s, i) => s.trim() && subjects.findIndex((x) => same(x) === same(s)) === i);
  const columns = rows.length > 0 ? Object.keys(rows[0]) : ['subject'];
  const blank = (subject: string): EditorRow => ({ ...Object.fromEntries(columns.map((c) => [c, ''])), subject });
  const listed = names.flatMap((subject) => {
    const mine = rows.filter((r) => same(r.subject ?? '') === same(subject)).map((r) => ({ ...r, subject }));
    return mine.length > 0 ? mine : [blank(subject)];
  });
  const others = rows.filter((r) => !names.some((n) => same(n) === same(r.subject ?? '')) && Object.entries(r).some(([k, v]) => k !== 'subject' && v.trim()));
  return [...listed, ...others];
}

/** Only an extra row can be removed: a second one for the same subject, or one for a subject the student no longer takes. */
export function isExtraRow(rows: readonly EditorRow[], index: number, subjects: readonly string[]): boolean {
  const name = same(rows[index].subject ?? '');
  return !subjects.some((s) => same(s) === name) || rows.findIndex((r) => same(r.subject ?? '') === name) !== index;
}

/** True while a current subject has no complete row in this list. */
export function isMissingSubjects(meta: EditableFieldMeta, value: unknown, subjects: readonly string[]): boolean {
  if (!SUBJECT_ROW_FIELDS.has(meta.key)) return false;
  const required = (meta.columns ?? []).filter((c) => c.required);
  const rows = (Array.isArray(value) ? value : []).filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && required.every((c) => isMeaningfulValue((r as Record<string, unknown>)[c.key])));
  return subjects.some((s) => s.trim() && !rows.some((r) => same(String(r.subject)) === same(s)));
}
