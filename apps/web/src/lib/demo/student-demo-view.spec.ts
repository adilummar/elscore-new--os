import { canOpenDemo } from './demo-access';
import { demoResult, demoTutorName } from './student-demo-view';

const tutor = (firstName: string) => ({ employee: { firstName, lastName: 'Test' } });
const none = () => false;

describe('demoTutorName', () => {
  it('names the assigned tutor, not one who was replaced', () => {
    expect(demoTutorName([{ tutorAssignments: [{ status: 'REPLACED', tutor: tutor('Old') }, { status: 'ACTIVE', tutor: tutor('New') }] }])).toBe('New Test');
  });
  it('falls back to the tutor kept on the demo, and is empty when nobody is assigned', () => {
    expect(demoTutorName([{ tutorAssignments: [] }], tutor('Kept'))).toBe('Kept Test');
    expect(demoTutorName([])).toBeUndefined();
  });
});

describe('demoResult', () => {
  it('says how it ended, and Booked while it is open', () => {
    expect(['COMPLETED', 'NO_SHOW', 'CANCELLED', 'ASSIGNED'].map((s) => demoResult(s).label)).toEqual(['Completed', 'No-Show', 'Cancelled', 'Booked']);
  });
});

describe('canOpenDemo', () => {
  const demo = { ownerId: 'sales', coordinatorId: 'co', bookedById: 'booker' };
  it('is the counsellor, the coordinator, the booker, the Sales Head and demo staff', () => {
    for (const id of ['sales', 'co', 'booker']) expect(canOpenDemo(none, [], demo, id)).toBe(true);
    for (const role of ['SALES_HEAD', 'DEMO_HEAD', 'CEO']) expect(canOpenDemo(none, [role], demo, 'x')).toBe(true);
  });
  it('is not another coordinator', () => {
    expect(canOpenDemo(none, ['DEMO_COORDINATOR'], demo, 'x')).toBe(false);
    expect(canOpenDemo(none, [], { ownerId: null }, undefined)).toBe(false);
  });
});
