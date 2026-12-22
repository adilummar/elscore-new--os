import { BadRequestException, ForbiddenException } from '@nestjs/common';

import { FINANCE_TEAM_CODES } from './team-permissions';
import { FinanceTeamService } from './team.service';

const role = (code: string, perms: string[]) => ({ role: { code, name: code, permissions: perms.map((p) => ({ permission: { code: p } })) } });

describe('FinanceTeamService', () => {
  let prisma: any;
  let audit: any;
  let rbac: any;
  let service: FinanceTeamService;

  beforeEach(() => {
    prisma = {
      $transaction: jest.fn((cb: (tx: unknown) => unknown) => cb(prisma)),
      user: { findUnique: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
      permission: { findUnique: jest.fn().mockResolvedValue({ id: 'perm-1' }), findMany: jest.fn().mockResolvedValue([]) },
      financePermissionOverride: { findFirst: jest.fn().mockResolvedValue(null), update: jest.fn(), create: jest.fn(), findMany: jest.fn() },
    };
    audit = { recordInTx: jest.fn() };
    rbac = { invalidateCache: jest.fn() };
    service = new FinanceTeamService(prisma, audit, rbac);
  });

  it('never lets the Head change their own permissions', async () => {
    await expect(service.setPermission('head', { code: 'finance.expense.verify', state: 'GRANT', reason: 'x' }, 'head')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses permissions outside the Finance team list, including the power to change permissions', async () => {
    for (const code of ['finance.team.permissions.manage', 'finance.bill.create.sales', 'finance.payroll.terms', 'finance.invoice.create']) {
      expect(FINANCE_TEAM_CODES.has(code)).toBe(false);
      await expect(service.setPermission('u1', { code, state: 'GRANT', reason: 'x' }, 'head')).rejects.toBeInstanceOf(BadRequestException);
    }
  });

  it('only changes Finance Managers and Executives, never someone who also holds a role above the team', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', userRoles: [role('SALES_HEAD', [])] });
    await expect(service.setPermission('u1', { code: 'finance.expense.verify', state: 'GRANT', reason: 'x' }, 'head')).rejects.toBeInstanceOf(BadRequestException);

    prisma.user.findUnique.mockResolvedValue({ id: 'u1', userRoles: [role('FINANCE_MANAGER', []), role('FINANCE_HEAD', [])] });
    await expect(service.setPermission('u1', { code: 'finance.expense.verify', state: 'GRANT', reason: 'x' }, 'head')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('gives only what the role lacks, takes away only what it gives, and needs a reason', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', userRoles: [role('FINANCE_EXECUTIVE', ['finance.expense.pay'])] });
    await expect(service.setPermission('u1', { code: 'finance.expense.pay', state: 'GRANT', reason: 'x' }, 'head')).rejects.toThrow(/already gives/);
    await expect(service.setPermission('u1', { code: 'finance.expense.verify', state: 'REMOVE', reason: 'x' }, 'head')).rejects.toThrow(/nothing to take away/);
    await expect(service.setPermission('u1', { code: 'finance.expense.verify', state: 'GRANT' }, 'head')).rejects.toThrow(/why/);
  });

  it('records a grant with its reason, audits it and refreshes the person\'s permissions', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', userRoles: [role('FINANCE_EXECUTIVE', [])] });

    await service.setPermission('u1', { code: 'finance.expense.verify', state: 'GRANT', reason: 'Covering leave' }, 'head');

    expect(prisma.financePermissionOverride.create).toHaveBeenCalledWith({
      data: { userId: 'u1', permissionId: 'perm-1', effect: 'GRANT', reason: 'Covering leave', setByUserId: 'head' },
    });
    expect(audit.recordInTx).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'FINANCE_PERMISSION_GRANTED', entityId: 'u1' }));
    expect(rbac.invalidateCache).toHaveBeenCalledWith('u1');
  });

  it('putting back to the role ends the live change and keeps it as history', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', userRoles: [role('FINANCE_EXECUTIVE', ['finance.ledger.post'])] });
    prisma.financePermissionOverride.findFirst.mockResolvedValue({ id: 'ov-1', effect: 'REMOVE' });

    await service.setPermission('u1', { code: 'finance.ledger.post', state: 'ROLE' }, 'head');

    expect(prisma.financePermissionOverride.update).toHaveBeenCalledWith({ where: { id: 'ov-1' }, data: { endedAt: expect.any(Date), endedByUserId: 'head' } });
    expect(prisma.financePermissionOverride.create).not.toHaveBeenCalled();
    expect(audit.recordInTx).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'FINANCE_PERMISSION_RESET' }));
  });

  it('shows what each member can do now: role, given and taken away', async () => {
    prisma.user.findMany.mockResolvedValue([
      {
        id: 'u1', email: 'e@x', status: 'ACTIVE', employee: { firstName: 'Esa', lastName: 'K', businessId: 'EMP-1' },
        userRoles: [role('FINANCE_EXECUTIVE', ['finance.expense.pay', 'finance.ledger.post'])],
        financeOverrides: [
          { effect: 'GRANT', reason: 'leave', setAt: new Date(), permission: { code: 'finance.expense.verify' } },
          { effect: 'REMOVE', reason: 'audit', setAt: new Date(), permission: { code: 'finance.ledger.post' } },
        ],
      },
    ]);

    const { members } = await service.team('head');
    const p = new Map(members[0].permissions.map((x) => [x.code, x]));
    expect(p.get('finance.expense.pay')).toEqual(expect.objectContaining({ fromRole: true, state: 'ROLE', effective: true }));
    expect(p.get('finance.expense.verify')).toEqual(expect.objectContaining({ fromRole: false, state: 'GRANT', effective: true }));
    expect(p.get('finance.ledger.post')).toEqual(expect.objectContaining({ fromRole: true, state: 'REMOVE', effective: false }));
    expect(members[0].changes).toBe(2);
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: { not: 'head' } }) }));
  });
});
