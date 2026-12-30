import { lastPage, pageItems, pageRange } from './pagination';

describe('page numbers', () => {
  it('counts the pages', () => {
    expect([0, 1, 20, 21, 87].map((n) => lastPage(n, 20))).toEqual([1, 1, 1, 2, 5]);
  });
  it('says which rows a page shows', () => {
    expect(pageRange(2, 20, 87)).toEqual({ from: 21, to: 40 });
    expect(pageRange(5, 20, 87)).toEqual({ from: 81, to: 87 });
  });
  it('shows every number up to five pages', () => {
    expect(pageItems(3, 5)).toEqual([1, 2, 3, 4, 5]);
  });
  it('shortens a long list around the current page', () => {
    expect(pageItems(1, 9)).toEqual([1, 2, 3, 4, 'gap', 9]);
    expect(pageItems(5, 9)).toEqual([1, 'gap', 4, 5, 6, 'gap', 9]);
    expect(pageItems(9, 9)).toEqual([1, 'gap', 6, 7, 8, 9]);
  });
  it('always holds the first, the current and the last page, each once', () => {
    for (let last = 1; last <= 12; last++) {
      for (let page = 1; page <= last; page++) {
        const numbers = pageItems(page, last).filter((i): i is number => i !== 'gap');
        expect(numbers).toEqual([...new Set(numbers)].sort((a, b) => a - b));
        expect(numbers).toEqual(expect.arrayContaining([1, page, last]));
      }
    }
  });
});
