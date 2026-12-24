import { provinceCodeSchema, searchOrderSchema, typedRentSchema, wardCodesSchema } from "../schemas/search-filter.schema";

import { MAX_WARDS, type RawSearchQuery, type SearchOrder, parseSearchQuery, searchHref } from "./search-state";

// The steps of the navigation forms (listing-search E07-S8 spec 3.2, 3.6, 6.4; E07S8-D18, P14, P18): the filter form
// and the order form of the search page, and the home form. Each value is checked with its schema; a value that fails
// is dropped and never shown (BR-6 ignores invalid values; BR-12 and E-26 forbid a form error). The target is the
// canonical address of page 1; the navigation is injected (`router.push`, so each search is a history entry).

type NavigationDeps = { navigate: (href: string) => void };

/**
 * The search page's forms also get the last search sent from the page while its answer has not shown (`sent`, its
 * canonical address), and build on it (listing-search E07-S9 spec 3.7 "Two quick choices"; E07S9-D7, P4).
 */
type SearchNavigation = { navigate: (href: string) => void; sent: string | null };

/** The values of a search sent from the page, read back from its canonical address. */
function sentValues(sent: string): RawSearchQuery {
  const query = sent.indexOf("?");
  return parseSearchQuery(query === -1 ? "" : sent.slice(query + 1));
}

/** One text value of the form, or null when the field is absent or holds a file. */
function textOf(formData: FormData, name: string): string | null {
  const value = formData.get(name);
  return typeof value === "string" ? value : null;
}

/** The province, when it is a code; else none. */
function provinceOf(formData: FormData): string | null {
  const parsed = provinceCodeSchema.safeParse(textOf(formData, "province"));
  return parsed.success ? parsed.data : null;
}

/** The ward values that are codes, each once, the first 10 (BR-6, E-13); a value outside the pattern is dropped. */
function wardsOf(formData: FormData): string[] {
  const codes: string[] = [];
  for (const value of formData.getAll("ward")) {
    if (typeof value !== "string" || codes.includes(value)) continue;
    if (!wardCodesSchema.element.safeParse(value).success) continue;
    if (codes.length === MAX_WARDS) break;
    codes.push(value);
  }
  return wardCodesSchema.parse(codes);
}

/** The order the form carries; any other value is the default order. */
function orderOf(formData: FormData): SearchOrder {
  const parsed = searchOrderSchema.safeParse(textOf(formData, "sort"));
  return parsed.success ? parsed.data : "latest";
}

/** A typed rent of the form, when the text is an amount (0 included); else none, left out of the address. */
function rentOf(formData: FormData, name: "rentFrom" | "rentTo"): number | null {
  const parsed = typedRentSchema.safeParse(textOf(formData, name));
  return parsed.success ? parsed.data : null;
}

/**
 * The place and rents of the form: the chosen province; its checked wards, only when they are the wards of that
 * province (`wardsProvince`, the province whose wards the form shows: another province chosen drops them); the two
 * rents, each when it is an amount, an inverted pair as typed so that the page says its sentence (listing-search E07-S9
 * spec 3.7 point 2).
 */
function filtersOf(formData: FormData) {
  const province = provinceOf(formData);
  const wards = province !== null && textOf(formData, "wardsProvince") === province ? wardsOf(formData) : [];
  return { province, wards, rentFrom: rentOf(formData, "rentFrom"), rentTo: rentOf(formData, "rentTo") };
}

/**
 * The filter form of the search page: the form's place and rents (`filtersOf`); the order of the search sent from the
 * page while its answer has not shown, else the order the form carries; page 1. It returns the form's state, always
 * null.
 */
export function submitSearchFilter(formData: FormData, deps: SearchNavigation): null {
  const order = deps.sent === null ? orderOf(formData) : sentValues(deps.sent).order;
  deps.navigate(searchHref({ ...filtersOf(formData), order, page: 1 }));
  return null;
}

/**
 * The order form of the search page: the place and rents of the search sent from the page while its answer has not
 * shown, else the applied ones the form carries (never a typed rent that was not applied, spec 3.7); the form's order;
 * page 1. It returns the form's state, always null.
 */
export function submitSearchOrder(formData: FormData, deps: SearchNavigation): null {
  const sent = deps.sent === null ? null : sentValues(deps.sent);
  const filters =
    sent === null
      ? filtersOf(formData)
      : { province: sent.provinces[0] ?? null, wards: sent.wards, rentFrom: sent.rentFrom, rentTo: sent.rentTo };
  deps.navigate(searchHref({ ...filters, order: orderOf(formData), page: 1 }));
  return null;
}

/**
 * The home form (spec 3.6): the province and its ward, the province only, or nothing (`/rentals/long-term`), in the
 * default order at page 1. A ward without a province is dropped. It returns the form's state, always null.
 */
export function submitHomeSearch(formData: FormData, deps: NavigationDeps): null {
  const province = provinceOf(formData);
  const wards = province === null ? [] : wardsOf(formData).slice(0, 1);
  deps.navigate(searchHref({ province, wards }));
  return null;
}
