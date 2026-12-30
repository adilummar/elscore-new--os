import { subjectDemo } from './demo-coordinator';

const booking = (day: string, firstName: string | null, over: object = {}, subjectId = 'maths') => ({
  status: 'SCHEDULED',
  coordinator: firstName ? { email: 'x@example.test', employee: { firstName, lastName: 'Test' } } : null,
  sessions: [{ subjectId, status: 'SCHEDULED', scheduledStart: day }],
  ...over,
});

describe('the coordinator of a subject demo', () => {
  it('comes from the latest demo of that subject that is not cancelled', () => {
    const student = { demoBookings: [booking('2026-11-01', 'Nisha'), booking('2026-11-05', 'Omar'), booking('2026-11-09', 'Sara', { status: 'CANCELLED' }), booking('2026-11-10', 'Sara', {}, 'physics')] };
    expect(subjectDemo(student, 'maths')).toEqual({ at: '2026-11-05', coordinator: 'Omar Test', over: false });
  });

  it('says when nobody has it yet, and when there is no demo', () => {
    expect(subjectDemo({ demoBookings: [booking('2026-11-01', null)] }, 'maths')).toEqual({ at: '2026-11-01', coordinator: null, over: false });
    expect(subjectDemo({ demoBookings: [booking('2026-11-01', null, { status: 'COMPLETED' })] }, 'maths')).toMatchObject({ over: true });
    expect(subjectDemo({ demoBookings: [] }, 'maths')).toBeNull();
    expect(subjectDemo(undefined, 'maths')).toBeNull();
  });
});
