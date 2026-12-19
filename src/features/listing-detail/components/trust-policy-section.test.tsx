import { render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import type { ListingCompanyContact } from "@/config/public-env";
import vi from "@/i18n/messages/vi.json";

import { PUBLIC_LISTING } from "../lib/public-listing.test-support";
import type { ListingDetailTranslate } from "../types";

import { TrustPolicySection } from "./trust-policy-section";

// The trust policy page's body (listing-detail E07-S3 spec E07S3-D15, 6.2, 6.4; BR-13; US-11; S3-AC-10, S3-AC-11,
// S3-AC-12, S3-AC-24): BR-13's eight parts in order, part 5 in its set or unset form, part 7 only with a channel, and
// no listing data.
const t: ListingDetailTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingDetail" });

const SET: ListingCompanyContact = { channel: "0236 3 888 999", hours: "8:00 - 20:00 hằng ngày", telOrNull: "02363888999" };
const PARTS_UNSET = [
  "43space là bên môi giới",
  "43space đã kiểm tra những gì",
  "43space chưa kiểm tra",
  "Cảnh báo",
  "Cách báo 43space một vấn đề của tin",
  "43space làm gì khi được báo",
];
const PART_7 = "Kênh liên hệ của 43space";
const VERSION = "Chính sách niềm tin, phiên bản 14/11/2026";
const REPORT_SET =
  "Nếu thấy một tin có thông tin sai, căn đã cho thuê, hoặc có người đòi bạn chuyển tiền, hãy gọi kênh của 43space ở dưới và đọc mã tin ghi trên trang tin.";
const REPORT_UNSET =
  "Nếu thấy một tin có điều đáng ngờ, nhất là khi có người đòi bạn chuyển tiền trước, hãy làm theo lời cảnh báo ở trên.";

function before(first: Node, second: Node): boolean {
  return Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
}

function h2Texts(): string[] {
  return screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent ?? "");
}

describe("TrustPolicySection", () => {
  it("trustPolicySection_eightPartsInOrder", () => {
    const { container } = render(<TrustPolicySection contact={SET} t={t} />);

    const h1 = screen.getAllByRole("heading", { level: 1 });
    expect(h1.map((heading) => heading.textContent)).toEqual(["Chính sách niềm tin"]);
    const parts = screen.getAllByRole("heading", { level: 2 });
    expect(parts.map((heading) => heading.textContent)).toEqual([...PARTS_UNSET, PART_7]);
    expect(before(h1[0], parts[0])).toBe(true);
    const version = screen.getByText(VERSION);
    expect(before(parts[parts.length - 1], version)).toBe(true);
    // Part 2: four blocks, each the statement, who checks, which date shows and what it does not mean (spec 6.2, 6.4).
    const blocks = Array.from(container.querySelectorAll("dl"));
    expect(blocks).toHaveLength(4);
    for (const [index, block] of blocks.entries()) {
      const key = `kt${index + 1}` as "kt1" | "kt2" | "kt3" | "kt4";
      const rows = Array.from(block.querySelectorAll("dt"), (term) => [term.textContent, term.nextElementSibling?.textContent]);
      expect(rows, key).toEqual([
        ["Điều đã kiểm", vi.ListingDetail.trustPolicy[key].what],
        ["Ai kiểm", vi.ListingDetail.trustPolicy[key].who],
        ["Ngày hiện trên trang", vi.ListingDetail.trustPolicy[key].date],
        ["Không có nghĩa là", vi.ListingDetail.trustPolicy[key].notMeaning],
      ]);
      expect(before(parts[1], block) && before(block, parts[2])).toBe(true);
    }
    // Parts 3 and 4 reuse the listing page's four points and its warning.
    const points = Array.from(parts[2].nextElementSibling?.querySelectorAll("li") ?? [], (item) => item.textContent);
    expect(points).toEqual(Object.values(vi.ListingDetail.checks.unchecked));
    expect(parts[3].nextElementSibling?.textContent).toBe(vi.ListingDetail.checks.warning);
  });

  it("trustPolicySection_unset_part5UnsetNoPart7", () => {
    const { container } = render(<TrustPolicySection contact={null} t={t} />);

    expect(h2Texts()).toEqual(PARTS_UNSET);
    expect(screen.getByText(REPORT_UNSET).tagName).toBe("P");
    expect(container.textContent).not.toContain(REPORT_SET);
    expect(container.textContent).not.toContain(PART_7);
    expect(container.textContent).not.toContain("Gọi 43space:");
    expect(screen.getByText(VERSION)).toBeTruthy();
  });

  it("trustPolicySection_set_part5SetAndPart7", () => {
    const { container } = render(<TrustPolicySection contact={SET} t={t} />);

    expect(screen.getByText(REPORT_SET).tagName).toBe("P");
    expect(container.textContent).not.toContain(REPORT_UNSET);
    const part7 = screen.getByRole("heading", { level: 2, name: PART_7 });
    const channel = part7.nextElementSibling;
    expect(channel?.tagName).toBe("P");
    expect(channel?.textContent).toBe("Gọi 43space: 0236 3 888 999 (8:00 - 20:00 hằng ngày).");
    // The channel is plain text here too (E07S3-D20).
    expect(container.querySelector("a, button")).toBeNull();
  });

  it("trustPolicySection_noListingData", () => {
    const firstLine = PUBLIC_LISTING.description.split("\n")[0];
    const listingValues = [
      PUBLIC_LISTING.title,
      firstLine,
      "8.000.000",
      "3.500",
      "Tiền điện",
      "Hải Châu",
      "2026-12-01",
      "01/12/2026",
      "2026-12-03",
      "03/12/2026",
    ];
    for (const contact of [null, SET]) {
      const { container, unmount } = render(<TrustPolicySection contact={contact} t={t} />);

      const text = container.textContent ?? "";
      expect(text).not.toContain("TD-");
      for (const value of listingValues) expect(text, value).not.toContain(value);
      unmount();
    }
  });

  it("trustPolicySection_set_neverSunvibe", () => {
    const { container } = render(<TrustPolicySection contact={SET} t={t} />);

    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(7);
    expect(container.textContent).not.toMatch(/sunvibe/i);
  });
});
