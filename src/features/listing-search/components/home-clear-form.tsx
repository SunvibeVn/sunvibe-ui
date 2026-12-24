"use client";

import { useTranslations } from "next-intl";

import type { HomeSearch } from "../lib/home-search-state";

import { useHomeSearch } from "./home-search-context";

/** The prototype's `.listing-results-reset`: 12 px, underlined, muted, ink on hover; a 24 px target. */
const CLEAR =
  "inline-flex min-h-6 cursor-pointer items-center bg-transparent py-[3px] text-caption text-ink-muted underline underline-offset-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/**
 * "Xóa bộ lọc" of the home block (listing-search E07-S9 spec 3.3, 3.4, 6.3; Q-3 row 3; E07S9-D10): only while an area
 * or a range is applied; it opens `/` in place and empties both boxes at once. Its step runs in the submit event itself,
 * not in a form action, whose state updates would show only with the answer (E07S9-P4).
 */
export function HomeClearForm({ applied }: { applied: HomeSearch }) {
  const s = useTranslations("ListingSearch");
  const { clear } = useHomeSearch();
  if (applied.area === null && applied.range === null) return null;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        clear(applied);
      }}
      className="inline-flex"
    >
      <button type="submit" className={CLEAR}>
        {s("home.clear")}
      </button>
    </form>
  );
}
