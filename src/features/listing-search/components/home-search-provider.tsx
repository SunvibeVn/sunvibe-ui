"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";

import { type HomeStepDeps, clearHome, openHomePage, searchHome, sortHome } from "../lib/home-search-flow";
import { HOME_LISTINGS_ID, HOME_SORT_ID, type HomeChoice, type HomeSearch, boxesKey } from "../lib/home-search-state";
import { nextSentSearch } from "../lib/sent-search-state";

import { HomeSearchContext, type HomeSearchSteps } from "./home-search-context";

/** The home block, found by its id (E07S9-P7: the section is a Server Component). */
function listSection(): HTMLElement | null {
  return document.getElementById(HOME_LISTINGS_ID);
}

/**
 * At the press of a step that moves to the list: the section gets the focus without a jump of its own, then is scrolled
 * to its start, smoothly, at once for a visitor who asks for reduced motion (spec 3.3).
 */
function moveToList() {
  const section = listSection();
  if (section === null) return;
  section.focus({ preventScroll: true });
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  section.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block: "start" });
}

/**
 * After a sort, once its answer shows and the focus is on nothing (the select left with the list while it waited): the
 * enabled "Sắp xếp:" of the new list, else the list section (a failure, or no match). Never a scroll.
 */
function focusAfterSort() {
  const focused = document.activeElement;
  if (focused !== null && focused !== document.body) return;
  const select = document.getElementById(HOME_SORT_ID);
  const target = select instanceof HTMLSelectElement && !select.disabled ? select : listSection();
  target?.focus({ preventScroll: true });
}

/**
 * The root of the home page (listing-search E07-S9 spec 3.2, 3.3, 6.1; E07S9-D7, D10, D11, P4, P5, P7): it gives its
 * sections the five steps and renders no element of its own. Every step is one `router.push` without Next's scroll,
 * inside one transition, which waits until the answer shows; two steps that overlap stay one wait. The address a step
 * sent is kept until then, so "Tìm kiếm" pressed meanwhile takes its order; once the answer shows, the next step starts
 * from the applied search of the screen. The pending choice of the boxes lives here, so "Xóa bộ lọc" empties them at
 * once; the summary is the status sentence of the list on the screen.
 */
export function HomeSearchProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [waiting, startTransition] = useTransition();
  const sent = useRef<string | null>(null);
  /** A sort waits for its answer, which gives the focus back to its select. */
  const sorted = useRef(false);
  const [choice, choose] = useState<HomeChoice | null>(null);
  const [summary, showSummary] = useState("");

  // In the commit that shows the answer, so no press falls between the answer and the end of its search.
  useLayoutEffect(() => {
    sent.current = nextSentSearch(sent.current, { kind: "waiting", waiting });
    if (waiting || !sorted.current) return;
    sorted.current = false;
    focusAfterSort();
  }, [waiting]);

  const steps = useMemo<HomeSearchSteps>(() => {
    const depsOf = (applied: HomeSearch): HomeStepDeps => ({
      applied,
      sent: sent.current,
      navigate: (href) => {
        sent.current = nextSentSearch(sent.current, { kind: "sent", href });
        startTransition(() => router.push(href, { scroll: false }));
      },
    });
    return {
      waiting,
      summary,
      showSummary,
      choice,
      choose,
      search: (formData, applied) => {
        moveToList();
        searchHome(formData, depsOf(applied));
      },
      sort: (formData, applied) => {
        sorted.current = true;
        sortHome(formData, depsOf(applied));
      },
      clear: (applied) => {
        choose({ area: "", range: "", madeOn: boxesKey(applied) });
        moveToList();
        clearHome(depsOf(applied));
      },
      toPage: (page, applied) => {
        moveToList();
        openHomePage(page, depsOf(applied));
      },
    };
  }, [waiting, summary, choice, router]);

  return <HomeSearchContext value={steps}>{children}</HomeSearchContext>;
}
