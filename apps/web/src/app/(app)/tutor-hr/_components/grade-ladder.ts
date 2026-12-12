/**
 * Grades per subject for tutor candidates.
 *
 * School grades (KG, Grade 1 ... Grade 12) form a ladder: tapping a grade selects every grade from the first up to it,
 * so a tutor who teaches "up to Grade 7" is one tap. Tapping a selected grade removes it and every grade below it
 * (KG to 8, tap 2: Grade 3 to 8); tapping the highest selected grade removes just that one. A selection on the ladder is
 * always one unbroken run. Other levels (O Level, A Level, IB) are not a ladder and are switched one by one.
 */

export interface GradeRef {
  id: string;
  name: string;
  code?: string | null;
  sortOrder?: number | null;
}

export interface SubjectGrades {
  subjectId: string;
  gradeIds: string[];
}

const LADDER = /^(kg|lkg|ukg|kg\s*\d|nursery|pre[\s-]?k|pre[\s-]?school|kindergarten|(grade|class|year|std\.?|standard)\s*\d+)\b/i;

const order = (a: GradeRef, b: GradeRef) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name);

/** Splits the grade list into the school-grade ladder and other levels, each in display order. */
export function splitGrades(grades: readonly GradeRef[]): { ladder: GradeRef[]; other: GradeRef[] } {
  const sorted = [...grades].sort(order);
  const isLadder = (g: GradeRef) => LADDER.test(g.name.trim()) || /^(KG|LKG|UKG|GRADE_\d+)$/i.test(g.code ?? '');
  return { ladder: sorted.filter(isLadder), other: sorted.filter((g) => !isLadder(g)) };
}

/** Short label for a ladder button: "KG", "UKG", "7". */
export function shortGrade(g: GradeRef): string {
  const n = g.name.match(/\d+/);
  if (n && !/^kg/i.test(g.name)) return n[0];
  if (/kindergarten/i.test(g.name)) return 'KG';
  return g.name.length <= 5 ? g.name : g.name.slice(0, 4);
}

/**
 * The ladder grades selected after tapping `id`, as an unbroken run. `selected` may hold other levels too; only ladder
 * ids are returned.
 */
export function tapLadder(ladderIds: readonly string[], selected: readonly string[], id: string): string[] {
  const i = ladderIds.indexOf(id);
  if (i < 0) return ladderIds.filter((x) => selected.includes(x));
  const idx = ladderIds.map((x, n) => (selected.includes(x) ? n : -1)).filter((n) => n >= 0);
  const run = (lo: number, hi: number) => (hi < lo ? [] : ladderIds.slice(lo, hi + 1));
  if (!idx.length) return run(0, i);
  const lo = Math.min(...idx);
  const hi = Math.max(...idx);
  if (!selected.includes(id)) return i > hi ? run(lo, i) : i < lo ? run(i, hi) : run(lo, hi);
  if (lo === hi) return [];
  if (i === hi) return run(lo, hi - 1);
  return run(i + 1, hi);
}

/** Replaces the ladder part of a selection, keeping other levels. */
export function withLadder(ladderIds: readonly string[], selected: readonly string[], ladder: readonly string[]): string[] {
  return [...ladder, ...selected.filter((x) => !ladderIds.includes(x))];
}

/**
 * "Kindergarten to Grade 8, O Level". Runs are grades next to each other in sort order. With the full ladder given, a
 * selection of every ladder grade reads "All grades (KG to Grade 12)".
 */
export function describeGrades(selected: readonly GradeRef[], fullLadder?: readonly GradeRef[]): string {
  if (!selected.length) return '';
  const { ladder, other } = splitGrades(selected);
  const parts: string[] = [];
  const all = fullLadder && fullLadder.length > 1 && fullLadder.every((g) => ladder.some((s) => s.id === g.id));
  if (all) parts.push(`All grades (${fullLadder![0].name} to ${fullLadder![fullLadder!.length - 1].name})`);
  else {
    const pos = (g: GradeRef) => (fullLadder ? fullLadder.findIndex((x) => x.id === g.id) : g.sortOrder ?? 0);
    let start = 0;
    for (let i = 1; i <= ladder.length; i++) {
      if (i === ladder.length || pos(ladder[i]) !== pos(ladder[i - 1]) + 1) {
        parts.push(i - 1 === start ? ladder[start].name : `${ladder[start].name} to ${ladder[i - 1].name}`);
        start = i;
      }
    }
  }
  return [...parts, ...other.map((g) => g.name)].join(', ');
}

/**
 * The starting value for the picker: saved grades per subject when there are any, otherwise (candidates saved before
 * grades were per subject) every saved grade under every saved subject, which is what those records meant.
 */
export function initialSubjectGrades(lead: { subjects?: { subjectId: string }[]; grades?: { gradeId: string }[]; subjectGrades?: { subjectId: string; gradeId: string }[] }): SubjectGrades[] {
  const subjects = (lead.subjects ?? []).map((s) => s.subjectId);
  const pairs = lead.subjectGrades ?? [];
  if (!pairs.length) {
    const grades = (lead.grades ?? []).map((g) => g.gradeId);
    return subjects.map((subjectId) => ({ subjectId, gradeIds: [...grades] }));
  }
  const ids = [...new Set([...subjects, ...pairs.map((p) => p.subjectId)])];
  return ids.map((subjectId) => ({ subjectId, gradeIds: pairs.filter((p) => p.subjectId === subjectId).map((p) => p.gradeId) }));
}
