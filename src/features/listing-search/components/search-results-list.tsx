import { Pagination } from "@/components/ui/pagination";
import type { ListingDetailTranslate } from "@/features/listing-detail";

import type { AppliedSearch } from "../lib/search-page-flow";
import { LAST_SEARCH_PAGE, appliedHref } from "../lib/search-state";
import type { ListingSearchTranslate, PlaceCatalog, PublicListingList } from "../types";

import { ListingResultCard } from "./listing-result-card";

/**
 * The cards of one search page and its pager (listing-search E07-S8 spec 3.4 items 6 to 8; BR-5, BR-7): the card of
 * both lists (E07-S9 spec 3.8), its title an `h2` under the page's `h1`, its place from the catalog the page read, one
 * column on phones; the numbered pager when there is more than one page, without inactive ends and without prefetch,
 * each link the canonical address of the same search; on page 50 of a capped count the cap sentence, and no "Trang
 * sau" (page 50 is the last page). No structured data (ADR-012 decision 1).
 */
export function SearchResultsList({
  list,
  applied,
  catalog,
  totalPages,
  s,
  t,
}: {
  list: PublicListingList;
  applied: AppliedSearch;
  catalog: PlaceCatalog;
  totalPages: number;
  s: ListingSearchTranslate;
  t: ListingDetailTranslate;
}) {
  const { page } = applied;
  return (
    <div>
      <ul className="grid grid-cols-1 gap-6 compact:grid-cols-2 xl:grid-cols-3">
        {list.cards.map((card) => (
          <li key={card.code}>
            <ListingResultCard card={card} catalog={catalog} headingLevel={2} s={s} t={t} />
          </li>
        ))}
      </ul>
      {totalPages > 1 ? (
        <div className="mt-5">
          <Pagination
            page={page}
            totalPages={totalPages}
            hrefFor={(number) => appliedHref(applied, { page: number })}
            label={s("search.pages")}
            summary={s("search.pageSummary", { page, total: totalPages })}
            previousLabel={s("search.previous")}
            nextLabel={s("search.next")}
            inactiveEnds="hidden"
            display="numbered"
            pageLabel={(number) => s("search.pageLabel", { page: number })}
          />
        </div>
      ) : null}
      {page === LAST_SEARCH_PAGE && list.countCapped ? (
        <p className="mt-4 text-small text-ink-muted">{s("search.capNote")}</p>
      ) : null}
    </div>
  );
}
