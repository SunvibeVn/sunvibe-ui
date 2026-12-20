export type PaginationRange = {
  totalPages: number;
  hasPrev: boolean;
  hasNext: boolean;
  /** True when the page lies beyond the last page, below 1 or not an integer, for a non-empty result. */
  outOfRange: boolean;
};

/** Pure paging maths for 1-based pages. `total` is the item count, `size` the page size. */
export function paginationRange(page: number, size: number, total: number): PaginationRange {
  const totalPages = size > 0 && total > 0 ? Math.ceil(total / size) : 0;
  const outOfRange = totalPages > 0 && (!Number.isInteger(page) || page < 1 || page > totalPages);
  return {
    totalPages,
    hasPrev: totalPages > 0 && page > 1,
    hasNext: page < totalPages,
    outOfRange,
  };
}

/** The V9-19 pager shows all small ranges and expands the range near either end of a long list. */
export function numberedPageTokens(total: number, current: number): (number | "…")[] {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);

  const pages = new Set([1, total, current - 1, current, current + 1]);
  if (current <= 3) {
    pages.add(2).add(3).add(4);
  }
  if (current >= total - 2) {
    pages.add(total - 3).add(total - 2).add(total - 1);
  }

  const sorted = [...pages].filter((page) => page > 0 && page <= total).sort((a, b) => a - b);
  return sorted.flatMap<number | "…">((page, index) =>
    index > 0 && page - sorted[index - 1] > 1 ? ["…", page] : [page],
  );
}
