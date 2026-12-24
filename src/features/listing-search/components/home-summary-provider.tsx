"use client";

import { type ReactNode, useLayoutEffect } from "react";

import { useHomeSearch } from "./home-search-context";

/**
 * Gives the home page's provider the status sentence of the list on the screen (listing-search E07-S9 spec 3.4, 6.1;
 * E07S9-D15), which the block's panel says in its hidden status line. It renders its children and no element of its own;
 * without the provider it does nothing else. The sentence is handed on in the commit that shows the list, before paint,
 * so the status line never says the sentence of the list before it.
 */
export function HomeSummaryProvider({ summary, children }: { summary: string; children: ReactNode }) {
  const { showSummary } = useHomeSearch();
  useLayoutEffect(() => {
    showSummary(summary);
  }, [showSummary, summary]);
  return children;
}
