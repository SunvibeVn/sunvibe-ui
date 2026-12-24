"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { HOME_SORT_ID, type HomeSearch } from "../lib/home-search-state";
import type { SearchOrder } from "../lib/search-state";

import { useHomeSearch } from "./home-search-context";
import { useEarlyChoice } from "./use-early-choice";

const ORDERS: readonly SearchOrder[] = ["latest", "rent-asc", "rent-desc"];

/** The value the form sends for an order: "Mới nhất", the default order, is sent as no order. */
const valueOf = (order: SearchOrder) => (order === "latest" ? "" : order);

const orderOf = (value: string) => ORDERS.find((candidate) => valueOf(candidate) === value) ?? "latest";

/** The prototype's `.listing-sort-select`: 36 px high, 16 px text, 13 px from 760 px; a native arrow. */
const SELECT =
  "min-h-9 max-w-full min-w-0 cursor-pointer rounded-base border border-line-strong bg-surface py-1 pr-6 pl-2 text-body text-ink tablet:text-meta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled-surface disabled:text-disabled-ink";

/**
 * "Sắp xếp:" of the home block's results row (listing-search E07-S9 spec 3.3, 3.4, 6.3; BR-4; Q-3 row 5; E07S9-D10, P7):
 * "Mới nhất", "Giá thấp đến cao", "Giá cao đến thấp", the order in use selected, disabled at 0. A change sorts in place
 * at once: the applied area and range, the new order, page 1. The select has a fixed id, so the focus can come back to
 * it when the new list shows.
 *
 * An order chosen before the page's scripts ran is carried out once, as if chosen then. Without that it is lost: hydrating
 * the list renders this select again with the applied order, because the status sentence changes the page's context.
 */
export function HomeSortForm({ applied, disabled }: { applied: HomeSearch; disabled: boolean }) {
  const s = useTranslations("ListingSearch");
  const { sort, waiting } = useHomeSearch();
  const [shownOrder, setShownOrder] = useState<SearchOrder>(applied.order);
  const [shownWaiting, setShownWaiting] = useState(waiting);
  const [order, setOrder] = useState<SearchOrder>(applied.order);
  if (shownOrder !== applied.order || shownWaiting !== waiting) {
    setShownOrder(applied.order);
    setShownWaiting(waiting);
    // Another applied order, or the end of a wait: Back ends it without the order that was sent.
    if (shownOrder !== applied.order || !waiting) setOrder(applied.order);
  }
  const form = useEarlyChoice({ sort: valueOf(order) }, ({ sort: chosen }, element) => {
    setOrder(orderOf(chosen));
    // At once, while the box still holds the choice: the answer of an early "Tìm kiếm" may show next, and resets the box.
    // The page's provider is hydrated before this list, so it knows that search and keeps this one.
    element.requestSubmit();
  });
  const names: Record<SearchOrder, string> = {
    latest: s("home.sortLatest"),
    "rent-asc": s("home.sortRentAsc"),
    "rent-desc": s("home.sortRentDesc"),
  };
  return (
    <form
      ref={form}
      autoComplete="off"
      action={(formData) => sort(formData, applied)}
      onReset={(event) => event.preventDefault()}
      className="inline-flex min-w-0 items-center gap-[7px]"
    >
      <label htmlFor={HOME_SORT_ID} className="shrink-0 text-caption text-ink-muted">
        {s("home.sort")}
      </label>
      <select
        id={HOME_SORT_ID}
        name="sort"
        value={valueOf(order)}
        disabled={disabled}
        onChange={(event) => {
          // A choice that hydrated the form has been carried out already.
          if (event.target.value === valueOf(order)) return;
          setOrder(orderOf(event.target.value));
          event.currentTarget.form?.requestSubmit();
        }}
        className={SELECT}
      >
        {ORDERS.map((candidate) => (
          <option key={candidate} value={valueOf(candidate)}>
            {names[candidate]}
          </option>
        ))}
      </select>
    </form>
  );
}
