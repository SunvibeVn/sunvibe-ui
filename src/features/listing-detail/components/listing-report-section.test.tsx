import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import messages from "@/i18n/messages/vi.json";

// The edge only: the browser call, so no request leaves the test.
vi.mock("../services/listing-report-api", () => ({ sendListingReport: vi.fn() }));

import { sendListingReport } from "../services/listing-report-api";

import { ListingReportSection } from "./listing-report-section";

// jsdom has the dialog element but not its methods (as dialog.test.tsx stubs them).
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

beforeEach(() => {
  vi.mocked(sendListingReport).mockReset();
});

// The report button at the end of a listing page (listing-detail E07-S2 spec 3.1, 6.1; E07S2-D16; RP-1).
const r = messages.ListingDetail.report;
const CODE = "TD-2222-2222";

function renderSection() {
  return render(
    <NextIntlClientProvider locale="vi" messages={messages} timeZone="Asia/Ho_Chi_Minh">
      <ListingReportSection code={CODE} />
    </NextIntlClientProvider>,
  );
}

const openButton = () => screen.getByRole("button", { name: r.open }) as HTMLButtonElement;
const descriptionBox = () => screen.getByRole("textbox", { name: r.descriptionLabel }) as HTMLTextAreaElement;

describe("ListingReportSection", () => {
  it("listingReportSection_first_oneButtonNoDialog", () => {
    const { container } = renderSection();

    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([r.open]);
    expect(container.querySelector("dialog")).toBeNull();
    expect(container.querySelector("img, svg image, picture")).toBeNull();
  });

  it("listingReportSection_click_dialogOpens", () => {
    renderSection();

    fireEvent.click(openButton());

    const dialog = screen.getByRole("dialog", { name: r.title });
    expect(within(dialog).getByRole("group", { name: r.categoryLegend })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: r.submit })).toBeTruthy();
    expect(sendListingReport).not.toHaveBeenCalled();
  });

  it("listingReportSection_render_noCodeText", () => {
    const { container } = renderSection();
    expect(container.textContent).not.toContain("TD-2222");
    expect(document.querySelectorAll(".select-none")).toHaveLength(0);

    fireEvent.click(openButton());

    expect(document.body.textContent).not.toContain("TD-2222");
    expect(document.body.innerHTML).not.toContain("TD-2222");
    expect(document.querySelectorAll(".select-none")).toHaveLength(0);
    expect(document.querySelector("img, svg image, picture")).toBeNull();
  });

  it("listingReportSection_close_focusBackEmptyOnReopen", () => {
    const { container } = renderSection();
    fireEvent.click(openButton());
    fireEvent.change(descriptionBox(), { target: { value: "Đã có người thuê" } });
    expect(descriptionBox().value).toBe("Đã có người thuê");

    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: r.close }));

    expect(container.querySelector("dialog")).toBeNull();
    expect(document.activeElement).toBe(openButton());

    fireEvent.click(openButton());
    expect(descriptionBox().value).toBe("");
    expect(sendListingReport).not.toHaveBeenCalled();
  });
});
