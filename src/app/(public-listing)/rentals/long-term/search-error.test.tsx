import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import messages from "@/i18n/messages/vi.json";

import SearchError from "./error";

// The failure answer of the search page (listing-search E07-S8 spec 3.3, 3.4; BR-9; E07S8-D5; S8-AC-21): any failed
// read, a 429 included, ends here, inside a 200 with `noindex`: "thử lại sau", never the error, never as "no listing".
describe("the search page's error boundary", () => {
  it("searchError_br6TextsRetryNoindex_notTheError", () => {
    const retry = vi.fn();

    const { container } = render(
      <NextIntlClientProvider locale="vi" messages={messages} timeZone="Asia/Ho_Chi_Minh">
        <SearchError error={new Error("boom-secret-detail province=48")} retry={retry} />
      </NextIntlClientProvider>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Đã có lỗi xảy ra" })).toBeTruthy();
    expect(screen.getByText("Trang tạm thời chưa tải được. Vui lòng thử lại sau ít phút.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "Về trang chủ" }).getAttribute("href")).toBe("/");
    expect(document.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex");
    expect(document.body.textContent).not.toContain("boom-secret-detail");
    expect(document.body.textContent).not.toContain("province");
    // No list, count or order: the failure is not the empty page.
    expect(document.body.textContent).not.toMatch(/\d+ tin|Xếp theo|Không có tin nào|Hiện chưa có tin/);
    expect(container.querySelector("main, select, ul")).toBeNull();
  });
});
