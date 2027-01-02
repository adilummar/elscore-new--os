import { studentDemos } from './student-demos';

const who = (firstName: string) => ({ email: `${firstName}@x.test`, employee: { firstName, lastName: 'Test' } });
const booking = (over: object) => ({
  id: 'b1', legacyDemoId: 'd1', businessId: 'DMB-1', scheduledDate: new Date('2026-12-01T10:00:00Z'), status: 'COMPLETED', cancelReason: null,
  coordinatorId: 'co', bookedByUserId: 'sales', coordinator: who('Cora'), roadmap: null, academicPlan: null,
  feedbackRecord: { rating: 4, comments: 'Good start', strengths: '', tutorWentWell: 'Internal note' },
  sessions: [{ scheduledStart: new Date('2026-12-01T10:00:00Z'), subject: { name: 'Maths' }, tutorAssignments: [{ tutorId: 't1', tutor: who('Tara') }] }],
  ...over,
});
const db = (bookings: unknown[], demos: unknown[] = []) => ({ demoBooking: { findMany: jest.fn().mockResolvedValue(bookings) }, demo: { findMany: jest.fn().mockResolvedValue(demos) } }) as never;

describe('studentDemos', () => {
  it('lists every demo, the newest first, with who ran it and how it went', async () => {
    const list = await studentDemos(db([booking({}), booking({ id: 'b2', legacyDemoId: null, businessId: 'DMB-2', status: 'CANCELLED', cancelReason: 'Exam week', feedbackRecord: null, sessions: [], scheduledDate: new Date('2026-12-09T10:00:00Z') })]), 's');
    expect(list.map((d) => [d.id, d.status])).toEqual([['b2', 'CANCELLED'], ['d1', 'COMPLETED']]);
    expect(list[0].cancelReason).toBe('Exam week');
    expect(list[1]).toMatchObject({ subjects: ['Maths'], tutor: 'Tara Test', coordinator: 'Cora Test', rating: 4, report: [{ label: 'How it went', text: 'Good start' }], canOpen: false });
  });

  it('never carries the review of the tutor or the old ready-made plan', async () => {
    const [d] = await studentDemos(db([booking({ academicPlan: { learningGoal: 'Master core foundational concepts and improve problem-solving', targetChapters: 'Algebra' } })]), 's');
    expect(JSON.stringify(d)).not.toContain('Internal note');
    expect(d.report.map((r) => r.label)).toEqual(['How it went', 'Chapters']);
  });

  it('counts a demo and its booking once, and keeps an older demo without a booking', async () => {
    const old = (id: string) => ({ id, businessId: id, scheduledAt: new Date('2026-11-01T10:00:00Z'), status: 'COMPLETED', subject: { name: 'Physics' }, tutor: who('Olga'), tutorId: 't2', bookedByUserId: 'x', cancelReason: null, feedback: { rating: 5, comments: 'Fine' } });
    const list = await studentDemos(db([booking({})], [old('d1'), old('d9')]), 's');
    expect(list.map((d) => d.id)).toEqual(['d1', 'd9']);
  });

  it('asks for each demo whether this person may open it', async () => {
    const list = await studentDemos(db([booking({}), booking({ id: 'b2', legacyDemoId: 'd2', coordinatorId: 'other' })]), 's', (d) => d.coordinatorId === 'co');
    expect(list.map((d) => d.canOpen)).toEqual([true, false]);
  });
});
