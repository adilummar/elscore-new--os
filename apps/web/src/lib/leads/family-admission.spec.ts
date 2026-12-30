import { familyAdmission, familyStatusLabel, waitingFor } from './family-admission';

const fayis = { id: 'f', firstName: 'Fayis ', enrollmentState: 'ENROLLED', enrollmentHandover: { createdAt: '2026-12-28T00:00:00Z' } };
const adhila = { id: 'a', firstName: 'Adhila', enrollmentState: 'PENDING', demos: [] as any[] };

describe('familyAdmission', () => {
  it('names who joined and who did not, enrolled children first', () => {
    const lead = { status: 'ENROLLED', students: [adhila, fayis] };
    expect(familyAdmission(lead)).toEqual({
      enrolled: 1,
      total: 2,
      children: [{ id: 'f', name: 'Fayis', enrolled: true }, { id: 'a', name: 'Adhila', enrolled: false }],
    });
    expect(familyStatusLabel(lead)).toBe('Enrolled 1 of 2');
    expect(waitingFor(lead, 'a')).toBe('demo needed');
    expect(waitingFor(lead, 'f')).toBeNull();
  });

  it('says Enrolled alone when every child joined', () => {
    const lead = { status: 'ENROLLED', students: [fayis, { ...adhila, enrollmentState: 'ENROLLED' }] };
    expect(familyStatusLabel(lead)).toBe('Enrolled');
    expect(familyAdmission(lead)?.enrolled).toBe(2);
  });

  it('adds nothing for one child, or before anyone joined', () => {
    expect(familyAdmission({ status: 'ENROLLED', students: [fayis] })).toBeNull();
    expect(familyAdmission({ status: 'DEMO_BOOKED', students: [adhila, { ...adhila, id: 'b' }] })).toBeNull();
    expect(familyAdmission(null)).toBeNull();
    expect(familyStatusLabel({ status: 'DEMO_BOOKED', students: [adhila] })).toBe('Demo Booked');
  });
});
