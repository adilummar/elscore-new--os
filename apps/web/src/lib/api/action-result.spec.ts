import { readFileSync } from 'fs';
import { join } from 'path';

import { ApiError, SIGNED_OUT_MESSAGE } from '@/lib/errors/plain-error';

import { GENERIC_ACTION_ERROR, toActionResult } from './action-result';

const read = (relative: string) => readFileSync(join(__dirname, relative), 'utf8').replace(/\r\n/g, '\n');
const apiError = (message: string, status?: number) => Object.assign(new Error(message), status === undefined ? {} : { status });

describe('toActionResult', () => {
  it('returns the data on success', async () => {
    await expect(toActionResult(async () => ({ id: 'u1' }))).resolves.toEqual({ ok: true, data: { id: 'u1' } });
  });

  it('returns the API validation message instead of throwing (so production builds do not mask it)', async () => {
    const result = await toActionResult(async () => {
      throw new ApiError(400, ['firstName should not be empty', 'lastName should not be empty']);
    });
    expect(result).toEqual({ ok: false, message: 'Enter the first name. Enter the last name.' });
  });

  it.each([403, 404, 409, 422])('passes a %i message through', async (status) => {
    const result = await toActionResult(async () => {
      throw apiError('Not allowed here', status);
    });
    expect(result).toEqual({ ok: false, message: 'Not allowed here' });
  });

  // Thrown out of an action it reached the browser as "An error occurred in the Server Components render".
  it('says the person was signed out, instead of throwing', async () => {
    const result = await toActionResult(async () => {
      throw apiError('UNAUTHORIZED', 401);
    });
    expect(result).toEqual({ ok: false, message: SIGNED_OUT_MESSAGE });
  });

  it.each([
    ['a 500 with internal detail', apiError('connect ECONNREFUSED 10.0.0.5:5432', 500)],
    ['a network failure', new Error('fetch failed')],
    ['an error with no status', apiError('something internal')],
    ['a non-Error throw', 'boom'],
  ])('hides the detail of %s behind a generic message', async (_label, thrown) => {
    const result = await toActionResult(async () => {
      throw thrown;
    });
    expect(result).toEqual({ ok: false, message: GENERIC_ACTION_ERROR });
    expect(JSON.stringify(result)).not.toMatch(/ECONNREFUSED|10\.0\.0\.5|fetch failed|internal/);
  });
});

describe('wiring', () => {
  it('the API client records the HTTP status on the errors it throws', () => {
    expect(read('./client.ts')).toContain('new ApiError(response.status');
  });

  it('createUserAction returns a result and does not let the API error escape', () => {
    const actions = read('../../app/(app)/settings/actions.ts');
    const start = actions.indexOf('export async function createUserAction');
    const body = actions.slice(start, actions.indexOf('\nexport async function', start + 10));
    expect(body).toContain('toActionResult(');
  });
});
