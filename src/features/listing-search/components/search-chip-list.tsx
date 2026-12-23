import Link from "next/link";

import type { ListingDetailTranslate } from "@/features/listing-detail";

import type { AppliedSearch } from "../lib/search-page-flow";
import { appliedHref, searchHref } from "../lib/search-state";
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

/**
 * The applied filters as chips (listing-search E07-S8 spec 3.4 item 4; US-6 AC-4): the province, then each ward
 * "{kind} {name}" in the applied order, each a link to the same search without that filter, at page 1 (removing the
 * province removes its wards, a ward needs its province, BR-3), then "Xóa mọi bộ lọc", which removes every filter and
 * keeps the order (it is not a filter). Nothing when no filter applies. No link prefetches: each opens a list read.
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
  const province = applied.province;
  if (province === null) return null;
  const withoutFilters = searchHref({ order: applied.order });
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <ul aria-label={s("search.applied")} className="flex min-w-0 flex-wrap gap-2">
        <li className="min-w-0">
          <Link href={withoutFilters} prefetch={false} aria-label={chipRemoveLabel(province.name, s)} className={CHIP}>
            {province.name}
            <Cross />
          </Link>
        </li>
        {applied.wards.map((ward) => {
          const label = wardText(ward, t);
          const href = appliedHref({ ...applied, wards: applied.wards.filter((other) => other.code !== ward.code) });
          return (
            <li key={ward.code} className="min-w-0">
              <Link href={href} prefetch={false} aria-label={chipRemoveLabel(label, s)} className={CHIP}>
                {label}
                <Cross />
              </Link>
            </li>
          );
        })}
      </ul>
      <Link href={withoutFilters} prefetch={false} className={CLEAR_ALL}>
        {s("search.clearAll")}
      </Link>
    </div>
  );
}
