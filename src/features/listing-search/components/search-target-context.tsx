"use client";

import { createContext, useContext } from "react";

/**
 * The search the page's two forms build on (listing-search E07-S9 spec 3.7 "Two quick choices"; E07S9-D7, P4; SV-391
 * item 6): whether a search sent from the page waits for its answer, the last one sent while it does, and the step that
 * sends one.
 */
export type SearchTarget = {
  /** A search sent from the page has no answer shown yet. */
  waiting: boolean;
  /** The canonical address last sent, until its answer shows; read in an event, never while rendering. */
  lastSent: () => string | null;
  /** Remembers `href`, then pushes it inside the provider's transition, so the wait lasts until the answer shows. */
  send: (href: string, push: (href: string) => void) => void;
};

/** Outside a provider: never waiting, nothing sent, and a search is only pushed. */
const NO_TARGET: SearchTarget = { waiting: false, lastSent: () => null, send: (href, push) => push(href) };

export const SearchTargetContext = createContext<SearchTarget>(NO_TARGET);

export function useSearchTarget(): SearchTarget {
  return useContext(SearchTargetContext);
}
