"use client";

import { createContext, useContext } from "react";

import type { HomeChoice, HomeSearch } from "../lib/home-search-state";

/**
 * The home page's search in place (listing-search E07-S9 spec 3.2 to 3.4; E07S9-D7, D10, D11, P5, P7): whether a step
 * waits for its answer, the status sentence of the list on the screen, the pending choice of the form's boxes, and the
 * five steps ("Tìm kiếm", "Sắp xếp:", a page button and "Về trang đầu", "Xóa bộ lọc"), each over the applied search its
 * part shows.
 */
export type HomeSearchSteps = {
  waiting: boolean;
  summary: string;
  showSummary: (summary: string) => void;
  choice: HomeChoice | null;
  choose: (choice: HomeChoice | null) => void;
  search: (formData: FormData, applied: HomeSearch) => void;
  sort: (formData: FormData, applied: HomeSearch) => void;
  clear: (applied: HomeSearch) => void;
  toPage: (page: number, applied: HomeSearch) => void;
};

const nothing = () => {};

/** Outside a provider: nothing waits, no summary, no choice, and the steps do nothing (spec 6.1). */
const NO_STEPS: HomeSearchSteps = {
  waiting: false,
  summary: "",
  showSummary: nothing,
  choice: null,
  choose: nothing,
  search: nothing,
  sort: nothing,
  clear: nothing,
  toPage: nothing,
};

export const HomeSearchContext = createContext<HomeSearchSteps>(NO_STEPS);

export function useHomeSearch(): HomeSearchSteps {
  return useContext(HomeSearchContext);
}
