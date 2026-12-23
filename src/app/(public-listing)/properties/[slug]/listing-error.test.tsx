import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import messages from "@/i18n/messages/vi.json";

import ListingError from "./error";

// The failure answer of a listing page (listing-detail E07-S1 spec U-5, BR-6): "try again later", never the error.
describe("the listing page's error boundary", () => {
  it("listingError_br6TextsRetry_notTheError", () => {
    const retry = vi.fn();

    const { container } = render(
      <NextIntlClientProvider locale="vi" messages={messages} timeZone="Asia/Ho_Chi_Minh">
        <ListingError error={Object.assign(new Error("boom-secret-detail"), { digest: "digest-2718281828" })} retry={retry} />
      </NextIntlClientProvider>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Đã có lỗi xảy ra" })).toBeTruthy();
    expect(screen.getByText("Trang tạm thời chưa tải được. Vui lòng thử lại sau ít phút.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "Về trang chủ" }).getAttribute("href")).toBe("/");
    expect(document.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex");
    // Neither the error's message nor its digest is anywhere in the page, attributes included.
    expect(document.documentElement.outerHTML).not.toContain("boom-secret-detail");
    expect(document.documentElement.outerHTML).not.toContain("digest-2718281828");
    expect(container.querySelector("main")).toBeNull();
  });
});
