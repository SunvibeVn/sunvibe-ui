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

function renderDialog() {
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
}

describe("RequirementDialog", () => {
  it("still shows the chosen requirement and the ticked box when the form is refused", async () => {
    renderDialog();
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

  // SV-269: "12,500" reads as 12500, so the person sees the amount before it goes out.
  it("shows the amount it will send while the person types, in a line a screen reader reads out politely", () => {
    renderDialog();
    const amount = screen.getByLabelText(/^Price/) as HTMLInputElement;
    // In the page before the first amount: a live region added with its text is not read out.
    const line = document.querySelector("[aria-live=polite]") as HTMLElement;
    expect(line.textContent).toBe("");

    fireEvent.change(amount, { target: { value: "12,500" } });
    expect(line.textContent?.replace(/\s/g, " ")).toBe("Amount to send: 12.500 ₫");

    fireEvent.change(amount, { target: { value: "12,5" } });
    expect(line.textContent).toBe("");

    fireEvent.change(amount, { target: { value: "12.500.000" } });
    expect(line.textContent?.replace(/\s/g, " ")).toBe("Amount to send: 12.500.000 ₫");

    fireEvent.click(screen.getByRole("checkbox"));
    expect(line.textContent).toBe("");
    expect(document.querySelector("[aria-live=polite]")).toBe(line);
  });

  it("names the amount it will send as a description of the field, for a person who comes back to it", () => {
    renderDialog();
    const amount = screen.getByLabelText(/^Price/) as HTMLInputElement;
    expect(amount.getAttribute("aria-describedby")).toBeNull();

    fireEvent.change(amount, { target: { value: "12.500" } });
    const line = document.querySelector("[aria-live=polite]") as HTMLElement;
    expect(line.id).not.toBe("");
    expect(amount.getAttribute("aria-describedby")).toBe(line.id);
  });

  it("drops the refusal of an amount once the person changes it, so it never stands beside the amount to send", async () => {
    renderDialog();
    const amount = screen.getByLabelText(/^Price/) as HTMLInputElement;
    fireEvent.change(amount, { target: { value: "12,5" } });
    fireEvent.click(document.querySelector("button[type=submit]") as HTMLButtonElement);
    await vi.waitFor(() => expect(amount.getAttribute("aria-invalid")).toBe("true"));

    fireEvent.change(amount, { target: { value: "12.500" } });
    expect(amount.getAttribute("aria-invalid")).not.toBe("true");
    // The other fields keep theirs: nothing about them changed.
    expect(document.querySelectorAll("[aria-invalid=true]").length).toBeGreaterThan(0);

    fireEvent.change(amount, { target: { value: "12,5" } });
    expect(amount.getAttribute("aria-invalid")).toBe("true");
    // Without a price the text is not sent, so nothing is wrong with it.
    fireEvent.click(screen.getByLabelText("No price until confirmed"));
    expect(amount.getAttribute("aria-invalid")).not.toBe("true");
  });
});
