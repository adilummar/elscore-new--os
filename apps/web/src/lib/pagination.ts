import * as React from 'react';

export const lastPage = (total: number, pageSize: number) => Math.max(1, Math.ceil(total / pageSize));

/** The rows a page shows, counted from 1. */
export const pageRange = (page: number, pageSize: number, total: number) => ({
  from: Math.min(total, (page - 1) * pageSize + 1),
  to: Math.min(total, page * pageSize),
});

/** The numbers to draw: every page up to 5, else the first, the last and the ones around the current page. */
export function pageItems(page: number, last: number): Array<number | 'gap'> {
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  if (last <= 5) return run(1, last);
  if (page <= 3) return [...run(1, 4), 'gap', last];
  if (page >= last - 2) return [1, 'gap', ...run(last - 3, last)];
  return [1, 'gap', page - 1, page, page + 1, 'gap', last];
}

/** The page of a list. It is page 1 again as soon as `key` (the tab and filters) changes, without a second load. */
export function usePage(key: string, initial?: { key: string; page: number }): [number, (page: number) => void] {
  const [at, setAt] = React.useState(initial ?? { key, page: 1 });
  const setPage = React.useCallback((page: number) => setAt({ key, page }), [key]);
  return [at.key === key ? at.page : 1, setPage];
}
