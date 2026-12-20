import { render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { type ListingDetailTranslate, listingPath } from "@/features/listing-detail";
import vi from "@/i18n/messages/vi.json";

import { PUBLIC_LISTING_CARD } from "../lib/public-listing-card.test-support";
import type { ListingSearchTranslate } from "../types";

import { ListingResultCard } from "./listing-result-card";

// One card of the home list as the visitor sees it (listing-search E07-S13 spec E07S13-D18, BR-7; AC-2): one link
// around the whole card, the brief's texts in order, each the whole text of its own element (E07S13-P12, P15).
const t: ListingDetailTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingDetail" });
const s: ListingSearchTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingSearch" });

const TEXTS = [
  "Chưa có ảnh",
  "8.000.000 ₫/tháng",
  "Có phí bắt buộc khác",
  "Căn hộ gần sông Hàn, ban công rộng",
  "Căn hộ chung cư · Phường Hải Châu, Đà Nẵng",
  "2 phòng ngủ · 1 phòng tắm · 65 m²",
  "Người cho thuê xác nhận còn trống ngày 03/12/2026",
];

describe("ListingResultCard", () => {
  it("listingResultCard_render_orderAndOneLink", () => {
    const { container } = render(<ListingResultCard card={PUBLIC_LISTING_CARD} t={t} s={s} />);

    const found = TEXTS.map((text) => {
      const element = screen.getByText(text);
      expect(element.textContent?.trim(), text).toBe(text);
      return element;
    });
    for (let index = 1; index < found.length; index += 1) {
      const order = found[index - 1].compareDocumentPosition(found[index]);
      expect(order & Node.DOCUMENT_POSITION_FOLLOWING, TEXTS[index]).toBeTruthy();
    }
    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe(listingPath(PUBLIC_LISTING_CARD));
    for (const element of found) expect(links[0].contains(element)).toBe(true);
    expect(screen.getByText(PUBLIC_LISTING_CARD.title).className).toContain("line-clamp-2");

    const text = container.textContent ?? "";
    for (const absent of ["cọc", "tối thiểu", "Trả hằng tháng", "Trả mỗi", "Cập nhật ngày", "Tổng", "Tiền điện", "3.500"]) {
      expect(text, absent).not.toContain(absent);
    }
    expect(container.querySelector("img, button, input, script")).toBeNull();
  });

  it("listingResultCard_rentAndFeeOnOneRow", () => {
    render(<ListingResultCard card={PUBLIC_LISTING_CARD} t={t} s={s} />);

    const rent = screen.getByText(TEXTS[1]);
    const fee = screen.getByText(TEXTS[2]);
    // BR-7 "ngay cạnh": one row that wraps as a whole on a narrow card.
    expect(rent.parentElement).toBe(fee.parentElement);
    expect(rent.parentElement?.className).toContain("flex-wrap");
    expect([...rent.classList]).toEqual(expect.arrayContaining(["text-price", "font-semibold"]));
    expect([...fee.classList]).toEqual(expect.arrayContaining(["text-meta", "text-ink-muted"]));
  });

  it("listingResultCard_specsStripHoldsRoomsAndArea", () => {
    render(<ListingResultCard card={PUBLIC_LISTING_CARD} t={t} s={s} />);

    const specs = screen.getByText(TEXTS[5]);
    expect(specs.textContent).toBe(TEXTS[5]);
    expect(specs.className).toContain("bg-surface-muted");
    // The text's own separators; the prototype's area, bed and bath icons are not used (D-17).
    expect(specs.querySelector("svg")).toBeNull();
  });

  it("listingResultCard_noCodeNoChipsNoExtraText", () => {
    const { container } = render(<ListingResultCard card={PUBLIC_LISTING_CARD} t={t} s={s} />);

    expect(container.textContent).toBe(TEXTS.join(""));
    expect(container.textContent).not.toContain(PUBLIC_LISTING_CARD.code);
    expect(container.querySelector("button, input, [aria-pressed]")).toBeNull();
    expect(container.innerHTML).not.toMatch(/success/);
    const title = screen.getByText(TEXTS[3]);
    expect([...title.classList]).toEqual(expect.arrayContaining(["font-serif", "text-card-title", "line-clamp-2"]));
    const tile = container.querySelector("a");
    expect([...(tile?.classList ?? [])]).toEqual(expect.arrayContaining(["rounded-tile", "shadow-card", "bg-surface", "h-full"]));
  });

  // UI/UX review of HOME-V9, n-3 (prototype `.listing-bottom { margin-top: auto }`): in a row of equal tiles the
  // confirmation line sits at the tile's bottom.
  it("listingResultCard_confirmationAtTileBottom", () => {
    const { container } = render(<ListingResultCard card={PUBLIC_LISTING_CARD} t={t} s={s} />);

    const column = container.querySelector("a > div");
    expect([...(column?.classList ?? [])]).toEqual(expect.arrayContaining(["flex", "h-full", "flex-col"]));
    const body = screen.getByText(TEXTS[3]).parentElement;
    expect([...(body?.classList ?? [])]).toContain("flex-1");
    expect([...screen.getByText(TEXTS[TEXTS.length - 1]).classList]).toContain("mt-auto");
  });
});
