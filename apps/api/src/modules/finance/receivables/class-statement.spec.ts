import { ClassStatement, StatementClass, heldTime, lengthText, sortClasses, subjectTotals } from './class-statement';
import { renderClassStatementPdf } from './class-statement-pdf.util';
import { ClassStatementService } from './class-statement.service';

const slot = { date: '2026-12-01', startMinute: 600, endMinute: 660, actualStartMinute: null, actualEndMinute: null, mentorActualStartMinute: null, mentorActualEndMinute: null };
const cls = (over: Partial<StatementClass> = {}): StatementClass => ({ date: '2026-12-01', startMinute: 600, endMinute: 660, subject: 'Maths', tutor: 'Meera Nair', minutes: 60, ...over });

describe('class statement rules', () => {
  it('shows the time the class really took place: the Mentor first, then the tutor, then the schedule', () => {
    expect(heldTime(slot)).toEqual({ startMinute: 600, endMinute: 660 });
    expect(heldTime({ ...slot, actualStartMinute: 610, actualEndMinute: 670 })).toEqual({ startMinute: 610, endMinute: 670 });
    expect(heldTime({ ...slot, actualStartMinute: 610, actualEndMinute: 670, mentorActualStartMinute: 615, mentorActualEndMinute: 675 })).toEqual({ startMinute: 615, endMinute: 675 });
  });

  it('writes lengths plainly, sorts by day and time, and adds up each subject', () => {
    expect([45, 60, 90, 0].map(lengthText)).toEqual(['45 min', '1 h', '1 h 30 min', '0 min']);
    const list = [cls({ date: '2026-12-02' }), cls({ startMinute: 900, subject: 'Physics', minutes: 90 }), cls()];
    expect(sortClasses(list).map((c) => [c.date, c.startMinute])).toEqual([['2026-12-01', 600], ['2026-12-01', 900], ['2026-12-02', 600]]);
    expect(subjectTotals(list)).toEqual([{ subject: 'Maths', classes: 2, minutes: 120 }, { subject: 'Physics', classes: 1, minutes: 90 }]);
  });
});

describe('class statement PDF', () => {
  const statement = (n: number): ClassStatement => ({
    student: { name: 'Sara Ali', businessId: 'STU-1', grade: 'Grade 5' }, parentName: 'Omar Ali', from: '2026-12-01', to: '2026-12-31',
    classes: Array.from({ length: n }, () => cls()), totalMinutes: n * 60, subjects: subjectTotals(Array.from({ length: n }, () => cls())),
  });
  const pages = (b: Buffer) => (b.toString('latin1').match(/\/Type \/Page\b(?!s)/g) ?? []).length;

  it('is one page for a few classes, more pages for many, and never a blank extra page', async () => {
    expect(pages(await renderClassStatementPdf(statement(0)))).toBe(1);
    expect(pages(await renderClassStatementPdf(statement(10)))).toBe(1);
    expect(pages(await renderClassStatementPdf(statement(60)))).toBe(3);
  });
});

describe('ClassStatementService', () => {
  const NOW = new Date('2026-12-28T08:00:00Z');
  const session = { ...slot, id: 'cs-1', date: new Date('2026-12-05T00:00:00Z'), subjectId: 'sub-1', tutorUserId: 't-1', verifiedMinutes: 55 };
  const record = (over: object = {}) => ({ sessionId: 'old-1', scheduledStart: new Date('2026-12-03T14:00:00Z'), scheduledEnd: new Date('2026-12-03T15:00:00Z'), actualStart: null, actualEnd: null, workedMinutes: 60, rateSubject: 'Physics', tutor: { employee: { firstName: 'Ravi', lastName: 'K' } }, ...over });
  const build = (opts: { perms?: string[]; mine?: boolean; old?: object[] } = {}) => {
    const sessions = jest.fn(({ where }: { where: Record<string, unknown> }) => Promise.resolve(where.status ? [session] : (where.id as { in: string[] }).in.filter((x) => x === 'cs-1').map((id) => ({ id }))));
    const prisma = {
      student: { findUnique: jest.fn().mockResolvedValue({ firstName: 'Sara', lastName: 'Ali', businessId: 'STU-1', currentGrade: '5', grade: { name: 'Grade 5' }, lead: { firstName: 'Omar', lastName: null } }) },
      mentoringClassSession: { findMany: sessions },
      studentAttendance: { findMany: jest.fn().mockResolvedValue((opts.old ?? []).map((tutorClassRecord) => ({ tutorClassRecord }))) },
      subject: { findMany: jest.fn().mockResolvedValue([{ id: 'sub-1', name: 'Maths' }]) },
      user: { findMany: jest.fn().mockResolvedValue([{ id: 't-1', employee: { firstName: 'Meera', lastName: 'Nair' } }]) },
      mentoringActivation: { findUnique: jest.fn().mockResolvedValue({ id: 'a-1', status: 'ACTIVATED', createdAt: NOW }) },
    };
    const mentoring = {
      maySeePaymentsOf: jest.fn().mockResolvedValue(opts.mine ?? false),
      heldClasses: jest.fn().mockResolvedValue(new Map([['a-1', [{ date: '2026-12-10', verified: false }, { date: '2026-11-10', verified: false }, { date: '2026-12-05', verified: true }]]])),
    };
    const rbac = { getPermissionsForUser: jest.fn().mockResolvedValue(new Set(opts.perms ?? ['finance.student-account.read'])) };
    return { service: new ClassStatementService(prisma as never, rbac as never, mentoring as never), sessions };
  };

  it('lists only verified classes in the dates, with subject, tutor and verified time', async () => {
    const w = build();
    const s = await w.service.get('s-1', { from: '2026-12-01', to: '2026-12-31' }, 'u', NOW);
    expect(s.classes).toEqual([{ date: '2026-12-05', startMinute: 600, endMinute: 660, subject: 'Maths', tutor: 'Meera Nair', minutes: 55 }]);
    expect(s).toMatchObject({ totalMinutes: 55, parentName: 'Omar', student: { name: 'Sara Ali', grade: 'Grade 5' } });
    expect(w.sessions.mock.calls[0][0].where).toMatchObject({ status: 'VERIFIED', activation: { studentId: 's-1' }, date: { gte: new Date('2026-12-01T00:00:00Z'), lte: new Date('2026-12-31T00:00:00Z') } });
  });

  it('adds older classes in UAE time, leaves out other dates, and never lists one class twice', async () => {
    const old = [record(), record({ sessionId: 'cs-1' }), record({ sessionId: 'old-2', scheduledStart: new Date('2026-11-03T14:00:00Z'), scheduledEnd: new Date('2026-11-03T15:00:00Z') })];
    const s = await build({ old }).service.get('s-1', { from: '2026-12-01' }, 'u', NOW);
    expect(s.to).toBe('2026-12-28');
    expect(s.classes.map((c) => [c.date, c.startMinute, c.subject, c.tutor])).toEqual([['2026-12-03', 1080, 'Physics', 'Ravi K'], ['2026-12-05', 600, 'Maths', 'Meera Nair']]);
  });

  it('is open to Finance and to the student\'s own Mentor, and to nobody else', async () => {
    await expect(build({ perms: [], mine: true }).service.get('s-1', {}, 'u', NOW)).resolves.toBeDefined();
    await expect(build({ perms: ['finance.student-account.read.own'], mine: false }).service.get('s-1', {}, 'u', NOW)).rejects.toThrow('Student not found');
  });

  it('refuses dates that are wrong or the wrong way round, and counts classes still waiting', async () => {
    await expect(build().service.get('s-1', { from: '2026-02-31' }, 'u', NOW)).rejects.toThrow('real date');
    await expect(build().service.get('s-1', { from: '2026-12-10', to: '2026-12-01' }, 'u', NOW)).rejects.toThrow('on or before');
    await expect(build().service.summary('s-1', { from: '2026-12-01' }, 'u', NOW)).resolves.toEqual({ classes: 1, totalMinutes: 55, waiting: 1 });
  });
});
