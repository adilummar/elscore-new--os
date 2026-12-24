import { expenseSourceText } from './format';

describe('expenseSourceText', () => {
  const text = (description: string, sourceReference: string | null = 'TUTORPAYABLE-96352278-9f79-4300-aa62-8c2f3955813f-INR') =>
    expenseSourceText({ sourceModule: 'HR', sourceReference, description });

  it('shows the readable number, never the internal key', () => {
    expect(text('Tutor pay 2026-12-01 to 2026-12-31: Meera Sample (TPR-0001, 1 class)')).toBe('From HR · TPR-0001');
    expect(text('Salary 2026-12: Meera Sample (PRN-0004)')).toBe('From HR · PRN-0004');
    expect(text('Refund RFD-0002 for INV-0007: left early')).toBe('From HR · RFD-0002');
  });

  it('shows only where it came from when there is no number, or the expense was typed in', () => {
    expect(text('Tutor pay for December')).toBe('From HR');
    expect(expenseSourceText({ sourceModule: 'FINANCE', sourceReference: null, description: 'Bill INV-0007 from the printer' })).toBe('Entered in Finance');
  });
});
