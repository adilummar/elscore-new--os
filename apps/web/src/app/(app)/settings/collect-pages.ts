/** One page of a paginated list, as the API returns it. */
export interface Page<T> {
  data?: T[];
  pagination?: { nextCursor: string | null; hasNextPage?: boolean };
}

/** The API's largest page. Asking for more is refused outright. */
export const API_PAGE_LIMIT = 100;

/**
 * Every item of a paginated list, following the cursor from page to page. Stops after maxPages so a server that keeps
 * returning a cursor cannot loop forever; the cap is far above any list these screens show.
 */
export async function collectPages<T>(fetchPage: (cursor: string | null) => Promise<Page<T>>, maxPages = 50): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < maxPages; i++) {
    const page: Page<T> = await fetchPage(cursor);
    items.push(...(page?.data ?? []));
    const next = page?.pagination?.nextCursor ?? null;
    if (!next || page?.pagination?.hasNextPage === false) break;
    cursor = next;
  }
  return items;
}
