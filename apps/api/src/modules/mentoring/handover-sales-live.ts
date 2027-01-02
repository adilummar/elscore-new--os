import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';

import { learningProfileFromNotes } from './sales-student-notes';

/**
 * Sales information the handover snapshot can miss.
 *
 * Sales records a student's grade and curriculum on each subject requirement (not on the student), and the class language on the
 * student when a demo is booked. Handovers taken before this module existed stored none of the three, so the Mentor saw them as
 * "Sales did not enter this information" even though Sales had. The student learning profile is the same: Sales writes it as named
 * parts of the student's notes. These values are filled in from the live Sales records when the stored snapshot has no value for them. A value the snapshot already holds is never replaced, and nothing is written.
 */
export const LIVE_SALES_FIELDS = [
  'student.grade', 'student.curriculum', 'academic.preferredLanguage', 'parentExpectations', 'studentEngagement', 'student.learningConcerns',
] as const;

/** Sales has a place for these, so an empty one is "not entered by Sales", not "not asked". */
const ASKED_BY_SALES: readonly string[] = ['academic.preferredLanguage', 'parentExpectations', 'studentEngagement', 'student.learningConcerns'];

export interface LiveSalesSource {
  gradeName?: string | null;
  curriculumName?: string | null;
  /** Free-text class typed by Sales on the student, used for the grade when nothing else is set. */
  currentGrade?: string | null;
  teachingLanguage?: string | null;
  /** The student's notes as Sales saved them, with their named parts. */
  notes?: string | null;
  requirements?: Array<{ gradeName?: string | null; curriculumName?: string | null }>;
}

type Entry = { field: string; source?: string; value: unknown };
type Missing = { field: string; reason?: string };

const clean = (v: string | null | undefined): string | null => {
  const t = typeof v === 'string' ? v.trim() : '';
  return t ? t : null;
};

/** Each distinct value once, in the order Sales entered them. */
const distinct = (values: Array<string | null | undefined>): string | null => {
  const out: string[] = [];
  for (const v of values) {
    const t = clean(v);
    if (t && !out.includes(t)) out.push(t);
  }
  return out.length ? out.join(', ') : null;
};

/** The Sales value for each live field, or null when Sales has none. */
export function liveSalesValues(src: LiveSalesSource): Record<(typeof LIVE_SALES_FIELDS)[number], string | null> {
  const reqs = src.requirements ?? [];
  return {
    'student.grade': clean(src.gradeName) ?? distinct(reqs.map((r) => r.gradeName)) ?? clean(src.currentGrade),
    'student.curriculum': clean(src.curriculumName) ?? distinct(reqs.map((r) => r.curriculumName)),
    'academic.preferredLanguage': clean(src.teachingLanguage),
    ...learningProfileFromNotes(src.notes),
  };
}

const hasValue = (v: unknown) => (typeof v === 'string' ? v.trim().length > 0 : v !== null && v !== undefined);

/**
 * Adds a live Sales value for each field the stored snapshot has no value for, and takes that field off the missing list.
 * A field Sales still has not filled stays missing, now as "not provided" (Sales asks for it) instead of "not collected in Sales".
 */
export function withLiveSalesFields<T extends Entry, M extends Missing>(transferred: T[], missing: M[], src: LiveSalesSource | null): { transferred: Entry[]; missing: Missing[] } {
  if (!src) return { transferred, missing };
  const live = liveSalesValues(src);
  let outT: Entry[] = [...transferred];
  let outM: Missing[] = [...missing];
  for (const field of LIVE_SALES_FIELDS) {
    const stored = outT.find((e) => e && e.field === field);
    if (stored && hasValue(stored.value)) continue;
    const value = live[field];
    if (value) {
      if (stored) outT[outT.indexOf(stored)] = { ...stored, value };
      else outT.push({ field, source: 'STUDENT', value });
      outM = outM.filter((m) => m.field !== field);
    } else if (ASKED_BY_SALES.includes(field)) {
      outM = outM.map((m) => (m.field === field && m.reason === 'NOT_COLLECTED_IN_SALES' ? { ...m, reason: 'NOT_PROVIDED' } : m));
    }
  }
  // Preferred Teaching Language is the same value as Preferred Language (see handover-legacy.ts).
  const language = outT.find((e) => e && e.field === 'academic.preferredLanguage' && hasValue(e.value));
  if (language) {
    outT = [...outT.filter((e) => e.field !== 'tutor.preferredLanguage'), { ...language, field: 'tutor.preferredLanguage' }];
    outM = outM.filter((m) => m.field !== 'tutor.preferredLanguage');
  }
  return { transferred: outT, missing: outM };
}

type Db = PrismaTxClient | PrismaService;

/** Reads the live Sales values for a student; null when the student cannot be found. */
export async function loadLiveSalesSource(db: Db, studentId: string | null | undefined): Promise<LiveSalesSource | null> {
  if (!studentId) return null;
  const [student, requirements] = await Promise.all([
    db.student.findUnique({
      where: { id: studentId },
      select: { currentGrade: true, teachingLanguage: true, notes: true, grade: { select: { name: true } }, curriculum: { select: { name: true } } },
    }),
    db.requirement.findMany({
      where: { studentId },
      orderBy: { createdAt: 'asc' },
      select: { grade: { select: { name: true } }, curriculum: { select: { name: true } } },
    }),
  ]);
  if (!student) return null;
  return {
    gradeName: student.grade?.name ?? null,
    curriculumName: student.curriculum?.name ?? null,
    currentGrade: student.currentGrade ?? null,
    teachingLanguage: student.teachingLanguage ?? null,
    notes: student.notes ?? null,
    requirements: (requirements ?? []).map((r) => ({ gradeName: r.grade?.name ?? null, curriculumName: r.curriculum?.name ?? null })),
  };
}

/** The handover's Sales fields as stored, with the live Sales values filled in where the snapshot has none. */
export async function salesFieldsOf(db: Db, handoverId: string): Promise<{ transferred: Entry[]; missing: Missing[] }> {
  const handover = await db.enrollmentHandover.findUnique({ where: { id: handoverId }, select: { studentId: true, transferredFields: true, missingFields: true } });
  const transferred = Array.isArray(handover?.transferredFields) ? (handover.transferredFields as unknown as Entry[]) : [];
  const missing = Array.isArray(handover?.missingFields) ? (handover.missingFields as unknown as Missing[]) : [];
  return withLiveSalesFields(transferred, missing, await loadLiveSalesSource(db, handover?.studentId));
}
