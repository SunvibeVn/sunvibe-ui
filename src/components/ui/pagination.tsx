import Link from "next/link";

type PaginationProps = {
  page: number;
  totalPages: number;
  hrefFor: (page: number) => string;
  /** Accessible name of the navigation landmark. */
  label: string;
  /** Visible text between the links, e.g. "Trang 2 / 5". */
  summary: string;
  previousLabel: string;
  nextLabel: string;
  /** An inactive end: shown in its own look (`disabled`, the default) or left out (`hidden`, the home list). */
  inactiveEnds?: "disabled" | "hidden";
};

// Two strings, one look each: the inactive end holds none of the links' colours or hover classes.
const linkClass =
  "inline-flex items-center rounded-control border border-line-strong bg-surface px-4 py-2 text-small font-semibold text-ink transition-colors motion-reduce:transition-none hover:bg-brand-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
const disabledClass =
  "inline-flex cursor-not-allowed items-center rounded-control border border-line bg-disabled-surface px-4 py-2 text-small font-semibold text-disabled-ink";

export function Pagination({
  page,
  totalPages,
  hrefFor,
  label,
  summary,
  previousLabel,
  nextLabel,
  inactiveEnds = "disabled",
}: PaginationProps) {
  if (totalPages <= 1) return null;
  const hasPrev = page > 1;
  const hasNext = page < totalPages;
  const showInactive = inactiveEnds === "disabled";
  return (
    <nav aria-label={label} className="flex items-center justify-between gap-3">
      {hasPrev ? (
        <Link href={hrefFor(page - 1)} prefetch={false} rel="prev" className={linkClass}>
          {previousLabel}
        </Link>
      ) : showInactive ? (
        <span aria-disabled="true" className={disabledClass}>
          {previousLabel}
        </span>
      ) : null}
      <span className="text-small text-ink-muted" aria-live="polite">
        {summary}
      </span>
      {hasNext ? (
        <Link href={hrefFor(page + 1)} prefetch={false} rel="next" className={linkClass}>
          {nextLabel}
        </Link>
      ) : showInactive ? (
        <span aria-disabled="true" className={disabledClass}>
          {nextLabel}
        </span>
      ) : null}
    </nav>
  );
}
