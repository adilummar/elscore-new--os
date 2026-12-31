import { emptyIfRefused, missingPage } from './refused';
import { ApiError } from './plain-error';

jest.mock('next/navigation', () => ({ notFound: jest.fn(() => { throw new Error('NOT_FOUND'); }) }));

describe('a refusal is not a breakdown', () => {
  it('leaves out only what the role may not read', () => {
    expect(emptyIfRefused(new ApiError(403), [])).toEqual([]);
    const down = new ApiError(503);
    expect(() => emptyIfRefused(down, [])).toThrow(down);
  });

  it('shows "not found" only for a record that is not there, never for a server that is down', () => {
    expect(() => missingPage(new ApiError(404))).toThrow('NOT_FOUND');
    const down = new ApiError(502);
    expect(() => missingPage(down)).toThrow(down);
  });
});
