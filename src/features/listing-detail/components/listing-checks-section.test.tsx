import { render, screen, within } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import vi from "@/i18n/messages/vi.json";

import { PUBLIC_LISTING } from "../lib/public-listing.test-support";
import type { ListingDetailTranslate } from "../types";

import { ListingChecksSection } from "./listing-checks-section";

// What 43Space checked and did not check, and the warning (listing-detail E07-S3 spec E07S3-D13, 6.2; BR-2 group 8,
// BR-4, BR-5; S3-AC-1 to S3-AC-4, S3-AC-6). The fixture's surveyVisitedOn is 2026-11-20 and its lastConfirmedOn
// 2026-12-03.
const t: ListingDetailTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingDetail" });

const KT1 = "Nhân viên 43Space đã đến xem căn tận nơi ngày 20/11/2026; biên bản khảo sát do một nhân viên khác của 43Space duyệt.";
const KT2 =
  "Người cho thuê đã ký thỏa thuận cho 43Space quảng cáo căn này và đã xác nhận giá thuê, tiền cọc và đủ các khoản phí bắt buộc ghi trên trang; một quản lý của 43Space đã đối chiếu với văn bản đã ký.";
const KT3 = "Người cho thuê xác nhận với nhân viên 43Space là căn còn trống, ngày 03/12/2026.";
const UNCHECKED = [
  "Giấy tờ sở hữu và quyền cho thuê theo pháp luật của người cho thuê.",
  "Hiện trạng căn sau ngày nhân viên 43Space đến xem.",
  "Căn còn trống sau ngày người cho thuê xác nhận: người cho thuê vẫn có thể tự cho thuê hoặc nhờ bên khác.",
  "43Space là bên môi giới, không phải chủ căn.",
];
const WARNING =
  "43Space không thu phí môi giới của người thuê và không giữ tiền cọc hay tiền thuê. Không ai được nhân danh 43Space đòi bạn chuyển tiền. Chỉ đặt cọc sau khi đã xem căn tận nơi và ký hợp đồng thuê bằng văn bản với người cho thuê. Nếu có người đòi bạn chuyển tiền trước, hãy báo ngay cho 43Space.";

/** The items of the list that follows a heading. */
function itemsAfter(heading: HTMLElement): string[] {
  const list = heading.nextElementSibling;
  expect(list?.tagName).toBe("UL");
  return Array.from(list?.querySelectorAll(":scope > li") ?? [], (item) => item.textContent ?? "");
}

describe("ListingChecksSection", () => {
  it("listingChecksSection_allSources_kt1Kt2Kt3InOrder", () => {
    render(<ListingChecksSection listing={PUBLIC_LISTING} t={t} />);

    const section = screen.getByRole("region", { name: "43Space đã kiểm tra" });
    const headings = within(section).getAllByRole("heading", { level: 2 });
    expect(headings.map((heading) => heading.textContent)).toEqual([
      "43Space đã kiểm tra",
      "43Space chưa kiểm tra",
      "Cảnh báo",
    ]);
    expect(itemsAfter(headings[0])).toEqual([KT1, KT2, KT3]);
    // E07S3-D21: dates as dd/MM/yyyy only.
    expect(section.textContent).not.toContain("2026-11-20");
    expect(section.textContent).not.toContain("2026-12-03");
  });

  it("listingChecksSection_noVisitDate_noKt1NothingInstead", () => {
    const { container } = render(<ListingChecksSection listing={{ ...PUBLIC_LISTING, surveyVisitedOn: null }} t={t} />);

    const checked = screen.getByRole("heading", { level: 2, name: "43Space đã kiểm tra" });
    expect(itemsAfter(checked)).toEqual([KT2, KT3]);
    expect(container.textContent).not.toContain("đã đến xem căn tận nơi");
    // The rest stays (S3-AC-2).
    expect(itemsAfter(screen.getByRole("heading", { level: 2, name: "43Space chưa kiểm tra" }))).toEqual(UNCHECKED);
    expect(screen.getByText(WARNING).tagName).toBe("P");
  });

  it("listingChecksSection_alwaysFourPointsAndWarning", () => {
    for (const listing of [PUBLIC_LISTING, { ...PUBLIC_LISTING, surveyVisitedOn: null }]) {
      const { unmount } = render(<ListingChecksSection listing={listing} t={t} />);

      expect(itemsAfter(screen.getByRole("heading", { level: 2, name: "43Space chưa kiểm tra" }))).toEqual(UNCHECKED);
      const warningHeading = screen.getByRole("heading", { level: 2, name: "Cảnh báo" });
      const warning = warningHeading.nextElementSibling;
      expect(warning?.tagName).toBe("P");
      expect(warning?.textContent).toBe(WARNING);
      unmount();
    }
  });

  it("listingChecksSection_noIconNoBadge", () => {
    const { container } = render(<ListingChecksSection listing={PUBLIC_LISTING} t={t} />);

    expect(container.querySelector('svg, img, picture, [role="img"]')).toBeNull();
    const classes = Array.from(container.querySelectorAll("*"), (element) => element.getAttribute("class") ?? "").join(" ");
    expect(classes).not.toMatch(/\b(text|bg|border)-success\b/);
    expect(container.querySelector("button, a")).toBeNull();
  });
});
