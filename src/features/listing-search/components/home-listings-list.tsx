import { headers } from "next/headers";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { buttonClass } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { publicEnv } from "@/config/public-env";
import type { ListingDetailTranslate } from "@/features/listing-detail";

import { decideHomeListings } from "../lib/home-listings-flow";
import { LAST_HOME_PAGE, homePageHref, homeRetryHref, parseHomePage } from "../lib/home-listings-state";
import { listingCardModel } from "../lib/listing-card-model";
import { readPublicListings } from "../services/public-listings-api";
import type { ListingSearchTranslate, PublicListingCard } from "../types";

import { ListingResultCard } from "./listing-result-card";

type SearchParams = Record<string, string | string[] | undefined>;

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
function readableCards(cards: PublicListingCard[], t: ListingDetailTranslate, s: ListingSearchTranslate): boolean {
  try {
    for (const card of cards) listingCardModel(card, t, s);
    return true;
  } catch {
    return false;
  }
}

function Failed({ s, searchParams }: { s: ListingSearchTranslate; searchParams: SearchParams }) {
  return (
    <div className="mt-6">
      <p className="text-body text-ink">{s("home.failed")}</p>
      {/* A plain anchor without a fragment: a full document request, so the server reads the list again (E07S13-D4). */}
      <a href={homeRetryHref(searchParams)} className={`mt-4 ${buttonClass({ variant: "secondary" })}`}>
        {s("home.retry")}
      </a>
    </div>
  );
}

/**
 * The block's content under its title (listing-search E07-S13 spec E07S13-D2, D4, section 5): it awaits the address and
 * the request's headers, reads the page once on the server, and shows the cards, the empty or past-end sentence, or the
 * failure. It never throws, so the home page answers 200 whatever the read gives.
 */
export async function HomeListingsList({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = await searchParams;
  const requestHeaders = await headers();
  const state = await decideHomeListings({
    enabled: publicEnv.listingPublicReadEnabled,
    page: parseHomePage(query.page),
    read: (page) => readPublicListings(page, requestHeaders),
  });
  if (state.kind === "off") return null;
  const s: ListingSearchTranslate = await getTranslations("ListingSearch");

  if (state.kind === "failed") return <Failed s={s} searchParams={query} />;
  if (state.kind === "empty") return <p className="mt-6 text-body text-ink">{s("home.empty")}</p>;
  if (state.kind === "past-end") {
    return (
      <div className="mt-6">
        <p className="text-small text-ink-muted">{countLine(s, state.count, state.countCapped)}</p>
        <p className="mt-6 text-body text-ink">{s("home.pastEnd")}</p>
        <Link href={homePageHref(1)} prefetch={false} className={`mt-4 ${buttonClass({ variant: "secondary" })}`}>
          {s("home.firstPage")}
        </Link>
      </div>
    );
  }

  const t: ListingDetailTranslate = await getTranslations("ListingDetail");
  const { page, totalPages, list } = state;
  if (!readableCards(list.cards, t, s)) return <Failed s={s} searchParams={query} />;
  return (
    <div className="mt-6">
      <p className="text-small text-ink-muted">{countLine(s, list.count, list.countCapped)}</p>
      <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {list.cards.map((card) => (
          <li key={card.code}>
            <ListingResultCard card={card} t={t} s={s} />
          </li>
        ))}
      </ul>
      <div className="mt-8">
        <Pagination
          page={page}
          totalPages={totalPages}
          hrefFor={homePageHref}
          label={s("home.pages")}
          summary={s("home.pageSummary", { page, total: totalPages })}
          previousLabel={s("home.previous")}
          nextLabel={s("home.next")}
          inactiveEnds="hidden"
        />
      </div>
      {page === LAST_HOME_PAGE && list.countCapped ? (
        <p className="mt-4 text-small text-ink-muted">{s("home.capNote")}</p>
      ) : null}
    </div>
  );
}
