import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import type { LeadSummary } from "@/features/lead-shared";
import en from "@/i18n/messages/en.json";

import { type LeadSelection, selectable } from "../lib/lead-selection-state";

import { LeadCards } from "./lead-cards";

// Pin of today's cards (acquisition-owner-lead-bulk-assign M-18): the render "My Leads" uses, with no other prop.
const ASSIGNED: LeadSummary = {
  id: "01JE2EHEAD0000000000000007",
  requestCode: "SV-AAAA-0007",
  contactName: "Nguyen Van A",
  wardName: "Hải Châu",
  intent: "SALE",
  propertyType: "HOUSE",
  status: "ASSIGNED",
  createdAt: "2026-11-01T02:00:00Z",
  lastActivityAt: "2026-11-02T03:00:00Z",
  version: 1,
  assignedUserId: "u-sale",
};

const REJECTED: LeadSummary = {
  id: "01JE2EHEAD0000000000000011",
  requestCode: "SV-AAAA-0011",
  contactName: "Tran Thi B",
  wardName: "Sơn Trà",
  intent: "LONG_TERM_RENT",
  propertyType: "VILLA",
  status: "REJECTED",
  createdAt: "2026-11-03T02:00:00Z",
  lastActivityAt: "2026-11-04T03:00:00Z",
  version: 3,
  assignedUserId: null,
};

/** When the list was read. */
const READ_AT = Date.parse("2026-11-05T00:00:00Z");

function renderCards(leads: readonly LeadSummary[]) {
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <LeadCards leads={leads} readAt={READ_AT} />
    </NextIntlClientProvider>,
  );
}

describe("LeadCards", () => {
  it("shows one card per lead with its code, its status label and a View link to the lead", () => {
    renderCards([ASSIGNED, REJECTED]);

    const cards = screen.getAllByRole("listitem");
    expect(cards).toHaveLength(2);
    for (const [card, lead, status] of [
      [cards[0], ASSIGNED, en.OwnerLeads.status.ASSIGNED],
      [cards[1], REJECTED, en.OwnerLeads.status.REJECTED],
    ] as const) {
      expect(within(card).getByText(lead.requestCode ?? "")).toBeTruthy();
      expect(within(card).getByText(status)).toBeTruthy();
      const link = within(card).getByRole("link", { name: `View ${lead.requestCode}` });
      expect(link.getAttribute("href")).toBe(`/workspace/owner-leads/${lead.id}`);
    }
  });

  it("has no checkbox", () => {
    renderCards([ASSIGNED, REJECTED]);

    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

// "All Leads" passes a selection (acquisition-owner-lead-bulk-assign AC-14, D-7): a box in the header of each open card.
describe("LeadCards with a selection", () => {
  /** Renders "All Leads" cards; the returned list records the ids `onToggle` was called with. */
  function renderSelectable(selected: LeadSelection, disabled = false) {
    const toggled: string[] = [];
    const onToggle = (leadId: string) => {
      toggled.push(leadId);
    };
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <LeadCards leads={[ASSIGNED, REJECTED]} readAt={READ_AT} selection={{ selected, onToggle, disabled }} />
      </NextIntlClientProvider>,
    );
    return toggled;
  }

  it("puts a box named for the code in the header of the open card only, before the code", () => {
    renderSelectable([]);

    const [openCard, closedCard] = screen.getAllByRole("listitem");
    const box = within(openCard).getByRole("checkbox", { name: "Select SV-AAAA-0007" }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    const code = within(openCard).getByText(ASSIGNED.requestCode ?? "");
    expect(box.compareDocumentPosition(code) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(closedCard).queryByRole("checkbox")).toBeNull();
    expect(within(openCard).getByText(en.OwnerLeads.status.ASSIGNED)).toBeTruthy();
  });

  it("shows the selected card checked and tells which card was clicked", () => {
    const toggled = renderSelectable([selectable(ASSIGNED)!]);

    const box = screen.getByRole("checkbox", { name: "Select SV-AAAA-0007" }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    box.click();
    expect(toggled).toEqual([ASSIGNED.id]);
  });

  it("disables the boxes while an assignment runs", () => {
    renderSelectable([], true);

    expect((screen.getByRole("checkbox", { name: "Select SV-AAAA-0007" }) as HTMLInputElement).disabled).toBe(true);
  });
});

describe("LeadCards, the call-back in NOTE (acquisition-owner-lead-queue-ui DS-13)", () => {
  it("note_callBackAndDuplicate_callBackFirst", () => {
    const withCallBack = (nextActionAt: string | undefined, possibleDuplicate: boolean): LeadSummary => ({ ...ASSIGNED, nextActionAt, possibleDuplicate });
    renderCards([
      withCallBack("2026-11-04T02:00:00Z", true),
      withCallBack("2026-12-24T02:00:00Z", false),
      withCallBack(undefined, true),
      withCallBack(undefined, false),
    ]);
    const notes = screen.getAllByText(en.OwnerLeads.list.columns.note).map((term) => term.nextElementSibling?.firstElementChild as HTMLElement);
    expect(notes.map((note) => [...note.children].map((part) => part.textContent))).toEqual([
      ["Overdue call-back 04/11/2026 09:00", "Potential Duplicate"],
      ["Call back 24/12/2026 09:00"],
      ["Potential Duplicate"],
      ["—"],
    ]);
    // The words say that it is overdue; the colour only repeats it.
    expect(notes[0].children[0].className).toContain("warning");
    expect(notes[1].children[0].className).not.toContain("warning");
  });
});
