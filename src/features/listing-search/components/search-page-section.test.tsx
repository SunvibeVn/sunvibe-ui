import { readFileSync } from "node:fs";
import path from "node:path";

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { compile } from "tailwindcss";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The edges are replaced: the server translator (the vi messages) and the router of the two client forms.
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const { default: messages } = await import("@/i18n/messages/vi.json");
  return {
    getTranslations: async (namespace: "ListingSearch") => createTranslator({ locale: "vi", messages, namespace }),
  };
});
const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import messages from "@/i18n/messages/vi.json";

import { cards, listOf } from "../lib/public-listing-card.test-support";
import type { AppliedSearch, SearchPageOutcome } from "../lib/search-page-flow";
import { DA_NANG, HAI_CHAU, HA_NOI, HOA_VANG, SON_TRA, appliedOf } from "../lib/search-place.test-support";
import type { PublicListingList } from "../types";

import { SearchFilterForm } from "./search-filter-form";
import { SearchPageSection } from "./search-page-section";
import { SearchSortForm } from "./search-sort-form";
import { SearchTargetProvider } from "./search-target-provider";

/** The two client forms and their provider, as the route hands them in from the feature's client entry. */
const FORMS = { Filter: SearchFilterForm, Sort: SearchSortForm, Target: SearchTargetProvider };

// The body of the search page (listing-search E07-S8 spec 3.4; BR-4, BR-5, BR-8, BR-9; E07S8-D12, D13; S8-AC-12): in
// order the title, the trust link, the filter panel, the chips when a filter applies, the count line with the order
// form in every state that has a list answer, then the cards and the pager or the empty sentence. Nothing else: no
// map, contact, booking or featured block.
type Settled = Extract<SearchPageOutcome, { kind: "empty" | "shown" }>;

const TRUST_LINK = "43space kiểm tra những gì?";
const EMPTY = "Không có tin nào khớp bộ lọc của bạn.";
const EMPTY_ALL = "Hiện chưa có tin cho thuê nào trên 43space.";
const WARDS = [HOA_VANG, SON_TRA, HAI_CHAU];

function shown(applied: AppliedSearch, list: PublicListingList = listOf(cards(20), { count: 57, hasNext: true }), totalPages = 3): Settled {
  return {
    kind: "shown",
    applied,
    rentIgnored: false,
    provinces: [DA_NANG, HA_NOI],
    provinceWards: applied.province ? WARDS : [],
    catalog: { provinces: [DA_NANG, HA_NOI], wardsByProvince: new Map([["48", WARDS]]) },
    list,
    totalPages,
  };
}

function empty(applied: AppliedSearch): Settled {
  return { kind: "empty", applied, rentIgnored: false, provinces: [DA_NANG, HA_NOI], provinceWards: applied.province ? WARDS : [] };
}

/** The page body of one search, as the route renders it; given to `rerender`, the next search in the same page. */
async function nodeOf(outcome: Settled): Promise<ReactNode> {
  const element = await SearchPageSection({ outcome, forms: FORMS });
  return (
    <NextIntlClientProvider locale="vi" messages={messages} timeZone="Asia/Ho_Chi_Minh">
      {element}
    </NextIntlClientProvider>
  );
}

async function show(outcome: Settled) {
  return render(await nodeOf(outcome));
}

/** The element whose own text is `text`, checked to hold that text and nothing more. */
function exact(text: string): HTMLElement {
  const element = screen.getByText(text);
  expect(element.textContent?.trim(), text).toBe(text);
  return element;
}

function inOrder(...nodes: Node[]): boolean {
  return nodes.every((node, index) => index === 0 || Boolean(nodes[index - 1].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING));
}

function orderSelect(): HTMLSelectElement {
  return screen.getByRole("combobox", { name: "Xếp theo" }) as HTMLSelectElement;
}

function provinceSelect(): HTMLSelectElement {
  return screen.getByRole("combobox", { name: "Tỉnh/thành" }) as HTMLSelectElement;
}

/** The label texts of the checked ward boxes, in document order. */
function checkedNames(): string[] {
  const boxes = screen.queryAllByRole("checkbox") as HTMLInputElement[];
  return boxes.filter((box) => box.checked).map((box) => box.closest("label")?.textContent?.trim() ?? "");
}

/** The CSS Tailwind writes for `classes` with the app's globals.css, from its utilities layer on. */
async function utilitiesOf(classes: string): Promise<string> {
  const tailwindIndex = readFileSync(path.resolve("node_modules/tailwindcss/index.css"), "utf8");
  const compiler = await compile(readFileSync(path.resolve("src/app/globals.css"), "utf8"), {
    base: "/",
    loadStylesheet: async (id, base) => {
      if (id !== "tailwindcss") throw new Error(`unexpected stylesheet ${id}`);
      return { path: "node_modules/tailwindcss/index.css", base, content: tailwindIndex };
    },
  });
  const output = compiler.build(classes.split(/\s+/).filter(Boolean));
  const start = output.indexOf("@layer utilities {");
  return start < 0 ? "" : output.slice(start);
}

/** For each `display: none` of a nested CSS text, the at-rules and selectors that hold it, outermost first. */
function hidingContexts(cssText: string): string[][] {
  const contexts: string[][] = [];
  const stack: string[] = [];
  let text = "";
  const declarationEnds = () => {
    if (text.trim().replace(/\s+/g, " ") === "display: none") contexts.push([...stack]);
    text = "";
  };
  for (const char of cssText) {
    if (char === "{") {
      stack.push(text.trim());
      text = "";
    } else if (char === "}") {
      declarationEnds();
      stack.pop();
    } else if (char === ";") {
      declarationEnds();
    } else {
      text += char;
    }
  }
  return contexts;
}

describe("SearchPageSection", () => {
  beforeEach(() => {
    router.push.mockReset();
    router.replace.mockReset();
  });

  it("searchPageSection_shown_partsInOrder", async () => {
    const { container } = await show(shown(appliedOf({ province: DA_NANG, wards: [HAI_CHAU], order: "rent-asc", page: 2 })));

    const heading = screen.getByRole("heading", { level: 1 });
    const trust = screen.getByRole("link", { name: TRUST_LINK });
    const panel = container.querySelector("details") as HTMLElement;
    const chips = screen.getByRole("list", { name: "Bộ lọc đang áp" });
    const count = exact("57 tin");
    const order = orderSelect();
    const grid = Array.from(container.querySelectorAll("ul")).find((list) => list.querySelectorAll(":scope > li").length === 20);
    const pager = screen.getByRole("navigation", { name: "Các trang kết quả tìm kiếm" });
    expect(grid).toBeTruthy();
    expect(inOrder(heading, trust, panel, chips, count, order, grid as Node, pager)).toBe(true);
    expect(order.selectedOptions[0]?.textContent).toBe("Giá thấp đến cao");
    expect(screen.queryByText(EMPTY)).toBeNull();
    expect(screen.queryByText(EMPTY_ALL)).toBeNull();
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    // From `tablet` the panel is the left column and the results the right one; one column of cards on phones.
    expect(panel.parentElement?.className).toContain("tablet:flex-row");
    expect(grid?.className).toContain("grid-cols-1");
  });

  it("searchPageSection_titleAndTrustLink", async () => {
    const cases: [AppliedSearch, string][] = [
      [appliedOf(), "Tin cho thuê"],
      [appliedOf({ province: DA_NANG }), "Tin cho thuê tại Đà Nẵng"],
      [appliedOf({ province: DA_NANG, wards: [HAI_CHAU] }), "Tin cho thuê tại Phường Hải Châu, Đà Nẵng"],
      [appliedOf({ province: DA_NANG, wards: [HAI_CHAU, SON_TRA] }), "Tin cho thuê"],
      // listing-search E07-S9 spec 3.7 point 5: with a rent the main title.
      [appliedOf({ province: DA_NANG, wards: [HAI_CHAU], rentFrom: 5_000_000 }), "Tin cho thuê"],
    ];
    for (const [applied, title] of cases) {
      const { unmount } = await show(shown(applied));
      const heading = screen.getByRole("heading", { level: 1 });
      expect(heading.textContent?.trim()).toBe(title);
      const trust = screen.getByRole("link", { name: TRUST_LINK });
      expect(trust.getAttribute("href")).toBe("/trust-policy");
      expect(heading.nextElementSibling?.contains(trust)).toBe(true);
      expect(trust.className).toContain("text-link");
      expect(trust.className).toContain("underline");
      unmount();
    }
  });

  it("searchPageSection_countLine_bothForms", async () => {
    const first = await show(shown(appliedOf(), listOf(cards(20), { count: 142, hasNext: true }), 8));
    const count = exact("142 tin");
    expect(count.tagName).toBe("P");
    // The count and the order form share one line.
    expect(count.parentElement?.contains(orderSelect())).toBe(true);
    first.unmount();

    const capped = await show(shown(appliedOf(), listOf(cards(20), { count: 1000, countCapped: true, hasNext: true }), 50));
    exact("Hơn 1.000 tin");
    capped.unmount();

    await show(shown(appliedOf(), listOf(cards(3), { count: 1000 }), 50));
    exact("1.000 tin");
  });

  it("searchPageSection_emptyFiltered_countZeroOrderInUse", async () => {
    const { container } = await show(empty(appliedOf({ province: DA_NANG, wards: [SON_TRA], order: "rent-desc" })));

    const count = exact("0 tin");
    const order = orderSelect();
    expect(order.selectedOptions[0]?.textContent).toBe("Giá cao đến thấp");
    const sentence = exact(EMPTY);
    expect(inOrder(count, order, sentence)).toBe(true);
    // The chips and "Xóa mọi bộ lọc" once, with the sentence; no card, pager or other sentence.
    expect(screen.getAllByRole("list", { name: "Bộ lọc đang áp" })).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "Xóa mọi bộ lọc" })).toHaveLength(1);
    expect(inOrder(sentence, screen.getByRole("list", { name: "Bộ lọc đang áp" }))).toBe(true);
    expect(screen.queryByText(EMPTY_ALL)).toBeNull();
    expect(container.querySelector("nav")).toBeNull();
    expect(container.querySelector('a[href^="/properties/"]')).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent?.trim()).toBe("Tin cho thuê tại Phường Sơn Trà, Đà Nẵng");
  });

  it("searchPageSection_emptyAll_countZeroOrderInUse", async () => {
    const { container } = await show(empty(appliedOf({ order: "rent-asc" })));

    const count = exact("0 tin");
    const order = orderSelect();
    expect(order.selectedOptions[0]?.textContent).toBe("Giá thấp đến cao");
    const sentence = exact(EMPTY_ALL);
    expect(inOrder(count, order, sentence)).toBe(true);
    expect(screen.queryByRole("list", { name: "Bộ lọc đang áp" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Xóa mọi bộ lọc" })).toBeNull();
    expect(screen.queryByText(EMPTY)).toBeNull();
    expect(container.querySelector("nav")).toBeNull();
  });

  it("searchPageSection_noMapContactOrFeatured", async () => {
    const { container } = await show(shown(appliedOf({ province: DA_NANG, wards: [HAI_CHAU] })));

    // Every link is the trust page, a search address or a listing page: no contact channel, booking or call.
    const hrefs = Array.from(container.querySelectorAll("a"), (link) => link.getAttribute("href") ?? "");
    expect(hrefs.length).toBeGreaterThan(20);
    for (const href of hrefs) expect(href).toMatch(/^(\/trust-policy|\/rentals\/long-term(\?.*)?|\/properties\/[a-z0-9-]+)$/);
    // No map, frame or featured block; the one button is "Áp dụng".
    expect(container.querySelector("iframe, canvas, svg[role='img'], [data-map], aside")).toBeNull();
    expect(Array.from(container.querySelectorAll("button"), (button) => button.textContent?.trim())).toEqual(["Áp dụng"]);
    const text = container.textContent?.toLowerCase() ?? "";
    for (const word of ["bản đồ", "liên hệ", "gọi", "zalo", "đặt lịch", "nổi bật", "gọi lại"]) expect(text, word).not.toContain(word);
    // listing-search E07-S9 spec 3.8 (S9-AC-59a): the `h1`, then one `h2` a card, no level skipped.
    expect(container.querySelectorAll("h1, h2, h3").length).toBe(21);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelectorAll("h2")).toHaveLength(20);
  });

  it("searchPageSection_filterPanel_detailsClosed", async () => {
    const { container } = await show(shown(appliedOf({ province: DA_NANG })));

    const panels = container.querySelectorAll("details");
    expect(panels).toHaveLength(1);
    const panel = panels[0];
    expect(panel.hasAttribute("open")).toBe(false);
    const summary = panel.querySelector(":scope > summary") as HTMLElement;
    expect(summary.textContent?.trim()).toBe("Bộ lọc");
    // Closed on phones; from `tablet` the summary is hidden (where `::details-content` works: the case below) and the
    // content always shows, as a left column.
    expect(summary.className).toContain("tablet:hidden");
    expect(panel.className).toContain("tablet:details-content:block");
    expect(panel.className).toContain("tablet:details-content:[content-visibility:visible]");
    // The panel holds the form: the province select, the ward group and "Áp dụng".
    expect(within(panel).getByRole("combobox", { name: "Tỉnh/thành" })).toBeTruthy();
    expect(within(panel).getByRole("group", { name: "Xã/phường" })).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Áp dụng" })).toBeTruthy();
    expect(within(panel).queryByRole("combobox", { name: "Xếp theo" })).toBeNull();
  });

  it("searchPageSection_filterPanel_toggleKeptWithoutDetailsContent", async () => {
    const { container } = await show(shown(appliedOf({ province: DA_NANG })));
    const summary = container.querySelector("details > summary") as HTMLElement;

    // From `tablet` the summary is hidden only where `::details-content` shows the closed panel's content. A browser
    // without it drops those rules, so it must keep "Bộ lọc" as a toggle at every width: the form can always be opened
    // (spec 3.4 "From tablet: the panel in a left column"; ui-ux-review "Filters are reachable").
    const contexts = hidingContexts(await utilitiesOf(summary.className));
    expect(contexts.length).toBeGreaterThan(0);
    for (const context of contexts) {
      expect(context).toContain("@supports selector(::details-content)");
      expect(context.some((rule) => rule.startsWith("@media") && rule.includes("47.5rem"))).toBe(true);
    }
  });

  it("searchPageSection_newSearch_formsTakeItsValues", async () => {
    // A second search in the same page: both forms show the values of the new address, and a choice that was not applied
    // is gone (spec 3.4, S8-AC-27a).
    const { rerender } = await show(shown(appliedOf({ province: DA_NANG, wards: [HAI_CHAU], order: "rent-asc" })));
    act(() => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Phường Sơn Trà" }));
    });
    expect(checkedNames()).toEqual(["Phường Sơn Trà", "Phường Hải Châu"]);

    rerender(await nodeOf(shown(appliedOf({ province: DA_NANG, wards: [HOA_VANG], order: "rent-desc" }))));
    expect(provinceSelect().value).toBe("48");
    expect(checkedNames()).toEqual(["Xã Hòa Vang"]);
    expect(orderSelect().selectedOptions[0]?.textContent).toBe("Giá cao đến thấp");

    rerender(await nodeOf(shown(appliedOf())));
    expect(provinceSelect().value).toBe("");
    expect(checkedNames()).toEqual([]);
    expect(orderSelect().selectedOptions[0]?.textContent).toBe("Ngày xác nhận gần nhất");
  });

  it("searchPageSection_newSearch_focusStaysOnItsControl", async () => {
    // The forms stay in place across searches, so the control that opened a search keeps the focus (spec 3.4, E07S8-D24).
    const controls: Array<[string, () => HTMLElement]> = [
      ["the province", provinceSelect],
      ["the button", () => screen.getByRole("button", { name: "Áp dụng" })],
      ["the order", orderSelect],
    ];
    for (const [name, control] of controls) {
      const { rerender, unmount } = await show(shown(appliedOf({ province: DA_NANG, wards: [HAI_CHAU], order: "rent-asc" })));
      const element = control();
      act(() => element.focus());
      expect(document.activeElement, name).toBe(element);

      rerender(await nodeOf(shown(appliedOf({ province: HA_NOI, wards: [HOA_VANG], order: "rent-desc" }))));

      expect(element.isConnected, name).toBe(true);
      expect(document.activeElement, name).toBe(element);
      unmount();
    }
  });

  it("searchPageSection_newSearch_countInSameStatus", async () => {
    // One polite status whose text changes, so a screen reader hears the new count (spec 3.4, E07S8-D29).
    const { rerender } = await show(shown(appliedOf()));
    const status = screen.getByRole("status");
    expect(status.tagName).toBe("P");
    expect(status.textContent?.trim()).toBe("57 tin");

    const searches: Array<[Settled, string]> = [
      [shown(appliedOf({ province: DA_NANG }), listOf(cards(3)), 1), "3 tin"],
      [empty(appliedOf({ province: DA_NANG, wards: [SON_TRA] })), "0 tin"],
      [empty(appliedOf()), "0 tin"],
    ];
    for (const [outcome, text] of searches) {
      rerender(await nodeOf(outcome));
      expect(screen.getByRole("status"), text).toBe(status);
      expect(status.textContent?.trim()).toBe(text);
    }
  });

  it("searchPageSection_controls_placeRentAndOrder", async () => {
    // S8-AC-13a as listing-search E07-S9 spec 3.7 point 1 changes it: the place, the two rents and the order are the only
    // choices; no suggested range, area, room or free-text field.
    const { container } = await show(shown(appliedOf({ province: DA_NANG, wards: [HAI_CHAU] })));

    const selects = screen.getAllByRole("combobox") as HTMLSelectElement[];
    expect(selects.map((select) => select.labels?.[0]?.textContent?.trim())).toEqual(["Tỉnh/thành", "Xếp theo"]);
    const inputs = Array.from(container.querySelectorAll<HTMLInputElement>('input:not([type="hidden"])'));
    expect(inputs.map((input) => [input.type, input.labels?.[0]?.textContent?.trim()])).toEqual([
      ["checkbox", "Xã Hòa Vang"],
      ["checkbox", "Phường Sơn Trà"],
      ["checkbox", "Phường Hải Châu"],
      ["text", "Từ"],
      ["text", "Đến"],
    ]);
    expect(container.querySelector("textarea, [contenteditable]")).toBeNull();
    expect(screen.getAllByRole("button").map((button) => button.textContent?.trim())).toEqual(["Áp dụng"]);
  });

  // listing-search E07-S9 spec 3.7 point 3 (US-3 AC-6, E-2): an inverted pair in the address is said above the results, in a
  // plain paragraph, so the count line stays the page's one status.
  it("searchPageSection_rentIgnored_sentenceAboveResults", async () => {
    const IGNORED = "Khoảng giá không hợp lệ nên đã được bỏ qua.";
    for (const outcome of [{ ...shown(appliedOf({ province: DA_NANG })), rentIgnored: true }, { ...empty(appliedOf()), rentIgnored: true }]) {
      const { unmount } = await show(outcome);

      const sentence = exact(IGNORED);
      expect(sentence.tagName).toBe("P");
      expect(sentence.getAttribute("role")).toBeNull();
      expect(sentence.closest("[role], [aria-live]")).toBeNull();
      const statuses = screen.getAllByRole("status");
      expect(statuses).toHaveLength(1);
      expect(inOrder(sentence, statuses[0])).toBe(true);
      unmount();
    }

    await show(shown(appliedOf({ province: DA_NANG })));
    expect(screen.queryByText(IGNORED)).toBeNull();
  });

  // spec 3.7 points 4 and 6 (BR-9, E-3): a rent alone is a filter: with cards its chip and "Xóa mọi bộ lọc" above the count
  // line; without, the sentence for filters with them.
  it("searchPageSection_rentOnly_chipAndFilteredSentence", async () => {
    const applied = appliedOf({ rentFrom: 5_000_000, rentTo: 8_000_000 });
    const withCards = await show(shown(applied));
    const chips = screen.getByRole("list", { name: "Bộ lọc đang áp" });
    expect(within(chips).getByRole("link", { name: "Bỏ bộ lọc Giá từ 5.000.000 ₫ đến 8.000.000 ₫" })).toBeTruthy();
    const clearAll = screen.getByRole("link", { name: "Xóa mọi bộ lọc" });
    expect(inOrder(chips, clearAll, screen.getByRole("status"))).toBe(true);
    withCards.unmount();

    await show(empty(applied));
    exact(EMPTY);
    expect(screen.queryByText(EMPTY_ALL)).toBeNull();
    expect(screen.getByRole("link", { name: "Bỏ bộ lọc Giá từ 5.000.000 ₫ đến 8.000.000 ₫" })).toBeTruthy();
    expect(inOrder(screen.getByRole("status"), screen.getByText(EMPTY))).toBe(true);
  });

  // spec 3.7, the first small repair (SV-391 item 6): on phones "Bộ lọc" has a chevron that turns when the panel is open.
  it("searchPageSection_filterPanel_chevronFollowsState", async () => {
    const { container } = await show(shown(appliedOf({ province: DA_NANG })));

    const panel = container.querySelector("details") as HTMLDetailsElement;
    const summary = panel.querySelector(":scope > summary") as HTMLElement;
    const icons = summary.querySelectorAll("svg");
    expect(icons).toHaveLength(1);
    expect(icons[0].getAttribute("aria-hidden")).toBe("true");
    expect(summary.textContent?.trim()).toBe("Bộ lọc");
    // The turn follows the `open` state of its own panel, through the panel's group.
    expect(panel.classList.contains("group")).toBe(true);
    expect(icons[0].classList.contains("group-open:rotate-180")).toBe(true);
    const css = await utilitiesOf(icons[0].getAttribute("class") ?? "");
    expect(css).toMatch(/\.group\)?:is\(\[open\]/);
    expect(css).toContain("rotate: 180deg");
  });

  // spec 3.7 "Two quick choices" (E07S9-D7, P4): both forms inside the one provider of the search they build on, in every
  // state that has a list answer.
  it("searchPageSection_forms_insideOneTarget", async () => {
    function Target({ children }: { children: ReactNode }) {
      return <div data-testid="target">{children}</div>;
    }
    for (const outcome of [shown(appliedOf({ province: DA_NANG })), empty(appliedOf({ province: DA_NANG }))]) {
      const element = await SearchPageSection({ outcome, forms: { ...FORMS, Target } });
      const { unmount } = render(
        <NextIntlClientProvider locale="vi" messages={messages} timeZone="Asia/Ho_Chi_Minh">
          {element}
        </NextIntlClientProvider>,
      );
      const targets = screen.getAllByTestId("target");
      expect(targets, outcome.kind).toHaveLength(1);
      expect(targets[0].contains(screen.getByRole("button", { name: "Áp dụng" })), outcome.kind).toBe(true);
      expect(targets[0].contains(orderSelect()), outcome.kind).toBe(true);
      unmount();
    }
  });
});
