import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { buttonClass } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import type { ListingDetailTranslate } from "@/features/listing-detail";

import { appliedHomeSearch } from "../lib/home-area-model";
import { LAST_HOME_PAGE, homeRetryHref } from "../lib/home-listings-state";
import { HOME_LISTINGS_ID, type HomeSearch, homeHref, parseHomeSearch } from "../lib/home-search-state";
import { loadHomeCatalog, loadHomeListings } from "../lib/home-search.server";
import { listingCardModel } from "../lib/listing-card-model";
import { SEARCH_PATH, queryTextOf } from "../lib/search-state";
import type { ListingSearchTranslate, PlaceCatalog, PublicListingCard } from "../types";

import { ListingResultCard } from "./listing-result-card";

type SearchParams = Record<string, string | string[] | undefined>;

/** The count line in the prototype's results-toolbar look: 13 px muted over a line rule (spec 2.4). */
const COUNT_LINE = "mb-3 border-b border-line pb-3 text-meta text-ink-muted";

/** "142 tin · Xếp theo: …" or "Hơn 1.000 tin · Xếp theo: …": one line, one element (spec section 5). */
function countLine(s: ListingSearchTranslate, count: number, countCapped: boolean): string {
  const total = countCapped ? s("home.countCapped") : s("home.count", { count });
  return `${total} · ${s("home.order")}`;
}

/**
 * Whether every card can be shown. A card the list check let through but whose values do not make the card's texts
 * would throw while rendering and reach the route's error boundary; the block shows the failure instead (E07S13-D4:
 * every failure is the `failed` state).
 */
function readableCards(
  cards: PublicListingCard[],
  catalog: PlaceCatalog,
  s: ListingSearchTranslate,
  t: ListingDetailTranslate,
): boolean {
  try {
    for (const card of cards) listingCardModel(card, catalog, s, t);
    return true;
  } catch {
    return false;
  }
}

/** The prototype's `.listing-empty` look of the empty, past-end and failed states (marketing-landing home V9-19 spec 2.4). */
const STATE = "py-[26px] text-body text-ink-muted";

/** The search link's look, the search page's trust link: a 24 px target with the focus outline. */
const SEE_ALL =
  "inline-flex min-h-6 items-center text-link underline underline-offset-2 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** "Xem tất cả và lọc tin": the unfiltered search page, without a prefetch (listing-search E07-S8 spec 3.7). */
function SeeAll({ s }: { s: ListingSearchTranslate }) {
  return (
    <Link href={SEARCH_PATH} prefetch={false} className={SEE_ALL}>
      {s("home.seeAll")}
    </Link>
  );
}

function Failed({ s, searchParams }: { s: ListingSearchTranslate; searchParams: SearchParams }) {
  return (
    <div className={STATE}>
      <p>{s("home.failed")}</p>
      {/* A plain anchor without a fragment: a full document request, so the server reads the list again (E07S13-D4). */}
      <a href={homeRetryHref(searchParams)} className={`mt-4 ${buttonClass({ variant: "secondary" })}`}>
        {s("home.retry")}
      </a>
    </div>
  );
}

/** The address of a page of the applied search, with the block's fragment, for a link that may open in a new tab (BR-15). */
function pageHref(applied: HomeSearch, page: number): string {
  return `${homeHref({ ...applied, page })}#${HOME_LISTINGS_ID}`;
}

/**
 * The block's content under its title (listing-search E07-S13 spec E07S13-D2, D4, section 5; E07-S9 spec 3.1, 3.5): it
 * awaits the address, takes the home page's one load of the request (the catalog and the list with the applied search,
 * home-search.server.ts), and shows the cards, the empty or past-end sentence, or the failure. Its links keep the
 * applied search. It never throws, so the home page answers 200 whatever the reads give.
 */
export async function HomeListingsList({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = await searchParams;
  const queryText = queryTextOf(query);
  const state = await loadHomeListings(queryText);
  if (state.kind === "off") return null;
  const s: ListingSearchTranslate = await getTranslations("ListingSearch");

  if (state.kind === "failed") return <Failed s={s} searchParams={query} />;
  if (state.kind === "empty") return <p className={STATE}>{s("home.empty")}</p>;
  // Any state but the failure was decided over a read catalog: the same one of the request, here for the links.
  const catalog = await loadHomeCatalog();
  if (catalog.kind !== "ok") return <Failed s={s} searchParams={query} />;
  const applied = appliedHomeSearch(parseHomeSearch(queryText), catalog.catalog);
  if (state.kind === "past-end") {
    return (
      <div className="mt-4">
        <p className={COUNT_LINE}>{countLine(s, state.count, state.countCapped)}</p>
        <p className={STATE}>{s("home.pastEnd")}</p>
        <Link href={pageHref(applied, 1)} prefetch={false} className={`mt-4 ${buttonClass({ variant: "secondary" })}`}>
          {s("home.firstPage")}
        </Link>
      </div>
    );
  }

  const t: ListingDetailTranslate = await getTranslations("ListingDetail");
  const home = await getTranslations("Home");
  const { page, totalPages, list } = state;
  if (!readableCards(list.cards, catalog.catalog, s, t)) return <Failed s={s} searchParams={query} />;
  return (
    <div className="mt-4">
      <p className={COUNT_LINE}>{countLine(s, list.count, list.countCapped)}</p>
      <ul className="grid grid-cols-1 gap-6 tablet:grid-cols-3 tablet:max-compact:grid-cols-2">
        {list.cards.map((card) => (
          <li key={card.code}>
            <ListingResultCard card={card} catalog={catalog.catalog} headingLevel={3} s={s} t={t} />
          </li>
        ))}
      </ul>
      {totalPages > 1 ? (
        <div className="mt-5">
          <Pagination
            page={page}
            totalPages={totalPages}
            hrefFor={(number) => pageHref(applied, number)}
            label={s("home.pages")}
            summary={s("home.pageSummary", { page, total: totalPages })}
            previousLabel={s("home.previous")}
            nextLabel={s("home.next")}
            inactiveEnds="hidden"
            display="numbered"
            pageLabel={(number) => home("listings.pageLabel", { page: number })}
          />
        </div>
      ) : null}
      {/* One line under the pager with the search link; on page 50 with the cap, the cap line carries it after the
          cap sentence, which keeps its own element (listing-search E07-S8 spec 3.7). */}
      {page === LAST_HOME_PAGE && list.countCapped ? (
        <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-ink-muted">
          <span>{s("home.capNote")}</span>
          <SeeAll s={s} />
        </p>
      ) : (
        <p className="mt-4 text-small">
          <SeeAll s={s} />
        </p>
      )}
    </div>
  );
}
