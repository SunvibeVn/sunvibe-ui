"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";

import { Select } from "@/components/ui/select";

import { submitSearchOrder } from "../lib/search-filter-flow";
import type { AppliedSearch } from "../lib/search-page-flow";
import { type SearchOrder, appliedHref } from "../lib/search-state";
import { orderName } from "../lib/search-text";

import { useSearchTarget } from "./search-target-context";
import { useEarlyChoice } from "./use-early-choice";

const ORDERS: readonly SearchOrder[] = ["latest", "rent-asc", "rent-desc"];

/** The value the form sends for an order: the default order is sent as no order. */
const valueOf = (order: SearchOrder) => (order === "latest" ? "" : order);

const orderOf = (value: string) => ORDERS.find((candidate) => valueOf(candidate) === value) ?? "latest";

/**
 * The order form "Xếp theo" (listing-search E07-S8 spec 3.4 item 5, 6.4; BR-4, US-5 AC-1, US-6 AC-2; E07S8-P14, P18):
 * the three orders with the one in use selected; a change submits the form, which opens page 1 of the same filters in
 * that order by `router.push` (each search a history entry, so Back returns to the previous one). The applied filters,
 * the place and the rents, ride as hidden fields; while a search sent from the page has no answer, its place and rents
 * are taken instead, through the page's search target (listing-search E07-S9 spec 3.7 "Two quick choices"). The form
 * is fully controlled, so React's reset after the action keeps the chosen order. The form stays in place across
 * searches: when the address of the applied values changes, or a wait ends (Back ends it without the order that was
 * sent), it takes the applied order. An order chosen before the page's scripts ran is carried out once, as if chosen
 * then.
 */
export function SearchSortForm({ applied }: { applied: AppliedSearch }) {
  const s = useTranslations("ListingSearch");
  const router = useRouter();
  const target = useSearchTarget();
  const id = useId();
  const address = appliedHref(applied, { page: applied.page });
  const [shownAddress, setShownAddress] = useState(address);
  const [shownWaiting, setShownWaiting] = useState(target.waiting);
  const [order, setOrder] = useState<SearchOrder>(applied.order);
  if (shownAddress !== address || shownWaiting !== target.waiting) {
    setShownAddress(address);
    setShownWaiting(target.waiting);
    if (shownAddress !== address || !target.waiting) setOrder(applied.order);
  }
  const [, formAction] = useActionState(
    (_state: null, formData: FormData) =>
      submitSearchOrder(formData, {
        navigate: (href) => target.send(href, (next) => router.push(next)),
        sent: target.lastSent(),
      }),
    null,
  );
  const form = useEarlyChoice({ sort: valueOf(order) }, ({ sort: chosen }, element) => {
    setOrder(orderOf(chosen));
    // After the commit: the page's provider is hydrated in the same one, and forgets a search sent before its own effect.
    queueMicrotask(() => element.requestSubmit());
  });
  const province = applied.province?.code ?? "";
  return (
    <form
      ref={form}
      autoComplete="off"
      action={formAction}
      onReset={(event) => event.preventDefault()}
      className="flex w-full items-center gap-2 sm:w-auto"
    >
      <input type="hidden" name="province" value={province} />
      <input type="hidden" name="wardsProvince" value={province} />
      {applied.wards.map((ward) => (
        <input key={ward.code} type="hidden" name="ward" value={ward.code} />
      ))}
      {/* The applied rents, with or without a place, so a sort keeps them (listing-search E07-S9 spec 3.7). */}
      {applied.rentFrom !== null ? <input type="hidden" name="rentFrom" value={String(applied.rentFrom)} /> : null}
      {applied.rentTo !== null ? <input type="hidden" name="rentTo" value={String(applied.rentTo)} /> : null}
      <label htmlFor={id} className="shrink-0 text-meta text-ink-muted">
        {s("search.sort")}
      </label>
      <div className="min-w-0 flex-1 sm:w-60 sm:flex-none">
        <Select
          id={id}
          name="sort"
          value={valueOf(order)}
          onChange={(event) => {
            // A choice that hydrated the form has been carried out already.
            if (event.target.value === valueOf(order)) return;
            setOrder(orderOf(event.target.value));
            event.currentTarget.form?.requestSubmit();
          }}
        >
          {ORDERS.map((candidate) => (
            <option key={candidate} value={valueOf(candidate)}>
              {orderName(candidate, s)}
            </option>
          ))}
        </Select>
      </div>
    </form>
  );
}
