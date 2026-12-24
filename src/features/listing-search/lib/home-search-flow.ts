import { homeAreaSchema, homeOrderSchema, homeRangeSchema } from "../schemas/home-search.schema";

import { type HomeArea, type HomeRange, type HomeSearch, homeHref, parseHomeSearch } from "./home-search-state";
import type { SearchOrder } from "./search-state";

// The five steps of the home page (listing-search E07-S9 spec 3.3; BR-15, BR-20; E07S9-D7, D10, P4): each builds the
// address of `/` it opens, without a fragment, and navigates once; the navigation and the last sent search are
// injected (the provider pushes in place, one history entry a step). A value that fails its schema is left out (BR-6).

export type HomeStepDeps = {
  /** The search applied on the screen. */
  applied: HomeSearch;
  /** The address of the step that waits for its answer, else null. */
  sent: string | null;
  navigate: (href: string) => void;
};

/** One text value of the form, or null when the field is absent or holds a file. */
function textOf(formData: FormData, name: string): string | null {
  const value = formData.get(name);
  return typeof value === "string" ? value : null;
}

/** The search in use: the one a waiting step sent, else the applied one (spec 3.3 "Two quick steps"). */
function searchInUse({ applied, sent }: HomeStepDeps): { area: HomeArea | null; range: HomeRange | null; order: SearchOrder } {
  if (sent === null) return applied;
  const query = sent.indexOf("?");
  const { areas, range, order } = parseHomeSearch(query === -1 ? "" : sent.slice(query + 1));
  return { area: areas[0] ?? null, range, order };
}

/** "Tìm kiếm": the two boxes' values, the order in use, page 1. */
export function searchHome(formData: FormData, deps: HomeStepDeps): void {
  const area = homeAreaSchema.safeParse(textOf(formData, "area"));
  const range = homeRangeSchema.safeParse(textOf(formData, "range"));
  deps.navigate(
    homeHref({ area: area.success ? area.data : null, range: range.success ? range.data : null, order: searchInUse(deps).order, page: 1 }),
  );
}

/**
 * "Sắp xếp:": the area and range in use, the order chosen ("Mới nhất" for any other value), page 1. While a step waits
 * no order can be chosen; one chosen before the page's scripts ran can still follow a "Tìm kiếm" pressed as early.
 */
export function sortHome(formData: FormData, deps: HomeStepDeps): void {
  const order = homeOrderSchema.safeParse(textOf(formData, "sort"));
  const { area, range } = searchInUse(deps);
  deps.navigate(homeHref({ area, range, order: order.success ? order.data : "latest", page: 1 }));
}

/** "Xóa bộ lọc": the home page alone. */
export function clearHome(deps: HomeStepDeps): void {
  deps.navigate("/");
}

/** A page button, and "Về trang đầu" (page 1): the applied search at that page. */
export function openHomePage(page: number, deps: HomeStepDeps): void {
  deps.navigate(homeHref({ ...deps.applied, page }));
}
