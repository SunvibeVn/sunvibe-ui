import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// next/link as it is, with the props of each link recorded, so a test can read `prefetch`.
const { linkProps } = vi.hoisted(() => ({ linkProps: [] as Record<string, unknown>[] }));
vi.mock("next/link", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/link")>();
  const { createElement } = await import("react");
  function RecordedLink(props: Record<string, unknown>) {
    linkProps.push(props);
    return createElement(actual.default, props as unknown as Parameters<typeof actual.default>[0]);
  }
  return { ...actual, default: RecordedLink };
});

import { listingPath } from "@/features/listing-detail";

import { PUBLIC_LISTING_CARD } from "../lib/public-listing-card.test-support";
import { DA_NANG, HAI_CHAU, s, t } from "../lib/search-place.test-support";
import type { PlaceCatalog, PublicListingCard } from "../types";

import { ListingResultCard } from "./listing-result-card";

// One card of both lists (listing-search E07-S9 spec 3.8, 6.2, 6.3; US-7, BR-7; E07S9-D12, D13, P6; S9-AC-57 to
// S9-AC-59a): the prototype's card, its parts in BR-7's order, three links to the one listing address, the green tick
// beside each living condition and nowhere else, and the heading level its page gives.
const CATALOG: PlaceCatalog = { provinces: [DA_NANG], wardsByProvince: new Map([["48", [HAI_CHAU]]]) };
const EVERY_CONDITION: PublicListingCard = { ...PUBLIC_LISTING_CARD, noSharedLandlord: true, flexibleHours: true, petsAllowed: true };
const TITLE = PUBLIC_LISTING_CARD.title;

function show(card: PublicListingCard, headingLevel: 2 | 3 = 3) {
  return render(<ListingResultCard card={card} catalog={CATALOG} headingLevel={headingLevel} s={s} t={t} />);
}

/** The element whose own text is `text`, checked to hold that text and nothing more. */
function exact(text: string): HTMLElement {
  const element = screen.getByText(text);
  expect(element.textContent?.trim(), text).toBe(text);
  return element;
}

/** The deepest element whose whole text, its children's included, is `text` (the rent and its unit). */
function whole(text: string): HTMLElement {
  return screen.getByText(
    (_, element) => element?.textContent === text && ![...element.children].some((child) => child.textContent === text),
  );
}

function inOrder(elements: Node[]): boolean {
  return elements.every((element, index) => index === 0 || Boolean(elements[index - 1].compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING));
}

describe("ListingResultCard", () => {
  beforeEach(() => {
    linkProps.length = 0;
  });

  it("listingResultCard_parts_inBr7Order", () => {
    const { container } = show(EVERY_CONDITION);

    const card = container.firstElementChild as HTMLElement;
    expect(card.tagName).toBe("ARTICLE");
    const image = exact("Chưa có ảnh");
    const place = exact("Hải Châu");
    const code = exact("TD-2222-2222");
    const title = screen.getByRole("link", { name: TITLE });
    const figures = ["65 m²", "2 phòng ngủ", "1 phòng tắm"].map(exact);
    const conditions = ["Không chung chủ", "Giờ giấc tự do", "Cho phép thú cưng"].map(exact);
    const rent = whole("8,000,000 vnd/tháng");
    const details = exact("Xem chi tiết");
    expect(inOrder([image, place, code, title, ...figures, ...conditions, rent, details])).toBe(true);
    // The full title is the link's text and its `title`; one line, cut with "…".
    expect(title.textContent).toBe(TITLE);
    expect(title.getAttribute("title")).toBe(TITLE);
    expect([...title.classList]).toEqual(expect.arrayContaining(["truncate", "font-serif", "text-card-title"]));
    // The place keeps the case of its text; its capitals are CSS (E07S9-P6).
    expect(place.classList.contains("uppercase")).toBe(true);
    expect(place.closest("[class*='uppercase']")).toBe(place);
    // The figures and the conditions are lists of the card, each part with its icon.
    expect(within(screen.getByRole("list", { name: "Thông số căn hộ" })).getAllByRole("listitem")).toHaveLength(3);
    for (const figure of figures) expect(figure.closest("li")?.querySelectorAll("svg")).toHaveLength(1);
    expect(within(screen.getByRole("list", { name: "Điều kiện sinh hoạt" })).getAllByRole("listitem")).toHaveLength(3);
    // Every icon is hidden from the accessibility tree, without a role.
    for (const icon of container.querySelectorAll("svg")) {
      expect(icon.getAttribute("aria-hidden")).toBe("true");
      expect(icon.hasAttribute("role")).toBe(false);
    }
    expect(screen.getByLabelText("Mã căn hộ TD-2222-2222")).toBe(code);
    expect(container.querySelector("img, button, input, script")).toBeNull();
  });

  it("listingResultCard_withoutPlace_codeAlone", () => {
    const placed = show(PUBLIC_LISTING_CARD);
    const codeHolder = exact("TD-2222-2222").parentElement as HTMLElement;
    const holderClass = codeHolder.className;
    const pinRow = codeHolder.parentElement as HTMLElement;
    expect(pinRow.querySelectorAll("svg")).toHaveLength(1);
    expect(holderClass).toContain("ml-auto");
    placed.unmount();

    show({ ...PUBLIC_LISTING_CARD, wardName: null, wardType: null, provinceName: null });
    const alone = exact("TD-2222-2222").parentElement as HTMLElement;
    expect(alone.className).toBe(holderClass);
    const row = alone.parentElement as HTMLElement;
    expect(row.querySelector("svg")).toBeNull();
    expect(row.textContent).toBe("TD-2222-2222");
  });

  it("listingResultCard_conditions_tickOnlyThere", () => {
    const { container, unmount } = show(EVERY_CONDITION);

    const list = screen.getByRole("list", { name: "Điều kiện sinh hoạt" });
    const items = within(list).getAllByRole("listitem");
    for (const item of items) {
      const icons = item.querySelectorAll("svg");
      expect(icons).toHaveLength(1);
      expect(icons[0].classList.contains("text-accent")).toBe(true);
    }
    // One tick a condition, and no green element anywhere else on the card (spec 6.3).
    expect(container.querySelectorAll("[class*='accent']")).toHaveLength(items.length);
    expect(container.innerHTML).not.toMatch(/success/);
    unmount();

    const one = show({ ...PUBLIC_LISTING_CARD, flexibleHours: true });
    expect(within(screen.getByRole("list", { name: "Điều kiện sinh hoạt" })).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Giờ giấc tự do",
    ]);
    one.unmount();

    // None chosen: no such list; "Pets: not allowed" shows nothing.
    const none = show(PUBLIC_LISTING_CARD);
    expect(screen.queryByRole("list", { name: "Điều kiện sinh hoạt" })).toBeNull();
    expect(none.container.querySelector("[class*='accent']")).toBeNull();
    expect(none.container.textContent).not.toMatch(/thú cưng|chung chủ|giờ giấc/i);
  });

  it("listingResultCard_noFeeNoDateNoType", () => {
    const { container } = show(PUBLIC_LISTING_CARD);

    expect(PUBLIC_LISTING_CARD.mandatoryFees).not.toHaveLength(0);
    const text = container.textContent ?? "";
    for (const absent of ["phí", "Tiền điện", "3.500", "03/12/2026", "2026", "Căn hộ chung cư", "còn trống", "cọc", "₫", "Tổng"]) {
      expect(text, absent).not.toContain(absent);
    }
    const rent = whole("8,000,000 vnd/tháng");
    expect(rent.querySelector("span")?.textContent).toBe("vnd/tháng");
    expect(container.innerHTML).not.toContain("APARTMENT");
  });

  it("listingResultCard_threeLinks_canonicalAddress", () => {
    const { container } = show(PUBLIC_LISTING_CARD);

    const links = [...container.querySelectorAll("a")];
    expect(links).toHaveLength(3);
    for (const link of links) expect(link.getAttribute("href")).toBe(listingPath(PUBLIC_LISTING_CARD));
    expect(linkProps).toHaveLength(3);
    for (const props of linkProps) expect(props.prefetch).toBe(false);
    // The prototype's accessible names (spec 6.2): the image and "Xem chi tiết" name the listing, the title is its own name.
    expect(screen.getAllByRole("link", { name: `Xem chi tiết ${TITLE}` })).toEqual([links[0], links[2]]);
    expect(screen.getByRole("link", { name: TITLE })).toBe(links[1]);
    expect(links[0].contains(screen.getByText("Chưa có ảnh"))).toBe(true);
    expect(links[2].textContent).toBe("Xem chi tiết");
  });

  it("listingResultCard_headingLevel_asGiven", () => {
    for (const level of [2, 3] as const) {
      const { container, unmount } = show(PUBLIC_LISTING_CARD, level);

      const headings = container.querySelectorAll("h1, h2, h3, h4, h5, h6");
      expect(headings).toHaveLength(1);
      expect(headings[0].tagName).toBe(`H${level}`);
      expect(headings[0].querySelector("a")?.textContent).toBe(TITLE);
      unmount();
    }
  });
});
