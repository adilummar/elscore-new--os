import { studentConsumed, studentConsumptionText, tutorConsumed, tutorConsumptionText, tutorStepsPending } from './consumption-view';

describe('who a class is consumed for', () => {
  it('counts for the student as soon as the Mentor verified it, while the tutor is still behind', () => {
    const c = { consumption: 'CONSUMED', tutorPay: 'WAITING_FOR_TUTOR' } as const;
    expect([studentConsumed(c), tutorConsumed(c), tutorStepsPending(c)]).toEqual([true, false, true]);
    expect([studentConsumptionText(c), tutorConsumptionText(c)]).toEqual(['Student: consumed', 'Tutor: steps pending']);
  });

  it('counts for the tutor once both sides are done', () => {
    const c = { consumption: 'CONSUMED', tutorPay: 'RECORDED' } as const;
    expect([tutorConsumed(c), tutorStepsPending(c), tutorConsumptionText(c)]).toEqual([true, false, 'Tutor: consumed']);
  });

  it('counts for nobody before the Mentor verifies, whatever the tutor did', () => {
    const c = { consumption: 'NOT_CONSUMED', tutorPay: 'WAITING_FOR_MENTOR' } as const;
    expect([studentConsumptionText(c), tutorConsumptionText(c)]).toEqual(['Student: not consumed', 'Tutor: not consumed']);
  });

  it('counts for nobody when a paid class is later corrected to 0 minutes', () => {
    expect(tutorConsumed({ consumption: 'NOT_CONSUMED', tutorPay: 'RECORDED' })).toBe(false);
  });
});
