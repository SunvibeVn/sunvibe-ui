"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

import { buttonClass } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";

import { HOME_LISTINGS_ID, type HomeSearch, homeHref } from "../lib/home-search-state";

import { useHomeSearch } from "./home-search-context";

/** The address of a page of the applied search, with the block's fragment, for a new tab or no JavaScript (BR-15). */
function pageHref(applied: HomeSearch, page: number): string {
  return `${homeHref({ ...applied, page })}#${HOME_LISTINGS_ID}`;
}

/**
 * The pager of the home block, or its "Về trang đầu" past the end (listing-search E07-S9 spec 3.1, 3.3, 3.4, 6.1; BR-15;
 * E07S9-D10): links to the applied search at a page, with the fragment; a plain click moves in place instead (the
 * step of the provider), a click with a modifier key or the middle button opens the link as any link does. The pager
 * shows only with more than one page; its numbers are named "Trang {page}". It builds the addresses and the names
 * itself: a Server Component cannot hand it a function.
 */
export function HomePageList(props: { applied: HomeSearch; totalPages: number } | { applied: HomeSearch; pastEnd: true }) {
  const s = useTranslations("ListingSearch");
  const { toPage } = useHomeSearch();
  const { applied } = props;

  if ("pastEnd" in props) {
    return (
      <Link
        href={pageHref(applied, 1)}
        prefetch={false}
        onNavigate={(event) => {
          event.preventDefault();
          toPage(1, applied);
        }}
        className={buttonClass({ variant: "secondary" })}
      >
        {s("home.firstPage")}
      </Link>
    );
  }
  const { totalPages } = props;
  if (totalPages < 2) return null;
  return (
    <Pagination
      page={applied.page}
      totalPages={totalPages}
      hrefFor={(page) => pageHref(applied, page)}
      label={s("home.pages")}
      summary={s("home.pageSummary", { page: applied.page, total: totalPages })}
      previousLabel={s("home.previous")}
      nextLabel={s("home.next")}
      inactiveEnds="hidden"
      display="numbered"
      pageLabel={(page) => s("search.pageLabel", { page })}
      onNavigate={(page) => toPage(page, applied)}
    />
  );
}
