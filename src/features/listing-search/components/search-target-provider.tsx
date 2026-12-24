"use client";

import { type ReactNode, useLayoutEffect, useMemo, useRef, useTransition } from "react";

import { nextSentSearch } from "../lib/sent-search-state";

import { type SearchTarget, SearchTargetContext } from "./search-target-context";

/**
 * Gives the search page's two forms the search they build on (listing-search E07-S9 spec 3.7 "Two quick choices";
 * E07S9-D7, P4; SV-391 item 6). Each search a form sends is remembered, then pushed inside one transition, which waits
 * until the answer shows (the router's navigation joins it); two steps that overlap stay one wait. When the wait ends,
 * the search is forgotten, whatever address the answer applies. The address is held in a ref, read in the forms' events
 * only; the end of the wait is applied in a layout effect, in the commit that shows the answer, so no press can fall
 * between the answer and its end.
 */
export function SearchTargetProvider({ children }: { children: ReactNode }) {
  const sent = useRef<string | null>(null);
  const [waiting, startTransition] = useTransition();

  useLayoutEffect(() => {
    sent.current = nextSentSearch(sent.current, { kind: "waiting", waiting });
  }, [waiting]);

  const target = useMemo<SearchTarget>(
    () => ({
      waiting,
      lastSent: () => sent.current,
      send: (href, push) => {
        sent.current = nextSentSearch(sent.current, { kind: "sent", href });
        startTransition(() => push(href));
      },
    }),
    [waiting],
  );

  return <SearchTargetContext value={target}>{children}</SearchTargetContext>;
}
