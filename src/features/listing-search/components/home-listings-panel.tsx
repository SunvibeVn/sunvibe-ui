"use client";

import type { ReactNode } from "react";

import { useHomeSearch } from "./home-search-context";

/** The prototype's `.listing-empty` look, as the block's other sentences (marketing-landing home V9-19 spec 2.4). */
const STATE = "py-[26px] text-body text-ink-muted";

/**
 * The home block's place under its title and trust link (listing-search E07-S9 spec 3.3, 3.4, 6.1; US-11 AC-5, BR-16;
 * E07S9-D15): while a step waits, the loading sentence and nothing of the list for anyone; else the list. The list stays
 * mounted, so the step's transition waits until its whole answer can show, and keeps its room, out of sight, out of the
 * tab order and away from a screen reader, with the loading sentence laid over its start: the page does not get shorter,
 * so the browser never moves its scroll position (a sort moves nothing, spec 3.3). One hidden status line says the
 * outcome of the list on the screen (the sentence its summary provider gives) and nothing while a step waits. Without the
 * page's provider nothing waits and no sentence is known: the list and an empty status line.
 */
export function HomeListingsPanel({ loading, children }: { loading: string; children: ReactNode }) {
  const { waiting, summary } = useHomeSearch();
  return (
    <>
      <p role="status" className="sr-only">
        {waiting ? "" : summary}
      </p>
      <div className="relative">
        {waiting ? <p className={`absolute inset-x-0 top-0 ${STATE}`}>{loading}</p> : null}
        <div inert={waiting} aria-hidden={waiting || undefined} className={waiting ? "invisible" : undefined}>
          {children}
        </div>
      </div>
    </>
  );
}
