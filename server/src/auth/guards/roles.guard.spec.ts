import { ForbiddenException } from '@nestjs/common';
import { jest } from '@jest/globals';
import { RolesGuard } from './roles.guard.js';

describe('RolesGuard', () => {
  const reflector = {
    getAllAndOverride: jest.fn(),
  };
  const guard = new RolesGuard(reflector as never);

  beforeEach(() => {
    reflector.getAllAndOverride.mockReset();
  });

  function context(user?: { role: 'CUSTOMER' | 'ADMIN' }) {
    return {
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    } as never;
  }

  it('allows an admin on an admin-only route', () => {
    reflector.getAllAndOverride.mockReturnValue(['ADMIN']);
    expect(guard.canActivate(context({ role: 'ADMIN' }))).toBe(true);
  });

  it('denies a customer on an admin-only route', () => {
    reflector.getAllAndOverride.mockReturnValue(['ADMIN']);
    expect(() => guard.canActivate(context({ role: 'CUSTOMER' }))).toThrow(
      ForbiddenException,
    );
  });

  it('denies a missing identity when roles are required', () => {
    reflector.getAllAndOverride.mockReturnValue(['CUSTOMER']);
    expect(() => guard.canActivate(context())).toThrow(ForbiddenException);
  });

  it('allows a route with no role metadata after authentication', () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);
    expect(guard.canActivate(context({ role: 'CUSTOMER' }))).toBe(true);
  });
});
