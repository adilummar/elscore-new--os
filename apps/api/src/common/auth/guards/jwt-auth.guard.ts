import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { Observable } from 'rxjs';

import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

/** Set on the request once this guard has verified the token, so a second run cannot replace request.user. */
export const JWT_AUTHENTICATED = Symbol('jwtAuthenticated');

/**
 * Global JWT authentication guard.
 *
 * - All routes are protected by default.
 * - Use @Public() to explicitly mark a route as unauthenticated.
 * - Validates the Bearer token using JwtStrategy.
 * - Sets req.user = { id, email } on success.
 *
 * Authorization (role/permission checks) is handled separately by RbacGuard.
 * Authentication and authorization are intentionally separated.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext): boolean | Promise<boolean> | Observable<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    // Many controllers repeat @UseGuards(JwtAuthGuard) on top of this global guard. Re-running passport would put
    // the real signed-in user back on request.user and undo the God View swap that GodViewGuard made in between, so
    // a request whose token was already verified here is not authenticated a second time.
    const request = context.switchToHttp?.()?.getRequest?.();
    if (request?.[JWT_AUTHENTICATED] && request.user) {
      return true;
    }

    return super.canActivate(context);
  }

  handleRequest<TUser = unknown>(err: unknown, user: TUser, info: unknown, context: ExecutionContext, status?: unknown): TUser {
    const result = super.handleRequest(err, user, info, context, status) as TUser;
    const request = context.switchToHttp?.()?.getRequest?.();
    if (request && result) request[JWT_AUTHENTICATED] = true;
    return result;
  }
}
