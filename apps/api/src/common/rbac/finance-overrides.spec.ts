import { permissionsOf, RbacService } from './rbac.service';

describe('Finance Head overrides in permission resolution', () => {
  it('takes away a removed permission from every role and keeps a granted one whichever role is active', () => {
    const breakdown = {
      byRole: { FINANCE_EXECUTIVE: ['finance.submission.verify', 'finance.expense.pay'], SALES_HEAD: ['finance.expense.pay'] },
      direct: ['finance.expense.verify'],
      removed: ['finance.expense.pay'],
    };
    expect([...permissionsOf(breakdown)].sort()).toEqual(['finance.expense.verify', 'finance.submission.verify']);
    expect([...permissionsOf(breakdown, 'FINANCE_EXECUTIVE')].sort()).toEqual(['finance.expense.verify', 'finance.submission.verify']);
  });

  it('reads live overrides from the database: GRANT adds, REMOVE takes away', async () => {
    const prisma = {
      userRole: { findMany: jest.fn().mockResolvedValue([{ userId: 'u1', roleId: 'r1', role: { code: 'FINANCE_EXECUTIVE', permissions: [{ permission: { code: 'finance.expense.pay' } }, { permission: { code: 'finance.ledger.post' } }] } }]) },
      userPermission: { findMany: jest.fn().mockResolvedValue([]) },
      financePermissionOverride: {
        findMany: jest.fn().mockResolvedValue([
          { effect: 'GRANT', permission: { code: 'finance.expense.verify' } },
          { effect: 'REMOVE', permission: { code: 'finance.ledger.post' } },
        ]),
      },
    };
    const cache = { get: jest.fn().mockResolvedValue(null), set: jest.fn().mockResolvedValue(undefined), del: jest.fn() };
    const rbac = new RbacService(prisma as never, cache as never);

    const perms = await rbac.getPermissionsForUser('u1');

    expect([...perms].sort()).toEqual(['finance.expense.pay', 'finance.expense.verify']);
    expect(prisma.financePermissionOverride.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'u1', endedAt: null } }));
  });
});
