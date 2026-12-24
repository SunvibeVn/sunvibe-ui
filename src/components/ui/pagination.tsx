import Link from "next/link";

import { numberedPageTokens } from "./pagination-range";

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
  display?: "default" | "numbered";
  pageLabel?: (page: number) => string;
  /**
   * Takes the place of a link's own navigation on a plain click, with the link's page (the home list's move in place,
   * listing-search E07-S9). A click with a modifier key stays the browser's, and each link keeps its address. Only a
   * Client Component can give it; without it nothing changes.
   */
  onNavigate?: (page: number) => void;
};

/** The `onNavigate` of the link to `page`: the caller's step in place of the link's navigation. */
function navigationTo(page: number, onNavigate: ((page: number) => void) | undefined) {
  if (!onNavigate) return undefined;
  return (event: { preventDefault: () => void }) => {
    event.preventDefault();
    onNavigate(page);
  };
}

// Two strings, one look each: the inactive end holds none of the links' colours or hover classes.
const linkClass =
  "inline-flex items-center rounded-control border border-line-strong bg-surface px-4 py-2 text-small font-semibold text-ink transition-colors motion-reduce:transition-none hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
const disabledClass =
  "inline-flex cursor-not-allowed items-center rounded-control border border-line bg-disabled-surface px-4 py-2 text-small font-semibold text-disabled-ink";

const numberClass =
  "inline-flex min-h-8 min-w-8 items-center justify-center rounded-base border px-1 text-meta tabular-nums motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
const numberActive = "border-primary bg-primary text-ink-inverse";
const numberNormal = "border-transparent text-ink hover:border-line hover:bg-surface-muted";
const numberedEndClass = `${numberClass} ${numberNormal} gap-1 px-2`;

export function Pagination({
  page,
  totalPages,
  hrefFor,
  label,
  summary,
  previousLabel,
  nextLabel,
  inactiveEnds = "disabled",
  display = "default",
  pageLabel = (number) => `Page ${number}`,
  onNavigate,
}: PaginationProps) {
  const numbered = display === "numbered";
  if (totalPages < 1 || (!numbered && totalPages === 1)) return null;
  const hasPrev = page > 1;
  const hasNext = page < totalPages;
  const showInactive = inactiveEnds === "disabled";
  const endLinkClass = numbered ? numberedEndClass : linkClass;
  const endDisabledClass = numbered ? `${numberClass} gap-1 border-transparent px-2 text-ink opacity-35` : disabledClass;
  const chevron = numbered && (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="m9 18 6-6-6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
  const previous = numbered ? <><span className="rotate-180">{chevron}</span>{previousLabel}</> : previousLabel;
  const next = numbered ? <>{nextLabel}{chevron}</> : nextLabel;
  const summaryLabel = <span className="text-small text-ink-muted" aria-live="polite">{summary}</span>;

  return (
    <nav aria-label={label} className={numbered ? "flex flex-wrap items-center justify-center gap-2" : "flex items-center justify-between gap-3"}>
      {hasPrev ? (
        <Link href={hrefFor(page - 1)} prefetch={false} rel="prev" onNavigate={navigationTo(page - 1, onNavigate)} className={endLinkClass}>
          {previous}
        </Link>
      ) : showInactive ? (
        <span aria-disabled="true" className={endDisabledClass}>
          {previous}
        </span>
      ) : null}
      {numbered ? (
        <ul className="flex flex-wrap justify-center gap-1">
          {numberedPageTokens(totalPages, page).map((token, index) => (
            token === "…" ? (
              <li key={`gap-${index}`} className="inline-flex min-h-8 min-w-8 items-center justify-center text-meta text-ink-muted" aria-hidden>
                {token}
              </li>
            ) : (
              <li key={token}>
                <Link
                  href={hrefFor(token)}
                  prefetch={false}
                  onNavigate={navigationTo(token, onNavigate)}
                  aria-label={pageLabel(token)}
                  aria-current={token === page ? "page" : undefined}
                  className={`${numberClass} ${token === page ? numberActive : numberNormal}`}
                >
                  {token}
                </Link>
              </li>
            )
          ))}
        </ul>
      ) : summaryLabel}
      {hasNext ? (
        <Link href={hrefFor(page + 1)} prefetch={false} rel="next" onNavigate={navigationTo(page + 1, onNavigate)} className={endLinkClass}>
          {next}
        </Link>
      ) : showInactive ? (
        <span aria-disabled="true" className={endDisabledClass}>
          {next}
        </span>
      ) : null}
      {numbered && <div className="w-full text-center">{summaryLabel}</div>}
    </nav>
  );
}
