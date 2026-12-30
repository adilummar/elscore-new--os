/**
 * A refused booking must reach the user with the server's reason. Thrown out of a Server Action, the message is replaced in a
 * production build by "An error occurred in the Server Components render", which is what the Book Demo dialog showed for
 * "Cannot book demo session in the past (session 1)".
 */
const apiError = (status: number, message: string) => Object.assign(new Error(message), { status });
const fetchApi = jest.fn();
jest.mock('@/lib/api/client', () => ({ fetchApi: (...a: unknown[]) => fetchApi(...a) }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));

import { bookDemoAction, saveStudentBundleAction } from './actions';

describe('booking and student saving return the refusal instead of throwing', () => {
  beforeEach(() => fetchApi.mockReset());

  it('returns the reason a demo was refused', async () => {
    fetchApi.mockRejectedValueOnce(apiError(400, 'Cannot book demo session in the past (session 1)'));
    await expect(bookDemoAction({ leadId: 'l1', studentId: 's1' })).resolves.toEqual({ ok: false, message: 'Cannot book demo session in the past (session 1)' });
  });

  it('returns the booking when it succeeds', async () => {
    fetchApi.mockResolvedValueOnce({ id: 'd1' });
    await expect(bookDemoAction({ leadId: 'l1', studentId: 's1' })).resolves.toEqual({ ok: true, data: { id: 'd1' } });
  });

  it('returns the reason a student could not be saved, and a generic text for a server fault', async () => {
    fetchApi.mockRejectedValueOnce(apiError(400, 'firstName should not be empty'));
    await expect(saveStudentBundleAction({ leadId: 'l1' })).resolves.toEqual({ ok: false, message: 'Enter the first name.' });
    fetchApi.mockRejectedValueOnce(apiError(500, 'database exploded'));
    const fault = await saveStudentBundleAction({ leadId: 'l1' });
    expect(fault.ok).toBe(false);
    expect(fault.ok === false && fault.message).not.toContain('database');
  });

  it('says the person was signed out when the session ended', async () => {
    fetchApi.mockRejectedValueOnce(new Error('UNAUTHORIZED'));
    await expect(bookDemoAction({ leadId: 'l1' })).resolves.toEqual({ ok: false, message: 'You have been signed out. Refresh the page and sign in again.' });
  });
});
