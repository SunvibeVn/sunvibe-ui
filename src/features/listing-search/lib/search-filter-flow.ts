import { provinceCodeSchema, searchOrderSchema, typedRentSchema, wardCodesSchema } from "../schemas/search-filter.schema";

import { MAX_WARDS, type SearchOrder, searchHref } from "./search-state";

// The steps of the navigation forms (listing-search E07-S8 spec 3.2, 3.6, 6.4; E07S8-D18, P14, P18): the filter form
// and the order form of the search page, and the home form. Each value is checked with its schema; a value that fails
// is dropped and never shown (BR-6 ignores invalid values; BR-12 and E-26 forbid a form error). The target is the
// canonical address of page 1; the navigation is injected (`router.push`, so each search is a history entry).

type NavigationDeps = { navigate: (href: string) => void };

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
 * The filter form and the order form of the search page: the chosen province; its checked wards, only when they are
 * the wards of that province (`wardsProvince`, the province whose wards the form shows: another province chosen drops
 * them); the two rents, each when it is an amount, an inverted pair as typed so that the page says its sentence
 * (listing-search E07-S9 spec 3.7 point 2); the order the form carries; page 1. It returns the form's state, always null.
 */
export function submitSearchFilter(formData: FormData, deps: NavigationDeps): null {
  const province = provinceOf(formData);
  const wards = province !== null && textOf(formData, "wardsProvince") === province ? wardsOf(formData) : [];
  const [rentFrom, rentTo] = [rentOf(formData, "rentFrom"), rentOf(formData, "rentTo")];
  deps.navigate(searchHref({ province, wards, rentFrom, rentTo, order: orderOf(formData), page: 1 }));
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
