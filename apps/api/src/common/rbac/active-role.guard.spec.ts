import { AuditContext, AuditContextState } from '../audit/audit.context';

import { ActiveRoleGuard } from './active-role.guard';
import { activeRoleFor, permissionsOf, RbacService } from './rbac.service';

/** Mentor and HR Manager in one person, with one personal duty grant, as the cache keeps it. */
const BREAKDOWN = {
  byRole: {
    MENTOR: ['mentoring.student.read-assigned', 'mentoring.task.verify'],
    HR_MANAGER: ['employee.read-all', 'tutor_lead.manage'],
  },
  direct: ['candidate.read'],
};

function makeRbac(roles: string[]): RbacService {
  return { getRoleCodesForUser: jest.fn().mockResolvedValue(roles) } as unknown as RbacService;
}

function contextFor(user: { id: string } | undefined, headers: Record<string, string>) {
  return { switchToHttp: () => ({ getRequest: () => ({ user, headers }) }) } as never;
}

async function runInRequest(store: AuditContextState, fn: () => Promise<void>) {
  await AuditContext.run(store, fn);
}

describe('ActiveRoleGuard', () => {
  it('limits a person to the role they chose, when they hold it', async () => {
    const store: AuditContextState = {};
    await runInRequest(store, async () => {
      await new ActiveRoleGuard(makeRbac(['MENTOR', 'HR_MANAGER'])).canActivate(contextFor({ id: 'u1' }, { 'x-active-role': 'HR_MANAGER' }));
      expect(activeRoleFor('u1')).toBe('HR_MANAGER');
      // Another user's permissions are never narrowed by this person's choice.
      expect(activeRoleFor('u2')).toBeUndefined();
    });
    expect(store.activeRole).toEqual({ userId: 'u1', role: 'HR_MANAGER' });
  });

  it('ignores a role the person does not hold, so every role still counts', async () => {
    const store: AuditContextState = {};
    await runInRequest(store, async () => {
      await new ActiveRoleGuard(makeRbac(['MENTOR', 'HR_MANAGER'])).canActivate(contextFor({ id: 'u1' }, { 'x-active-role': 'CEO' }));
    });
    expect(store.activeRole).toBeUndefined();
  });

  it('ignores the choice of someone with a single role', async () => {
    const store: AuditContextState = {};
    await runInRequest(store, async () => {
      await new ActiveRoleGuard(makeRbac(['MENTOR'])).canActivate(contextFor({ id: 'u1' }, { 'x-active-role': 'MENTOR' }));
    });
    expect(store.activeRole).toBeUndefined();
  });

  it('ignores the choice during God View, so the viewer sees the target as they are', async () => {
    const store: AuditContextState = { isGodView: true };
    const rbac = makeRbac(['MENTOR', 'HR_MANAGER']);
    await runInRequest(store, async () => {
      await new ActiveRoleGuard(rbac).canActivate(contextFor({ id: 'u1' }, { 'x-active-role': 'MENTOR' }));
    });
    expect(store.activeRole).toBeUndefined();
    expect(rbac.getRoleCodesForUser).not.toHaveBeenCalled();
  });

  it('never blocks a request', async () => {
    await runInRequest({}, async () => {
      await expect(new ActiveRoleGuard(makeRbac([])).canActivate(contextFor(undefined, {}))).resolves.toBe(true);
    });
  });
});

describe('permissionsOf', () => {
  it('gives only the active role, plus the person\'s direct grants', () => {
    expect(permissionsOf(BREAKDOWN, 'MENTOR')).toEqual(new Set(['candidate.read', 'mentoring.student.read-assigned', 'mentoring.task.verify']));
    expect(permissionsOf(BREAKDOWN, 'HR_MANAGER')).toEqual(new Set(['candidate.read', 'employee.read-all', 'tutor_lead.manage']));
  });

  it('gives every role when none is active, or the active one is not held', () => {
    const all = new Set(['candidate.read', 'mentoring.student.read-assigned', 'mentoring.task.verify', 'employee.read-all', 'tutor_lead.manage']);
    expect(permissionsOf(BREAKDOWN)).toEqual(all);
    expect(permissionsOf(BREAKDOWN, 'CEO')).toEqual(all);
  });
});

describe('RbacService with an active role', () => {
  const prisma = {
    userRole: {
      findMany: jest.fn().mockResolvedValue([
        { userId: 'u1', roleId: 'r1', role: { code: 'MENTOR', permissions: [{ permission: { code: 'mentoring.task.verify' } }] } },
        { userId: 'u1', roleId: 'r2', role: { code: 'HR_MANAGER', permissions: [{ permission: { code: 'tutor_lead.manage' } }] } },
      ]),
    },
    userPermission: { findMany: jest.fn().mockResolvedValue([]) },
    financePermissionOverride: { findMany: jest.fn().mockResolvedValue([]) },
  };

  it('checks a write against the active role only', async () => {
    const cache = { get: jest.fn().mockResolvedValue(null), set: jest.fn().mockResolvedValue(undefined), del: jest.fn() };
    const rbac = new RbacService(prisma as never, cache as never);
    await AuditContext.run({ activeRole: { userId: 'u1', role: 'MENTOR' } }, async () => {
      expect(await rbac.hasPermissions('u1', ['mentoring.task.verify'])).toBe(true);
      expect(await rbac.hasPermissions('u1', ['tutor_lead.manage'])).toBe(false);
    });
    expect(await rbac.hasPermissions('u1', ['tutor_lead.manage'])).toBe(true);
  });

  it('rebuilds an older cached list when a role is active', async () => {
    const cache = { get: jest.fn().mockResolvedValue(['mentoring.task.verify', 'tutor_lead.manage']), set: jest.fn().mockResolvedValue(undefined), del: jest.fn() };
    const rbac = new RbacService(prisma as never, cache as never);
    await AuditContext.run({ activeRole: { userId: 'u1', role: 'HR_MANAGER' } }, async () => {
      expect(await rbac.getPermissionsForUser('u1')).toEqual(new Set(['tutor_lead.manage']));
    });
    expect(cache.set).toHaveBeenCalledWith('rbac:perms:u1', expect.objectContaining({ byRole: expect.any(Object) }), expect.any(Number));
  });
});
