/** Archive and Unarchive call their own API routes, and a refusal comes back as a message the screen can show. */
const fetchApi = jest.fn();
jest.mock('@/lib/api/client', () => ({ fetchApi: (...args: unknown[]) => fetchApi(...args) }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));

import { archiveLeadAction, unarchiveLeadAction } from './actions';

describe('archive and unarchive a lead', () => {
  beforeEach(() => fetchApi.mockReset());

  it('unarchives with /unarchive, not /reopen, which would set the lead back to New', async () => {
    fetchApi.mockResolvedValue({ id: 'lead-1' });
    await expect(unarchiveLeadAction('lead-1')).resolves.toMatchObject({ ok: true });
    expect(fetchApi).toHaveBeenCalledWith('/leads/lead-1/unarchive', { method: 'POST' });
  });

  it('answers with the reason when the API refuses', async () => {
    fetchApi.mockRejectedValue(Object.assign(new Error('An enrolled lead cannot be archived.'), { status: 400 }));
    await expect(archiveLeadAction('lead-1')).resolves.toEqual({ ok: false, message: 'An enrolled lead cannot be archived.' });
    expect(fetchApi).toHaveBeenCalledWith('/leads/lead-1/archive', { method: 'POST' });
  });
});
