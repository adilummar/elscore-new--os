import type { PrismaTxClient } from '../prisma/prisma.service';

/** Tutors are paid in Indian rupees, whatever currency the parent pays in. */
export const TUTOR_PAY_CURRENCY = 'INR';

/** Why a class has no rate. Shown to HR with what to do about it. */
export type NoRateReason = 'NO_SLAB' | 'NO_GRADE' | 'GRADE_NOT_IN_SLAB' | 'RATE_NOT_INR';

export const NO_RATE_LABELS: Record<NoRateReason, string> = {
  NO_SLAB: 'The tutor has no pay slab for this month',
  NO_GRADE: "The student's grade is not set. Ask Sales to set it",
  GRADE_NOT_IN_SLAB: "The tutor's pay slab has no rate for this grade",
  RATE_NOT_INR: "The tutor's rate is not in INR. Give them a pay slab for this month",
};

export type TutorClassRate =
  | { found: true; hourlyRate: string; currency: string; gradeId: string | null; gradeName: string | null; slabId: string | null }
  | { found: false; reason: NoRateReason; gradeId: string | null; gradeName: string | null };

export interface ClassToPrice {
  tutorProfileId: string;
  /** The class date in the timetable, YYYY-MM-DD. Its month decides the slab. */
  classDate: string;
  /** When the class starts. Only the older tutor rate needs it. */
  startsAt: Date;
  gradeId: string | null;
}

/**
 * The hourly rate a tutor earns for one class: the slab they are on in the month of the class, at the student's grade.
 * A class before the tutor's first slab month uses the older tutor rate when there is one.
 * From the first slab month on, only the slab counts. No rate is ever guessed, and a rate in another currency is never read as INR.
 */
export async function resolveTutorClassRate(db: PrismaTxClient, c: ClassToPrice): Promise<TutorClassRate> {
  const month = new Date(`${c.classDate.slice(0, 7)}-01T00:00:00Z`);
  const [grade, assignments] = await Promise.all([
    c.gradeId ? db.grade.findUnique({ where: { id: c.gradeId } }) : null,
    db.tutorSlabAssignment.findMany({ where: { tutorProfileId: c.tutorProfileId, cancelledAt: null } }),
  ]);
  const known = { gradeId: grade?.id ?? null, gradeName: grade?.name ?? null };

  // to_month is the last month the slab applies to; empty means it still does.
  const current = assignments.find((a) => a.fromMonth <= month && (!a.toMonth || a.toMonth >= month));
  if (current) {
    if (!c.gradeId) return { found: false, reason: 'NO_GRADE', ...known };
    const [slab, rate] = await Promise.all([
      db.tutorSalarySlab.findUnique({ where: { id: current.slabId } }),
      db.tutorSalarySlabRate.findFirst({ where: { slabId: current.slabId, gradeId: c.gradeId } }),
    ]);
    if (!slab || !rate) return { found: false, reason: 'GRADE_NOT_IN_SLAB', ...known };
    if (slab.currency !== TUTOR_PAY_CURRENCY) return { found: false, reason: 'RATE_NOT_INR', ...known };
    return { found: true, hourlyRate: String(rate.rate), currency: slab.currency, ...known, slabId: slab.id };
  }

  const hadSlabBefore = assignments.some((a) => a.fromMonth <= month);
  if (!hadSlabBefore) {
    const rates = await db.tutorRate.findMany({ where: { tutorProfileId: c.tutorProfileId } });
    const old = rates
      .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())
      .find((r) => r.effectiveFrom <= c.startsAt && (!r.effectiveTo || r.effectiveTo > c.startsAt));
    if (old && old.currency !== TUTOR_PAY_CURRENCY) return { found: false, reason: 'RATE_NOT_INR', ...known };
    if (old) return { found: true, hourlyRate: String(old.hourlyRate), currency: old.currency, ...known, slabId: null };
  }
  return { found: false, reason: 'NO_SLAB', ...known };
}

/**
 * The grade a student has for a subject: the grade on the student, else the subject's grade in the approved timetable,
 * else the grade Sales recorded on the subject requirement.
 */
export async function studentGradeId(
  db: PrismaTxClient,
  s: { studentId: string; subjectId?: string | null; handoverId?: string | null },
): Promise<string | null> {
  const student = await db.student.findUnique({ where: { id: s.studentId } });
  if (student?.gradeId) return student.gradeId;
  if (!s.subjectId) return null;
  if (s.handoverId) {
    const field = await db.enrollmentHandoverField.findFirst({ where: { handoverId: s.handoverId, fieldKey: 'timetable.schedule' } });
    const subjects = (field?.value as { subjects?: Array<{ subjectId?: string; gradeId?: string }> } | null)?.subjects ?? [];
    const grade = subjects.find((x) => x.subjectId === s.subjectId)?.gradeId;
    if (grade) return grade;
  }
  const requirements = await db.requirement.findMany({ where: { studentId: s.studentId, subjectId: s.subjectId, removedAt: null } });
  const grades = new Set(requirements.map((r) => r.gradeId).filter(Boolean));
  return grades.size === 1 ? [...grades][0] : null; // two different grades: never guess
}

/** The rate columns of a class record, from a lookup. */
export function rateColumns(r: TutorClassRate) {
  return {
    appliedRate: r.found ? r.hourlyRate : null,
    currency: r.found ? r.currency : null,
    rateGrade: r.gradeName,
    rateGradeId: r.gradeId,
    rateSlabId: r.found ? r.slabId : null,
  };
}
