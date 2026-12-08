import { defaultActiveRole } from './active-role';

describe('defaultActiveRole', () => {
  it('starts a Mentor who is also HR Manager as HR Manager, the senior role', () => {
    expect(defaultActiveRole(['MENTOR', 'HR_MANAGER'])).toBe('HR_MANAGER');
  });

  it('puts the CEO and Co-Founder first', () => {
    expect(defaultActiveRole(['SALES_HEAD', 'CEO'])).toBe('CEO');
    expect(defaultActiveRole(['MENTORING_HEAD', 'CO_FOUNDER'])).toBe('CO_FOUNDER');
  });

  it('keeps the given order between equals', () => {
    expect(defaultActiveRole(['TUTOR', 'MENTOR'])).toBe('TUTOR');
  });

  it('chooses nothing for a person with one role or none', () => {
    expect(defaultActiveRole(['MENTOR'])).toBeNull();
    expect(defaultActiveRole([])).toBeNull();
  });
});
