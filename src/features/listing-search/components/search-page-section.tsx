import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { ChevronDownIcon } from "@/components/icons";
import type { ListingDetailTranslate } from "@/features/listing-detail";

import type { SearchPageOutcome } from "../lib/search-page-flow";
import { rentApplied } from "../lib/search-state";
import { searchTitle } from "../lib/search-text";
import type { ListingSearchTranslate } from "../types";

import { SearchChipList } from "./search-chip-list";
import { SearchEmptyNotice } from "./search-empty-notice";
import type { SearchFilterForm } from "./search-filter-form";
import { SearchResultsList } from "./search-results-list";
import type { SearchSortForm } from "./search-sort-form";
import type { SearchTargetProvider } from "./search-target-provider";

/**
 * The page's two client forms and the provider of the search they build on (listing-search E07-S9 spec 3.7 "Two quick
 * choices"), handed in by the route from the feature's client entry (`client.ts`). A client component imported here
 * would load on every route that imports the feature's server entry (the home page and the listing pages included), so
 * this file names their types only.
 */
export type SearchPageForms = {
  Filter: typeof SearchFilterForm;
  Sort: typeof SearchSortForm;
  Target: typeof SearchTargetProvider;
};

/**
 * The filter panel: a `<details>` "Bộ lọc", closed by default below `tablet`; from `tablet` its summary is hidden and
 * its content always shows, as the left column (spec 3.4: "Phones ... closed by default", "From tablet: the panel in a
 * left column"). The content is shown through `::details-content`, which holds a closed panel's content. A browser
 * without that pseudo-element drops those rules, so the summary hides only where `@supports` finds it: there the
 * summary stays, and "Bộ lọc" opens the column at every width. The summary's chevron turns while the panel is open
 * (listing-search E07-S9 spec 3.7, SV-391 item 6).
 */
const PANEL =
  "group rounded-control border border-line bg-surface tablet:w-64 tablet:shrink-0 tablet:border-0 tablet:bg-transparent tablet:details-content:block tablet:details-content:[content-visibility:visible]";
const SUMMARY =
  "flex min-h-11 cursor-pointer items-center justify-between gap-2 px-4 text-small font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus supports-[selector(::details-content)]:tablet:hidden";

/**
 * The body of the long-term rental search page (listing-search E07-S8 spec 3.4; BR-4, BR-5, BR-8, BR-9; E07S8-D12,
 * D13), for an opening that has a list answer: in order the main title, the link "43space kiểm tra những gì?", the filter
 * panel, the chips when a filter applies, the count line with the order form (in both states: "0 tin" when nothing
 * matches), then the cards and the pager or the empty sentence (whose chips stand with it, under the count line). No
 * map, contact, booking or featured block. The forms stay in place across searches and take the values of the new
 * address, so the control in use keeps the focus; the count line is a polite status, whose new text is announced
 * (E07S8-D24, D29). Both forms sit in one search target, so a second quick choice builds on the first (E07-S9 spec 3.7).
 */
export async function SearchPageSection({
  outcome,
  forms,
}: {
  outcome: Extract<SearchPageOutcome, { kind: "empty" | "shown" }>;
  forms: SearchPageForms;
}) {
  const { Filter: SearchFilterForm, Sort: SearchSortForm, Target: SearchTargetProvider } = forms;
  const s: ListingSearchTranslate = await getTranslations("ListingSearch");
  const t: ListingDetailTranslate = await getTranslations("ListingDetail");
  const { applied, provinces, provinceWards } = outcome;
  // A place or a rent end is a filter; the order is none (listing-search E07-S9 spec 3.7 points 4 and 6).
  const filtered = applied.province !== null || rentApplied(applied);
  const count =
    outcome.kind === "shown" && outcome.list.countCapped
      ? s("search.countCapped")
      : s("search.count", { count: outcome.kind === "shown" ? outcome.list.count : 0 });

  return (
    <div className="mx-auto w-full max-w-site px-(--layout-gutter) py-6 tablet:py-8">
      <h1 className="font-serif text-xl leading-[1.3] font-normal tracking-[-0.02em] break-words text-ink tablet:text-section">
        {searchTitle(applied.province, applied.wards, rentApplied(applied), s, t)}
      </h1>
      <p className="mt-1 text-meta">
        <Link
          href="/trust-policy"
          className="inline-flex min-h-6 items-center text-link underline underline-offset-2 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {s("search.trustLink")}
        </Link>
      </p>
      <SearchTargetProvider>
        <div className="mt-4 flex flex-col gap-6 tablet:flex-row tablet:items-start">
          <details className={PANEL}>
            <summary className={SUMMARY}>
              {s("search.filters")}
              <ChevronDownIcon size={16} className="shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
            </summary>
            <div className="px-4 pb-4 tablet:p-0">
              <SearchFilterForm provinces={provinces} provinceWards={provinceWards} applied={applied} />
            </div>
          </details>
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            {/* An inverted pair in the address, dropped: a plain paragraph, so the count line stays the one status (spec
                3.7 point 3). */}
            {outcome.rentIgnored ? <p className="text-small text-ink">{s("search.rentIgnored")}</p> : null}
            {outcome.kind === "shown" && filtered ? <SearchChipList applied={applied} s={s} t={t} /> : null}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
              <p role="status" className="text-meta text-ink-muted">
                {count}
              </p>
              <SearchSortForm applied={applied} />
            </div>
            {outcome.kind === "shown" ? (
              <SearchResultsList
                list={outcome.list}
                applied={applied}
                catalog={outcome.catalog}
                totalPages={outcome.totalPages}
                s={s}
                t={t}
              />
            ) : (
              <SearchEmptyNotice filtered={filtered} applied={applied} s={s} t={t} />
            )}
          </div>
        </div>
      </SearchTargetProvider>
    </div>
  );
}
