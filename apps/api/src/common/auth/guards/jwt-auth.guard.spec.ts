import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

import { JWT_AUTHENTICATED, JwtAuthGuard } from './jwt-auth.guard';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeReflector(isPublic: boolean): Reflector {
  return {
    getAllAndOverride: jest.fn().mockReturnValue(isPublic),
  } as unknown as Reflector;
}

function makeContext(): ExecutionContext {
  return {
    getHandler: jest.fn().mockReturnValue({}),
    getClass: jest.fn().mockReturnValue({}),
    switchToHttp: jest.fn().mockReturnValue({
      getRequest: jest.fn().mockReturnValue({
        headers: { authorization: 'Bearer test-token' },
      }),
    }),
  } as unknown as ExecutionContext;
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('JwtAuthGuard', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  /**
   * Test 1: @Public() routes bypass the guard entirely
   */
  it('allows @Public() routes through without token validation', () => {
    const reflector = makeReflector(true);
    const guard = new JwtAuthGuard(reflector);
    const context = makeContext();

    const result = guard.canActivate(context);

    expect(result).toBe(true);
    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(reflector.getAllAndOverride).toHaveBeenCalledWith(IS_PUBLIC_KEY, [
      expect.anything(),
      expect.anything(),
    ]);
  });

  /**
   * Test 2: Non-public routes delegate to Passport JWT strategy
   */
  it('delegates to Passport JWT for non-public routes', () => {
    const reflector = makeReflector(false);
    const guard = new JwtAuthGuard(reflector);
    const context = makeContext();

    const superCanActivate = jest
      .spyOn(Object.getPrototypeOf(JwtAuthGuard.prototype) as { canActivate: () => boolean }, 'canActivate')
      .mockReturnValue(true);

    void guard.canActivate(context);

    expect(superCanActivate).toHaveBeenCalledWith(context);
  });

  /**
   * Test 3: @Public() metadata is read from both handler and class
   */
  it('reads IS_PUBLIC_KEY from both handler and class metadata', () => {
    const reflector = makeReflector(false);
    const guard = new JwtAuthGuard(reflector);
    const handler = jest.fn();
    const clazz = jest.fn();
    const context = {
      getHandler: jest.fn().mockReturnValue(handler),
      getClass: jest.fn().mockReturnValue(clazz),
    } as unknown as ExecutionContext;

    jest
      .spyOn(Object.getPrototypeOf(JwtAuthGuard.prototype) as { canActivate: () => boolean }, 'canActivate')
      .mockReturnValue(false);

    void guard.canActivate(context);

    // eslint-disable-next-line @typescript-eslint/unbound-method
    expect(reflector.getAllAndOverride).toHaveBeenCalledWith(IS_PUBLIC_KEY, [handler, clazz]);
  });

  /**
   * Test 4: Expired/invalid token — super.canActivate() rejects
   */
  it('propagates UnauthorizedException from passport when token is invalid', async () => {
    const reflector = makeReflector(false);
    const guard = new JwtAuthGuard(reflector);
    const context = makeContext();

    jest
      .spyOn(Object.getPrototypeOf(JwtAuthGuard.prototype) as { canActivate: () => Promise<boolean> }, 'canActivate')
      .mockRejectedValue(new UnauthorizedException('Invalid token'));

    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  /**
   * Test 5: God View. The global guard verifies the token, GodViewGuard swaps request.user to the target, and a
   * controller-level @UseGuards(JwtAuthGuard) must not put the real user back (staging walk-through 2026-12-12).
   */
  it('does not re-authenticate a verified request, so the God View user stays in place', () => {
    const guard = new JwtAuthGuard(makeReflector(false));
    const request: Record<string | symbol, unknown> = { user: { id: 'sales-a' }, [JWT_AUTHENTICATED]: true };
    const context = {
      getHandler: jest.fn(), getClass: jest.fn(),
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    const superCanActivate = jest
      .spyOn(Object.getPrototypeOf(JwtAuthGuard.prototype) as { canActivate: () => boolean }, 'canActivate')
      .mockReturnValue(true);

    expect(guard.canActivate(context)).toBe(true);
    expect(superCanActivate).not.toHaveBeenCalled();
    expect(request.user).toEqual({ id: 'sales-a' });
  });

  it('marks the request only when the token is valid', () => {
    const guard = new JwtAuthGuard(makeReflector(false));
    const request: Record<string | symbol, unknown> = {};
    const context = { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;

    expect(() => guard.handleRequest(null, false, undefined, context)).toThrow(UnauthorizedException);
    expect(request[JWT_AUTHENTICATED]).toBeUndefined();
    expect(guard.handleRequest(null, { id: 'ceo' }, undefined, context)).toEqual({ id: 'ceo' });
    expect(request[JWT_AUTHENTICATED]).toBe(true);
  });

  it('still authenticates a request that was not verified yet', () => {
    const guard = new JwtAuthGuard(makeReflector(false));
    const context = makeContext();
    const superCanActivate = jest
      .spyOn(Object.getPrototypeOf(JwtAuthGuard.prototype) as { canActivate: () => boolean }, 'canActivate')
      .mockReturnValue(true);

    void guard.canActivate(context);
    expect(superCanActivate).toHaveBeenCalled();
  });
});
