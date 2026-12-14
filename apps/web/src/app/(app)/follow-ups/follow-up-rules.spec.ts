import { canDeleteFollowUp } from './follow-up-rules';

const perms = (...codes: string[]) => (code: string) => codes.includes(code);

describe('canDeleteFollowUp', () => {
  it('is never a Sales Counsellor, even with the permission', () => {
    expect(canDeleteFollowUp(perms('followup.delete'), ['SALES_COUNSELLOR'])).toBe(false);
  });

  it('is a Sales Head or CEO with the permission', () => {
    expect(canDeleteFollowUp(perms('followup.delete'), ['SALES_HEAD'])).toBe(true);
    expect(canDeleteFollowUp(perms('followup.delete'), ['CEO', 'SALES_COUNSELLOR'])).toBe(true);
  });

  it('follows the permission for other roles', () => {
    expect(canDeleteFollowUp(perms('followup.delete'), ['OPERATIONS_MANAGER'])).toBe(true);
    expect(canDeleteFollowUp(perms(), ['SALES_HEAD'])).toBe(false);
    expect(canDeleteFollowUp(perms(), [])).toBe(false);
  });
});
