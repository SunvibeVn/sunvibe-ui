import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import messages from "@/i18n/messages/vi.json";

import { ListingReportNotice } from "./listing-report-notice";

// The notice that replaces the report form after a 202 (listing-detail E07-S2 spec 3.3; BR-11; RP-4): the same for every
// 202, the money reminder for two categories, the channel line for those two only when the server names one.
const r = messages.ListingDetail.report;
const CATEGORIES = Object.keys(r.categories);
const MONEY = ["SUSPECTED_SCAM", "MONEY_REQUESTED"];
const CHANNEL_LINE = "Cần gấp, gọi Sunvibe: 1900 0000.";

function renderNotice(category: string, companyChannelOrNull: string | null, onClose = vi.fn()) {
  return render(
    <NextIntlClientProvider locale="vi" messages={messages} timeZone="Asia/Ho_Chi_Minh">
      <ListingReportNotice category={category} companyChannelOrNull={companyChannelOrNull} onClose={onClose} />
    </NextIntlClientProvider>,
  );
}

describe("ListingReportNotice", () => {
  it("listingReportNotice_everyCategory_baseSentence", () => {
    expect(CATEGORIES).toHaveLength(6);
    for (const category of CATEGORIES) {
      const onClose = vi.fn();
      const { unmount } = renderNotice(category, null, onClose);

      expect(screen.getByText(r.notice.received, { exact: true }), category).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: r.notice.close }));
      expect(onClose, category).toHaveBeenCalledTimes(1);
      unmount();
    }
  });

  it("listingReportNotice_scamOrMoney_noTransferReminder", () => {
    for (const category of CATEGORIES) {
      const { unmount } = renderNotice(category, null);

      expect(screen.queryAllByText(r.notice.noTransfer, { exact: true }), category).toHaveLength(MONEY.includes(category) ? 1 : 0);
      unmount();
    }
  });

  it("listingReportNotice_channel_onlyForTheTwoWhenSet", () => {
    for (const category of CATEGORIES) {
      for (const channel of ["1900 0000", null]) {
        const { container, unmount } = renderNotice(category, channel);
        const shown = MONEY.includes(category) && channel !== null;

        expect(screen.queryAllByText(CHANNEL_LINE, { exact: true }), `${category} ${channel}`).toHaveLength(shown ? 1 : 0);
        if (shown) expect(container.textContent).toContain(CHANNEL_LINE);
        else expect(container.textContent, `${category} ${channel}`).not.toContain("Cần gấp");
        // Plain text: no link, no promise, no tracking code.
        expect(container.querySelector("a")).toBeNull();
        unmount();
      }
    }

    // The notice is an info Alert: no success colour or check icon (design-system.mdc).
    const { container } = renderNotice("MONEY_REQUESTED", "1900 0000");
    const status = screen.getByRole("status");
    expect(status.className.split(/\s+/)).toEqual(expect.arrayContaining(["border-info-line", "bg-info-surface", "text-info"]));
    expect(container.querySelector('[data-tone-icon="info"]')).not.toBeNull();
    expect(container.querySelector('[data-tone-icon="success"]')).toBeNull();
    expect(container.innerHTML).not.toMatch(/success/);
  });
});
