import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";

import { type LeadDetailController, LeadDetailProvider } from "./lead-detail-context";
import { RequirementDialog } from "./requirement-dialog";

// jsdom has the dialog element but not its methods.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

beforeEach(() => tabDrafts.resetFor(null));

describe("RequirementDialog", () => {
  it("still shows the chosen requirement and the ticked box when the form is refused", async () => {
    const controller: Partial<LeadDetailController> = {
      userId: "u-sale",
      leadId: "L-1",
      lead: { id: "L-1", status: "CONTACTED", intent: "LONG_TERM_RENT", createdAt: "2026-12-01T02:00:00Z" },
      version: 4,
      setBusy: vi.fn(),
    };
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <LeadDetailProvider value={controller as LeadDetailController}>
          <RequirementDialog onClose={vi.fn()} onSaved={vi.fn()} />
        </LeadDetailProvider>
      </NextIntlClientProvider>,
    );
    const select = screen.getByRole("combobox") as HTMLSelectElement;
    const noPrice = screen.getByRole("checkbox") as HTMLInputElement;
    fireEvent.change(select, { target: { value: "SHORT_TERM_RENT" } });
    fireEvent.click(noPrice);

    // The reason and the owner's agreement are missing, so nothing is sent and the dialog stays.
    fireEvent.click(document.querySelector("button[type=submit]") as HTMLButtonElement);
    await vi.waitFor(() => expect(document.querySelectorAll("[aria-invalid=true]").length).toBeGreaterThan(0));

    expect(select.value).toBe("SHORT_TERM_RENT");
    expect(noPrice.checked).toBe(true);
  });
});
