const jar = new Map<string, string>();
jest.mock('next/headers', () => ({
  cookies: () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

import { GET } from '../../app/api/auth/clear-session/route';

import { isSessionOver } from './session-over';

describe('a refused sign-in', () => {
  beforeEach(() => {
    jar.clear();
    jar.set('accessToken', 'old').set('godViewUserId', 'u1').set('activeRole', 'CEO');
  });

  it('is renewed once when it can be, keeping the rest of the session', async () => {
    jar.set('refreshToken', 'r');
    const res = await GET();
    expect(res.headers.get('Location')).toBe('/dashboard');
    expect(jar.has('accessToken')).toBe(false);
    expect(jar.get('refreshToken')).toBe('r');
    expect(jar.get('godViewUserId')).toBe('u1');
  });

  it('is cleared when the renewed one is refused too, so it can never loop', async () => {
    jar.set('refreshToken', 'r');
    await GET();
    jar.set('accessToken', 'renewed');
    const res = await GET();
    expect(res.headers.get('Location')).toBe('/login');
    expect(jar.size).toBe(0);
  });

  it('is cleared at once when it cannot be renewed', async () => {
    const res = await GET();
    expect(res.status).toBe(303);
    expect(res.headers.get('Location')).toBe('/login');
    expect(jar.size).toBe(0);
  });
});

describe('isSessionOver', () => {
  it('is true only when the API refused the person', () => {
    expect(isSessionOver(new Error('UNAUTHORIZED'))).toBe(true);
    expect(isSessionOver(Object.assign(new Error('Forbidden'), { status: 403 }))).toBe(true);
    expect(isSessionOver(Object.assign(new Error('Not found'), { status: 404 }))).toBe(true);
  });

  it('is false when the API is down, restarting or busy', () => {
    expect(isSessionOver(new TypeError('fetch failed'))).toBe(false);
    expect(isSessionOver(Object.assign(new Error('API error: 502'), { status: 502 }))).toBe(false);
    expect(isSessionOver(Object.assign(new Error('Too many requests'), { status: 429 }))).toBe(false);
  });
});
