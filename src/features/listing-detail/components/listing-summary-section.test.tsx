import { render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import vi from "@/i18n/messages/vi.json";

import { PUBLIC_LISTING } from "../lib/public-listing.test-support";
import type { ListingDetailTranslate } from "../types";

import { ListingSummarySection } from "./listing-summary-section";

// The first screen of a listing page (listing-detail E07-S1 spec E07S1-D12, US-1 AC-3 for this slice; DP-2, DP-14, U-3).
const t: ListingDetailTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingDetail" });

/** The text nodes of a tree, in document order. */
function textNodes(root: Node): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
  return nodes;
}

describe("ListingSummarySection", () => {
  it("listingSummarySection_firstScreenInOrder", () => {
    const { container } = render(<ListingSummarySection listing={PUBLIC_LISTING} t={t} />);

    const rent = screen.getByText("8.000.000 ₫/tháng");
    const fee = screen.getByText("Có phí bắt buộc khác");
    expect(rent.parentElement).toBe(fee.parentElement);
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings.map((heading) => heading.textContent)).toEqual([PUBLIC_LISTING.title]);
    const text = container.textContent ?? "";
    const order = [
      "8.000.000 ₫/tháng",
      "Có phí bắt buộc khác",
      PUBLIC_LISTING.title,
      "Căn hộ chung cư · Phường Hải Châu, Đà Nẵng",
      "2 phòng ngủ · 1 phòng tắm · 65 m²",
      "Cho thuê dài hạn · Mã tin TD-2222-2222",
    ].map((part) => text.indexOf(part));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("listingSummarySection_codePlainText", () => {
    const { container } = render(<ListingSummarySection listing={PUBLIC_LISTING} t={t} />);

    const holders = textNodes(container).filter((node) => node.data.includes("TD-2222-2222"));
    expect(holders).toHaveLength(1);
    expect(holders[0].parentElement?.closest("button, input")).toBeNull();
    expect(container.querySelector(".select-none")).toBeNull();
  });

  it("listingSummarySection_kt3BetweenPlaceAndRooms", () => {
    // US-1 AC-3, example 1 (E07S3-D13): the KT-3 sentence with its date after the type and place, before the rooms.
    const { container } = render(<ListingSummarySection listing={PUBLIC_LISTING} t={t} />);

    const lines = Array.from(container.querySelectorAll("p"), (line) => line.textContent);
    const place = lines.indexOf("Căn hộ chung cư · Phường Hải Châu, Đà Nẵng");
    expect(place).toBeGreaterThanOrEqual(0);
    expect(lines.slice(place, place + 3)).toEqual([
      "Căn hộ chung cư · Phường Hải Châu, Đà Nẵng",
      "Người cho thuê xác nhận với nhân viên 43Space là căn còn trống, ngày 03/12/2026.",
      "2 phòng ngủ · 1 phòng tắm · 65 m²",
    ]);
  });
});
