import { actionReplyProblem, guardActions } from './action-guard';
import { OFFLINE_MESSAGE, OUTDATED_PAGE_MESSAGE, SIGNED_OUT_MESSAGE, UNREACHABLE_MESSAGE } from './plain-error';

const reply = (over: { status?: number; type?: string; redirected?: boolean; url?: string } = {}) =>
  ({ status: 200, redirected: false, url: 'https://x/leads', ...over, headers: new Headers({ 'content-type': over.type ?? 'text/html' }) }) as unknown as Response;
const action = { method: 'POST', headers: { 'Next-Action': 'abc' } };

describe('a save that got no proper reply is reported, not taken for a success', () => {
  beforeEach(() => { jest.spyOn(console, 'error').mockImplementation(() => undefined); });
  afterEach(() => { jest.restoreAllMocks(); });

  it.each([
    ['the sign-in page', reply({ redirected: true, url: 'https://x/login?notice=signed-out' }), SIGNED_OUT_MESSAGE],
    ['a bad gateway page', reply({ status: 502 }), UNREACHABLE_MESSAGE],
    ['an action that no longer exists', reply({ status: 404 }), OUTDATED_PAGE_MESSAGE],
  ])('%s', async (_name, response, message) => {
    expect(actionReplyProblem(response)).toBe(message);
    await expect(guardActions(async () => response)('/leads', action)).rejects.toThrow(message);
  });

  it('a lost connection', async () => {
    await expect(guardActions(async () => { throw new TypeError('Failed to fetch'); })('/leads', action)).rejects.toThrow(OFFLINE_MESSAGE);
  });

  it('lets a real reply, and every request that is not a save, through untouched', async () => {
    const good = reply({ status: 500, type: 'text/x-component' });
    await expect(guardActions(async () => good)('/leads', action)).resolves.toBe(good);
    const page = reply({ status: 502 });
    await expect(guardActions(async () => page)('/leads')).resolves.toBe(page);
  });

  it('does not report a request the page itself stopped', async () => {
    const stopped = Object.assign(new Error('stopped'), { name: 'AbortError' });
    await expect(guardActions(async () => { throw stopped; })('/leads', action)).rejects.toBe(stopped);
  });
});
