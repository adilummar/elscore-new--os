import { FakeDb } from '../../modules/mentoring/testing/mentoring-fake-db';

import { rateColumns, resolveTutorClassRate, studentGradeId } from './tutor-class-rate';

const month = (m: string) => new Date(`${m}-01T00:00:00Z`);

function world() {
  const db = new FakeDb();
  db.seed('grade', { id: 'g8', code: 'GRADE_8', name: 'Grade 8' });
  db.seed('grade', { id: 'g9', code: 'GRADE_9', name: 'Grade 9' });
  db.seed('grade', { id: 'ol', code: 'O_LEVEL', name: 'O Level' });
  for (const [id, currency, g8, g9] of [['A', 'INR', '130.00', '140.50'], ['B', 'INR', '60.00', '70.00']] as const) {
    db.seed('tutorSalarySlab', { id, name: id, currency });
    db.seed('tutorSalarySlabRate', { slabId: id, gradeId: 'g8', rate: g8 });
    db.seed('tutorSalarySlabRate', { slabId: id, gradeId: 'g9', rate: g9 });
  }
  const assign = (slabId: string, from: string, to: string | null = null, cancelledAt: Date | null = null) =>
    db.seed('tutorSlabAssignment', { tutorProfileId: 't1', slabId, fromMonth: month(from), toMonth: to ? month(to) : null, cancelledAt });
  const rate = (classDate: string, gradeId: string | null = 'g8') =>
    resolveTutorClassRate(db as never, { tutorProfileId: 't1', classDate, startsAt: new Date(`${classDate}T10:00:00Z`), gradeId });
  return { db, assign, rate };
}

describe('resolveTutorClassRate', () => {
  it("uses the slab rate for the student's grade, in the slab's currency", async () => {
    const w = world();
    w.assign('A', '2026-12');
    expect(await w.rate('2026-12-10', 'g8')).toEqual({ found: true, hourlyRate: '130.00', currency: 'INR', gradeId: 'g8', gradeName: 'Grade 8', slabId: 'A' });
    expect(await w.rate('2026-12-10', 'g9')).toMatchObject({ hourlyRate: '140.50' });
  });

  it('switches slab exactly at the month boundary', async () => {
    const w = world();
    w.assign('A', '2026-11', '2026-12');
    w.assign('B', '2027-01');
    expect(await w.rate('2026-12-31')).toMatchObject({ slabId: 'A' });
    expect(await w.rate('2027-01-01')).toMatchObject({ slabId: 'B', currency: 'INR' });
  });

  it('ignores a cancelled change', async () => {
    const w = world();
    w.assign('A', '2026-11');
    w.assign('B', '2026-12', null, new Date());
    expect(await w.rate('2026-12-10')).toMatchObject({ slabId: 'A' });
  });

  it('gives a reason, never a guess, when the grade is missing or has no slab rate', async () => {
    const w = world();
    w.assign('A', '2026-12');
    w.db.seed('tutorRate', { tutorProfileId: 't1', hourlyRate: '50.00', currency: 'INR', effectiveFrom: month('2026-01'), effectiveTo: null });
    expect(await w.rate('2026-12-10', null)).toMatchObject({ found: false, reason: 'NO_GRADE' });
    expect(await w.rate('2026-12-10', 'ol')).toEqual({ found: false, reason: 'GRADE_NOT_IN_SLAB', gradeId: 'ol', gradeName: 'O Level' });
  });

  it('uses the older tutor rate only before the first slab month', async () => {
    const w = world();
    expect(await w.rate('2026-11-10')).toMatchObject({ found: false, reason: 'NO_SLAB' });
    w.db.seed('tutorRate', { tutorProfileId: 't1', hourlyRate: '50.00', currency: 'INR', effectiveFrom: month('2026-01'), effectiveTo: null });
    w.assign('A', '2026-12');
    expect(await w.rate('2026-11-30')).toMatchObject({ found: true, hourlyRate: '50.00', currency: 'INR', slabId: null });
    expect(await w.rate('2026-12-01')).toMatchObject({ slabId: 'A' });
  });

  it('never pays from a rate that is not in INR', async () => {
    const w = world();
    w.db.seed('tutorRate', { tutorProfileId: 't1', hourlyRate: '100.00', currency: 'AED', effectiveFrom: month('2026-01'), effectiveTo: null });
    expect(await w.rate('2026-11-30')).toMatchObject({ found: false, reason: 'RATE_NOT_INR' });
    w.db.rows('tutorSalarySlab').find((s) => s.id === 'B')!.currency = 'AED';
    w.assign('B', '2026-12');
    expect(await w.rate('2026-12-10')).toMatchObject({ found: false, reason: 'RATE_NOT_INR' });
  });

  it('saves nothing but the grade when no rate was found', () => {
    expect(rateColumns({ found: false, reason: 'GRADE_NOT_IN_SLAB', gradeId: 'ol', gradeName: 'O Level' })).toEqual({ appliedRate: null, currency: null, rateGrade: 'O Level', rateGradeId: 'ol', rateSlabId: null });
  });
});

describe('studentGradeId', () => {
  it('reads the student, then the timetable, then the Sales requirement', async () => {
    const { db } = world();
    const student = db.seed('student', { id: 's1', gradeId: null });
    const ask = () => studentGradeId(db as never, { studentId: 's1', subjectId: 'en', handoverId: 'h1' });
    expect(await ask()).toBeNull();
    db.seed('requirement', { studentId: 's1', subjectId: 'en', gradeId: 'g9', removedAt: null });
    expect(await ask()).toBe('g9');
    db.seed('enrollmentHandoverField', { handoverId: 'h1', fieldKey: 'timetable.schedule', value: { subjects: [{ subjectId: 'ma', gradeId: 'ol' }, { subjectId: 'en', gradeId: 'g8' }] } });
    expect(await ask()).toBe('g8');
    student.gradeId = 'ol';
    expect(await ask()).toBe('ol');
  });

  it('does not choose between two different grades on the requirements', async () => {
    const { db } = world();
    db.seed('student', { id: 's1', gradeId: null });
    for (const gradeId of ['g8', 'g9']) db.seed('requirement', { studentId: 's1', subjectId: 'en', gradeId, removedAt: null });
    expect(await studentGradeId(db as never, { studentId: 's1', subjectId: 'en' })).toBeNull();
  });
});
