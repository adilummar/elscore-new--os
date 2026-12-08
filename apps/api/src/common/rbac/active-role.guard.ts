import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Request } from 'express';

import { AuditContext } from '../audit/audit.context';
import { RequestUser } from '../auth/decorators/current-user.decorator';

import { RbacService } from './rbac.service';

export const ACTIVE_ROLE_HEADER = 'x-active-role';

/**
 * ActiveRoleGuard — a person who holds several roles works in one at a time.
 *
 * The client sends the chosen role code in X-Active-Role. When the person holds that role, only its permissions (and the
 * person's direct grants) count for the rest of the request: RbacService reads the choice from the request context. A role the
 * person does not hold, or no header at all, leaves every role counting, as before. God View requests ignore the header, so
 * the viewer always sees the target as that person really is.
 *
 * Runs after GodViewGuard, which settles whose request this is, and before RbacGuard, which checks permissions.
 */
@Injectable()
export class ActiveRoleGuard implements CanActivate {
  constructor(private readonly rbacService: RbacService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { user?: RequestUser }>();
    const user = request.user;
    const raw = request.headers[ACTIVE_ROLE_HEADER];
    const role = (Array.isArray(raw) ? raw[0] : raw)?.trim();
    const store = AuditContext.getStore();
    if (!user || !role || !store || store.isGodView) return true;

    const held = await this.rbacService.getRoleCodesForUser(user.id);
    if (held.length > 1 && held.includes(role)) {
      store.activeRole = { userId: user.id, role };
    }
    return true;
  }
}
