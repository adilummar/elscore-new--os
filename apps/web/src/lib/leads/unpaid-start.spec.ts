import { canEnrolBeforePayment, unpaidStartText } from './unpaid-start';

const lead = { status: 'DEMO_COMPLETED' };
const child = { demos: [{ status: 'COMPLETED' }], requirements: [{ removedAt: null }] };

describe('enrolling before payment', () => {
  it('is offered for a child with a subject and a completed or skipped demo', () => {
    expect(canEnrolBeforePayment(lead, child)).toBe(true);
    expect(canEnrolBeforePayment({ status: 'ENROLLED' }, child)).toBe(true); // a second child
    expect(canEnrolBeforePayment(lead, { ...child, demos: [], demoSkippedAt: '2026-12-30' })).toBe(true);
  });
  it('is not offered otherwise', () => {
    expect(canEnrolBeforePayment(lead, { ...child, demos: [{ status: 'SCHEDULED' }] })).toBe(false);
    expect(canEnrolBeforePayment(lead, { ...child, requirements: [{ removedAt: '2026-12-01' }] })).toBe(false);
    expect(canEnrolBeforePayment(lead, { ...child, enrollmentHandover: {} })).toBe(false);
    expect(canEnrolBeforePayment({ status: 'LOST' }, child)).toBe(false);
    expect(canEnrolBeforePayment({ ...lead, isArchived: true }, child)).toBe(false);
  });
  it('says how much is used, then why classes are paused', () => {
    expect(unpaidStartText({ usedMinutes: 0, limitMinutes: 180 }).detail).toContain('0 h of 3 h used');
    expect(unpaidStartText({ usedMinutes: 90, limitMinutes: 180 })).toMatchObject({ paused: false, title: 'Payment pending', detail: expect.stringContaining('1 h 30 min of 3 h used') });
    expect(unpaidStartText({ usedMinutes: 180, limitMinutes: 180 })).toMatchObject({ paused: true, title: 'Classes paused: payment pending' });
  });
});
