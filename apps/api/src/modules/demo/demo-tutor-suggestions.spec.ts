import { DemoService } from './demo.service';

/** Tuesday 29 December 2026, 10:00 to 11:00 in the UAE. */
const START = new Date('2026-12-29T06:00:00Z');
const at = (clock: string) => new Date(`1970-01-01T${clock}:00Z`);
const TUESDAY = 2;

function build(over: Record<string, any[]> = {}, demo: Record<string, unknown> = {}, slots: any[] = [{ dayOfWeek: TUESDAY, startTime: at('09:00'), endTime: at('13:00') }]) {
  const many = (rows: any[] = []) => ({ findMany: jest.fn().mockResolvedValue(rows) });
  const prisma: any = {
    demo: {
      findUnique: jest.fn().mockResolvedValue({ id: 'demo-1', scheduledAt: START, durationMinutes: 60, subjectId: 'math', gradeId: null, curriculumId: null, ...demo }),
      ...many(over.demos),
    },
    user: many([{
      id: 'u1', email: 't@x.test',
      employee: { id: 'e1', firstName: 'Asha', lastName: 'Rao', tutorProfile: { id: 'tp1', subjects: [{ subjectId: 'math' }], grades: [], curricula: [], availability: slots } },
    }]),
    demoSessionTutorAssignment: many(over.sessions),
    tutorAvailabilityException: many(over.exceptions),
    employeeLeaveRequest: many(over.leave),
    mentoringTutorAssignment: many(over.assignments),
    mentoringTutorAssignmentSession: many(over.rules),
    mentoringTutorAssignmentOverride: many(),
    mentoringActivation: many(),
    subject: many([{ id: 'math', name: 'Mathematics' }]),
    tutorClassRecord: many(over.classes),
  };
  const none = {} as any;
  const service = new DemoService(prisma, none, none, none, none, none);
  return { prisma, suggest: () => service.getTutorSuggestions('demo-1', { id: 'c1' } as any), search: (q: string) => service.searchTutors(q) };
}
const oldDemo = (scheduledAt: string, durationMinutes = 60) => ({ tutorId: 'u1', scheduledAt: new Date(scheduledAt), durationMinutes });
const session = (id: string, legacyDemoId: string | null) => ({ tutorId: 'u1', session: { booking: { id, legacyDemoId } } });

describe('getTutorSuggestions', () => {
  it('suggests a free tutor whose hours cover the demo', async () => {
    expect(await build().suggest()).toMatchObject([{ id: 'u1', score: 50, matchReasons: ['Subject match', 'Availability match'] }]);
  });

  it('is not put off by an old demo that was never closed, or one that ends as this one starts', async () => {
    expect(await build({ demos: [oldDemo('2026-12-01T06:00:00Z'), oldDemo('2026-12-29T05:00:00Z')] }).suggest()).toHaveLength(1);
  });

  it('leaves out a tutor with another demo at that time', async () => {
    expect(await build({ demos: [oldDemo('2026-12-29T05:30:00Z')] }).suggest()).toEqual([]);
    expect(await build({ sessions: [session('b2', null)] }).suggest()).toEqual([]);
  });

  it("does not count the demo's own session", async () => {
    const { prisma, suggest } = build({ sessions: [session('b1', 'demo-1')] });
    expect(await suggest()).toHaveLength(1);
    expect(prisma.demo.findMany.mock.calls[0][0].where.id).toEqual({ not: 'demo-1' });
  });

  it('leaves out a tutor who is teaching, on leave, on a day off or has blocked that time', async () => {
    const date = new Date('2026-12-29T00:00:00Z');
    const rule = { id: 'r1', assignmentId: 'a1', tutorProfileId: 'tp1', dayOfWeek: TUESDAY, frequency: 'WEEKLY', week: null, occurrences: [], startMinute: 630, endMinute: 690 };
    const assignment = { id: 'a1', activationId: 'act', subjectId: 'math', tutorProfileId: 'tp1', startDate: null, endDate: null };
    expect(await build({ assignments: [assignment], rules: [rule] }).suggest()).toEqual([]);
    expect(await build({ classes: [{ tutorId: 'u1', scheduledStart: START, scheduledEnd: new Date('2026-12-29T07:00:00Z') }] }).suggest()).toEqual([]);
    expect(await build({ leave: [{ employeeId: 'e1', startDate: '2026-12-28', endDate: '2026-12-30' }] }).suggest()).toEqual([]);
    expect(await build({ exceptions: [{ tutorProfileId: 'tp1', date, kind: 'DAY_OFF', startMinute: null, endMinute: null, note: '' }] }).suggest()).toEqual([]);
    expect(await build({ exceptions: [{ tutorProfileId: 'tp1', date, kind: 'BLOCKED', startMinute: 600, endMinute: 630, note: '' }] }).suggest()).toEqual([]);
  });

  it('keeps a tutor outside their hours, marked, and says nothing when no hours are set', async () => {
    const reasons = async (slots: any[]) => (await build({}, {}, slots).suggest())[0].matchReasons;
    expect(await reasons([{ dayOfWeek: TUESDAY, startTime: at('14:00'), endTime: at('23:00') }])).toEqual(['Subject match', 'Outside their hours']);
    expect(await reasons([])).toEqual(['Subject match']);
  });

  it('reads the day and time in the UAE, and hours until midnight', async () => {
    // 23:00 to midnight on Tuesday in the UAE is 19:00 UTC; 00:30 on Tuesday is still Monday in UTC.
    const allDay = [{ dayOfWeek: TUESDAY, startTime: at('00:00'), endTime: at('23:59') }];
    for (const scheduledAt of ['2026-12-29T19:00:00Z', '2026-12-28T20:30:00Z']) {
      expect((await build({}, { scheduledAt: new Date(scheduledAt) }, allDay).suggest())[0].matchReasons).toContain('Availability match');
    }
  });

  it('includes a hired tutor who has not signed in yet, in the list and in the search', async () => {
    const { prisma, suggest, search } = build();
    await suggest();
    await search('asha');
    for (const [query] of prisma.user.findMany.mock.calls) expect(query.where.status).toEqual({ in: ['ACTIVE', 'PENDING_SETUP'] });
    expect(prisma.user.findMany).toHaveBeenCalledTimes(2);
  });
});
