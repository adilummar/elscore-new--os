import { HANDOVER_FIELDS, isMeaningfulValue } from './mentoring-handover-fields';

/**
 * Previous marks and upcoming examinations are one row for each subject the student takes, and both are compulsory: the information is
 * collected only when every current subject has a complete row.
 */
export const SUBJECT_ROW_FIELDS: readonly string[] = ['academic.previousPerformance', 'examination.upcoming'];

const same = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** The current subjects without a complete row in this list. */
export function subjectsWithoutRow(fieldKey: string, value: unknown, subjects: readonly string[]): string[] {
  const required = (HANDOVER_FIELDS[fieldKey]?.columns ?? []).filter((c) => c.required);
  const done = new Set(
    (Array.isArray(value) ? value : [])
      .filter((row): row is Record<string, unknown> => !!row && typeof row === 'object' && required.every((c) => isMeaningfulValue((row as Record<string, unknown>)[c.key])))
      .map((row) => same(String(row.subject))),
  );
  return subjects.filter((s, i) => s.trim() && !done.has(same(s)) && subjects.findIndex((x) => same(x) === same(s)) === i);
}

/** True when the field has what it needs: a complete row for each subject, or any real value for every other field. */
export function isFieldCollected(fieldKey: string, value: unknown, subjects: readonly string[]): boolean {
  return isMeaningfulValue(value) && (!SUBJECT_ROW_FIELDS.includes(fieldKey) || subjectsWithoutRow(fieldKey, value, subjects).length === 0);
}
