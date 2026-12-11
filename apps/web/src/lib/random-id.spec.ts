import { randomId } from './random-id';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('randomId', () => {
  const original = globalThis.crypto;
  afterEach(() => Object.defineProperty(globalThis, 'crypto', { value: original, configurable: true }));

  it('works over plain HTTP, where crypto.randomUUID is missing (the staging payment crash)', () => {
    Object.defineProperty(globalThis, 'crypto', {
      value: { getRandomValues: (a: Uint8Array) => { for (let i = 0; i < a.length; i++) a[i] = (i * 37 + 11) % 256; return a; } },
      configurable: true,
    });
    expect(randomId()).toMatch(UUID_V4);
  });

  it('uses crypto.randomUUID when the browser has it', () => {
    Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: () => 'from-browser' }, configurable: true });
    expect(randomId()).toBe('from-browser');
  });

  it('gives a different key each time', () => {
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
    const a = randomId();
    expect(a).toMatch(UUID_V4);
    expect(randomId()).not.toBe(a);
  });
});
