import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { buttonClass } from "@/components/ui/button";
import type { ListingDetailTranslate } from "@/features/listing-detail";

import { appliedHomeSearch } from "../lib/home-area-model";
import { LAST_HOME_PAGE, homeRetryHref } from "../lib/home-listings-state";
import { type HomeSearch, parseHomeSearch } from "../lib/home-search-state";
import { loadHomeCatalog, loadHomeListings } from "../lib/home-search.server";
import { listingCardModel } from "../lib/listing-card-model";
import { queryTextOf } from "../lib/search-state";
import type { ListingSearchTranslate, PlaceCatalog, PublicListingCard } from "../types";

import { HomeClearForm } from "./home-clear-form";
import { HomePageList } from "./home-page-list";
import { HomeSortForm } from "./home-sort-form";
import { HomeSummaryProvider } from "./home-summary-provider";
import { ListingResultCard } from "./listing-result-card";

type SearchParams = Record<string, string | string[] | undefined>;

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

/** The prototype's `.listing-empty` look of the empty, no-match, past-end and failed states (V9-19 spec 2.4). */
const STATE = "py-[26px] text-body text-ink-muted";

/** The prototype's `.listing-results`: both ends of one row, wrapping with gaps of 8 and 14 px, 12 px above the cards. */
const ROW = "mb-3 flex flex-wrap items-center justify-between gap-x-3.5 gap-y-2";

/** The prototype's `.listing-results-count`: 13 px semibold ink with tabular figures. */
const COUNT = "text-meta font-semibold text-ink tabular-nums";

/** Whether the area or the range has an applied value: "Xóa bộ lọc" shows, and a count of 0 is "no match". */
const filtered = (applied: HomeSearch) => applied.area !== null || applied.range !== null;

/**
 * The results row (listing-search E07-S9 spec 3.4, 6.3; Q-3 rows 3 to 5): "Tìm thấy {n} căn hộ" or "Tìm thấy hơn 1.000
 * căn hộ", with "Xóa bộ lọc" while a filter applies, at one end; "Sắp xếp:" at the other, disabled at 0.
 */
function ResultsRow({ s, applied, count, countCapped }: { s: ListingSearchTranslate; applied: HomeSearch; count: number; countCapped: boolean }) {
  return (
    <div className={ROW}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1.5">
        <p className={COUNT}>{countCapped ? s("home.foundCapped") : s("home.found", { count })}</p>
        <HomeClearForm applied={applied} />
      </div>
      <HomeSortForm applied={applied} disabled={count === 0} />
    </div>
  );
}

/** The failure: its sentence and "Thử lại", no results row (spec 3.4). */
function Failed({ s, searchParams }: { s: ListingSearchTranslate; searchParams: SearchParams }) {
  return (
    <HomeSummaryProvider summary={s("home.statusFailed")}>
      <div className={STATE}>
        <p>{s("home.failed")}</p>
        {/* A plain anchor without a fragment: a full document request, so the server reads the list again (E07S13-D4). */}
        <a href={homeRetryHref(searchParams)} className={`mt-4 ${buttonClass({ variant: "secondary" })}`}>
          {s("home.retry")}
        </a>
      </div>
    </HomeSummaryProvider>
  );
}

/** One state of the block, with the sentence of the hidden status line (spec 3.4, 6.2; E07S9-D15). */
function Shown({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <HomeSummaryProvider summary={summary}>
      <div className="mt-4">{children}</div>
    </HomeSummaryProvider>
  );
}

/**
 * The block's content under its title (listing-search E07-S13 spec E07S13-D2, D4, section 5; E07-S9 spec 3.1, 3.4, 3.5;
 * US-11 AC-3, AC-4, AC-8, BR-15, BR-16; E07S9-D15): it awaits the address, takes the home page's one load of the request
 * (the catalog and the list with the applied search, home-search.server.ts), and shows the cards, the past-end, no-match
 * or empty sentence, or the failure, each with its status sentence. Its links and steps keep the applied search; none
 * leads to the search page. It never throws, so the home page answers 200 whatever the reads give.
 */
export async function HomeListingsList({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = await searchParams;
  const queryText = queryTextOf(query);
  const state = await loadHomeListings(queryText);
  if (state.kind === "off") return null;
  const s: ListingSearchTranslate = await getTranslations("ListingSearch");

  if (state.kind === "failed") return <Failed s={s} searchParams={query} />;
  // Any state but the failure was decided over a read catalog: the same one of the request, here for the applied search.
  const catalog = await loadHomeCatalog();
  if (catalog.kind !== "ok") return <Failed s={s} searchParams={query} />;
  const applied = appliedHomeSearch(parseHomeSearch(queryText), catalog.catalog);

  if (state.kind === "empty") {
    return (
      <Shown summary={s("home.statusNone")}>
        <ResultsRow s={s} applied={applied} count={0} countCapped={false} />
        {filtered(applied) ? (
          <div className={STATE}>
            <p>{s("home.noMatch")}</p>
            <div className="mt-2">
              <HomeClearForm applied={applied} />
            </div>
          </div>
        ) : (
          <p className={STATE}>{s("home.empty")}</p>
        )}
      </Shown>
    );
  }
  if (state.kind === "past-end") {
    return (
      <Shown summary={s("home.statusPastEnd", { count: state.count })}>
        <ResultsRow s={s} applied={applied} count={state.count} countCapped={state.countCapped} />
        <p className={STATE}>{s("home.pastEnd")}</p>
        <div className="mt-4">
          <HomePageList applied={applied} pastEnd />
        </div>
      </Shown>
    );
  }

  const t: ListingDetailTranslate = await getTranslations("ListingDetail");
  const { page, totalPages, list } = state;
  if (!readableCards(list.cards, catalog.catalog, s, t)) return <Failed s={s} searchParams={query} />;
  const summary = list.countCapped
    ? s("home.statusCapped", { page, total: totalPages })
    : s("home.status", { count: list.count, page, total: totalPages });
  return (
    <Shown summary={summary}>
      <ResultsRow s={s} applied={applied} count={list.count} countCapped={list.countCapped} />
      <ul className="grid grid-cols-1 gap-6 tablet:grid-cols-3 tablet:max-compact:grid-cols-2">
        {list.cards.map((card) => (
          <li key={card.code}>
            <ListingResultCard card={card} catalog={catalog.catalog} headingLevel={3} s={s} t={t} />
          </li>
        ))}
      </ul>
      {totalPages > 1 ? (
        <div className="mt-5">
          <HomePageList applied={{ ...applied, page }} totalPages={totalPages} />
        </div>
      ) : null}
      {/* Page 50 of a capped count: the cap sentence, and the advice to narrow while a box has no applied value. */}
      {page === LAST_HOME_PAGE && list.countCapped ? (
        <p className="mt-4 text-small text-ink-muted">
          <span>{s("home.capNote")}</span>
          {applied.area === null || applied.range === null ? (
            <>
              {" "}
              <span>{s("home.capNarrow")}</span>
            </>
          ) : null}
        </p>
      ) : null}
    </Shown>
  );
}
