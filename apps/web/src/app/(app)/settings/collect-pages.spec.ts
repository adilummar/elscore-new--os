import { collectPages, type Page } from './collect-pages';

describe('collectPages', () => {
  it('follows the cursor until the last page', async () => {
    const pages: Record<string, Page<number>> = {
      start: { data: [1, 2], pagination: { nextCursor: 'b', hasNextPage: true } },
      b: { data: [3, 4], pagination: { nextCursor: 'c', hasNextPage: true } },
      c: { data: [5], pagination: { nextCursor: null, hasNextPage: false } },
    };
    const asked: Array<string | null> = [];
    const items = await collectPages(async (cursor) => {
      asked.push(cursor);
      return pages[cursor ?? 'start'];
    });
    expect(items).toEqual([1, 2, 3, 4, 5]);
    expect(asked).toEqual([null, 'b', 'c']);
  });

  it('stops at the page cap when a server keeps sending a cursor', async () => {
    const fetchPage = jest.fn(async () => ({ data: [0], pagination: { nextCursor: 'again', hasNextPage: true } }));
    expect(await collectPages(fetchPage, 3)).toEqual([0, 0, 0]);
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });

  it('copes with a reply that has no list', async () => {
    expect(await collectPages(async () => ({}))).toEqual([]);
  });
});
