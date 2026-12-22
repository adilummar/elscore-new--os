import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { UserStatus } from '@prisma/client';

import { AuditService } from '../../../common/audit/audit.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { RbacService } from '../../../common/rbac/rbac.service';

import { SetTeamPermissionDto, TeamHistoryQueryDto } from './dto/team.dto';
import { ABOVE_TEAM_ROLES, FINANCE_TEAM_CODES, FINANCE_TEAM_GROUPS, FINANCE_TEAM_ROLES } from './team-permissions';

const nameOf = (u: { email: string; employee: { firstName: string; lastName: string } | null } | null) =>
  u ? [u.employee?.firstName, u.employee?.lastName].filter(Boolean).join(' ') || u.email : null;

/**
 * The Finance Head looks after what each Finance Manager and Executive may do: give a Finance permission their role
 * does not have, take away one it does, or put it back to the role. Every change is kept as history.
 */
@Injectable()
export class FinanceTeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rbac: RbacService,
  ) {}

  /** The permission list, grouped as on screen, with each permission's description. */
  async catalog() {
    const perms = await this.prisma.permission.findMany({ where: { code: { in: [...FINANCE_TEAM_CODES] } }, select: { code: true, description: true } });
    const description = new Map(perms.map((p) => [p.code, p.description]));
    return FINANCE_TEAM_GROUPS.map((g) => ({
      group: g.group,
      permissions: g.codes.filter((c) => description.has(c)).map((code) => ({ code, description: description.get(code) ?? null })),
    }));
  }

  /** Every Finance Manager and Executive, with what their role gives, what was changed, and what they can do now. */
  async team(actorUserId: string) {
    const users = await this.prisma.user.findMany({
      where: {
        id: { not: actorUserId },
        status: { not: UserStatus.SUSPENDED },
        userRoles: { some: { role: { code: { in: [...FINANCE_TEAM_ROLES] } } } },
        NOT: { userRoles: { some: { role: { code: { in: [...ABOVE_TEAM_ROLES] } } } } },
      },
      select: {
        id: true,
        email: true,
        status: true,
        employee: { select: { firstName: true, lastName: true, businessId: true } },
        userRoles: { select: { role: { select: { code: true, name: true, permissions: { select: { permission: { select: { code: true } } } } } } } },
        financeOverrides: { where: { endedAt: null }, select: { effect: true, reason: true, setAt: true, permission: { select: { code: true } } } },
      },
      orderBy: { email: 'asc' },
    });

    return {
      catalog: await this.catalog(),
      members: users.map((u) => {
        const fromRole = new Set(u.userRoles.flatMap((ur) => ur.role.permissions.map((rp) => rp.permission.code)).filter((c) => FINANCE_TEAM_CODES.has(c)));
        const overrides = new Map(u.financeOverrides.map((o) => [o.permission.code, o]));
        const permissions = [...FINANCE_TEAM_CODES].map((code) => {
          const o = overrides.get(code);
          const state = o ? o.effect : 'ROLE';
          const effective = state === 'GRANT' ? true : state === 'REMOVE' ? false : fromRole.has(code);
          return { code, fromRole: fromRole.has(code), state, effective, reason: o?.reason ?? null, changedAt: o?.setAt ?? null };
        });
        return {
          userId: u.id,
          name: nameOf(u),
          email: u.email,
          employeeNumber: u.employee?.businessId ?? null,
          roles: u.userRoles.map((ur) => ({ code: ur.role.code, name: ur.role.name })).filter((r) => (FINANCE_TEAM_ROLES as readonly string[]).includes(r.code)),
          changes: permissions.filter((p) => p.state !== 'ROLE').length,
          permissions,
        };
      }),
    };
  }

  /** Give, take away, or put back to the role one Finance permission for one team member. */
  async setPermission(userId: string, dto: SetTeamPermissionDto, actorUserId: string) {
    if (userId === actorUserId) throw new ForbiddenException('You cannot change your own permissions');
    if (!FINANCE_TEAM_CODES.has(dto.code)) throw new BadRequestException('This permission is not one the Finance Head can change');

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, userRoles: { select: { role: { select: { code: true, permissions: { select: { permission: { select: { code: true } } } } } } } } },
    });
    if (!user) throw new NotFoundException('User not found');
    const roles = user.userRoles.map((ur) => ur.role.code);
    if (!roles.some((r) => (FINANCE_TEAM_ROLES as readonly string[]).includes(r))) {
      throw new BadRequestException('Only Finance Managers and Finance Executives can be changed here');
    }
    if (roles.some((r) => (ABOVE_TEAM_ROLES as readonly string[]).includes(r))) {
      throw new ForbiddenException('This person also holds a role above the Finance team, so their permissions are not changed here');
    }
    const permission = await this.prisma.permission.findUnique({ where: { code: dto.code }, select: { id: true } });
    if (!permission) throw new NotFoundException('Permission not found');

    const fromRole = user.userRoles.some((ur) => ur.role.permissions.some((rp) => rp.permission.code === dto.code));
    if (dto.state === 'GRANT' && fromRole) throw new BadRequestException('Their role already gives this permission');
    if (dto.state === 'REMOVE' && !fromRole) throw new BadRequestException('Their role does not give this permission, so there is nothing to take away');
    if (dto.state !== 'ROLE' && !dto.reason?.trim()) throw new BadRequestException('Say why you are making this change');

    await this.prisma.$transaction(async (tx) => {
      const live = await tx.financePermissionOverride.findFirst({ where: { userId, permissionId: permission.id, endedAt: null } });
      if (live && live.effect === dto.state) return;
      if (live) await tx.financePermissionOverride.update({ where: { id: live.id }, data: { endedAt: new Date(), endedByUserId: actorUserId } });
      if (dto.state !== 'ROLE') {
        await tx.financePermissionOverride.create({
          data: { userId, permissionId: permission.id, effect: dto.state, reason: dto.reason!.trim(), setByUserId: actorUserId },
        });
      }
      await this.audit.recordInTx(tx, {
        entityType: 'User',
        entityId: userId,
        action: dto.state === 'GRANT' ? 'FINANCE_PERMISSION_GRANTED' : dto.state === 'REMOVE' ? 'FINANCE_PERMISSION_REMOVED' : 'FINANCE_PERMISSION_RESET',
        actorUserId,
        newValue: { code: dto.code, state: dto.state, reason: dto.reason?.trim() || null, previous: live?.effect ?? 'ROLE' },
      });
    });

    await this.rbac.invalidateCache(userId);
    return (await this.team(actorUserId)).members.find((m) => m.userId === userId) ?? null;
  }

  /** Every change made to the team's permissions, newest first, including the ones that were later put back. */
  async history(query: TeamHistoryQueryDto) {
    const rows = await this.prisma.financePermissionOverride.findMany({
      where: query.userId ? { userId: query.userId } : undefined,
      orderBy: { setAt: 'desc' },
      take: 200,
      select: {
        id: true,
        effect: true,
        reason: true,
        setAt: true,
        endedAt: true,
        permission: { select: { code: true } },
        user: { select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } },
        setBy: { select: { email: true, employee: { select: { firstName: true, lastName: true } } } },
        endedBy: { select: { email: true, employee: { select: { firstName: true, lastName: true } } } },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      userId: r.user.id,
      person: nameOf(r.user),
      code: r.permission.code,
      effect: r.effect,
      reason: r.reason,
      setAt: r.setAt,
      setBy: nameOf(r.setBy),
      endedAt: r.endedAt,
      endedBy: nameOf(r.endedBy),
    }));
  }
}
