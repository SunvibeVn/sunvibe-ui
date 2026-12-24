import Link from "next/link";

import type { ListingDetailTranslate } from "@/features/listing-detail";

import { rentChipText } from "../lib/rent-text";
import type { AppliedSearch } from "../lib/search-page-flow";
import { appliedHref, rentApplied, searchHref } from "../lib/search-state";
import { chipRemoveLabel, wardText } from "../lib/search-text";
import type { ListingSearchTranslate } from "../types";

/** A chip: a link with the filter's name and a cross, a 44 px target on phones, the design system's focus outline. */
const CHIP =
  "inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 py-1 text-small text-ink break-words transition-colors motion-reduce:transition-none hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus tablet:min-h-9";

/** "Xóa mọi bộ lọc": a text link of the same height. */
const CLEAR_ALL =
  "inline-flex min-h-11 items-center text-small text-link underline underline-offset-2 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus tablet:min-h-9";

function Cross() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className="shrink-0">
      <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
    </svg>
  );
}

/** One chip, its link the search without its filter. */
function Chip({ label, href, s }: { label: string; href: string; s: ListingSearchTranslate }) {
  return (
    <li className="min-w-0">
      <Link href={href} prefetch={false} aria-label={chipRemoveLabel(label, s)} className={CHIP}>
        {label}
        <Cross />
      </Link>
    </li>
  );
}

/**
 * The applied filters as chips (listing-search E07-S8 spec 3.4 item 4; US-6 AC-4; E07-S9 spec 3.7 point 4): the
 * province, each ward "{kind} {name}" in the applied order, then the rent ("Giá từ 5.000.000 ₫ đến 8.000.000 ₫"), each
 * a link to the same search without that filter, at page 1: the province drops its wards too (a ward needs its
 * province, BR-3) and keeps the rents; the rent drops both ends and keeps the place. Then "Xóa mọi bộ lọc", the only
 * link that drops every filter; it keeps the order, which is not a filter. Nothing when no place and no rent applies.
 * No link prefetches: each opens a list read.
 */
export function SearchChipList({
  applied,
  s,
  t,
}: {
  applied: AppliedSearch;
  s: ListingSearchTranslate;
  t: ListingDetailTranslate;
}) {
  const { province, rentFrom, rentTo, order } = applied;
  const withRent = rentApplied(applied);
  if (province === null && !withRent) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <ul aria-label={s("search.applied")} className="flex min-w-0 flex-wrap gap-2">
        {province ? <Chip label={province.name} href={searchHref({ rentFrom, rentTo, order })} s={s} /> : null}
        {applied.wards.map((ward) => (
          <Chip
            key={ward.code}
            label={wardText(ward, t)}
            href={appliedHref({ ...applied, wards: applied.wards.filter((other) => other.code !== ward.code) })}
            s={s}
          />
        ))}
        {withRent ? (
          <Chip label={rentChipText(rentFrom, rentTo, s)} href={appliedHref({ ...applied, rentFrom: null, rentTo: null })} s={s} />
        ) : null}
      </ul>
      <Link href={searchHref({ order })} prefetch={false} className={CLEAR_ALL}>
        {s("search.clearAll")}
      </Link>
    </div>
  );
}
