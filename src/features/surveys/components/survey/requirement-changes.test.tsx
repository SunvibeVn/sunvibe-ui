import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";

import type { LeadDetail } from "@/features/lead-shared";
import en from "@/i18n/messages/en.json";

import { RequirementChanges } from "./requirement-changes";

type Changes = NonNullable<LeadDetail["intentChanges"]>;

/** As the lead gives them: oldest first. */
const CHANGES: Changes = [
  {
    fromIntent: "LONG_TERM_RENT",
    toIntent: "SHORT_TERM_RENT",
    fromAskingPrice: { amount: 12_000_000, currency: "VND", unit: "MONTH" },
    toAskingPrice: { amount: 1_250_000, currency: "VND", unit: "NIGHT" },
    newIntentCycle: 2,
    reason: "Wants guests in the summer",
    basis: { confirmedOn: "2026-10-20", text: "Call with the owner" },
    actorName: "Anh Sale",
    occurredAt: "2026-10-21T02:00:00Z",
  },
  {
    fromIntent: "SHORT_TERM_RENT",
    toIntent: "LONG_TERM_RENT",
    fromAskingPrice: { amount: 1_250_000, currency: "VND", unit: "NIGHT" },
    toAskingPrice: null,
    newIntentCycle: 3,
    reason: "The season is over",
    basis: { confirmedOn: "2026-11-02", text: "Message of the owner" },
    actorName: "Binh Leader",
    occurredAt: "2026-11-03T03:30:00Z",
  },
  {
    fromIntent: "LONG_TERM_RENT",
    toIntent: "SHORT_TERM_RENT",
    fromAskingPrice: null,
    toAskingPrice: null,
    newIntentCycle: 4,
    reason: "Changed their mind",
    basis: { confirmedOn: "2026-11-10", text: "Met at the house" },
    actorName: null,
    occurredAt: "2026-11-11T04:15:00Z",
  },
];

const show = (changes: Changes) =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <RequirementChanges changes={changes} />
    </NextIntlClientProvider>,
  );
/** Of every row: the requirement with its cycle, then price, reason, owner agreement, and who recorded it when. */
const rows = () =>
  screen
    .getAllByRole("listitem")
    .map((row) => [row.querySelector("p")?.textContent, ...[...row.querySelectorAll("dd")].map((cell) => cell.textContent)]);

describe("RequirementChanges (survey-schedule US-5)", () => {
  it("requirementChanges_threeChanges_newestFirstWithAllTheirValues", () => {
    show(CHANGES);
    expect(screen.getByRole("heading", { name: "Requirement changes" })).toBeTruthy();
    expect(rows()).toEqual([
      [
        "Long-term rental → Short-term rentalRequirement cycle 4",
        "No price → No price",
        "Changed their mind",
        "10/11/2026: Met at the house",
        "Unknown · 11/11/2026 11:15",
      ],
      [
        "Short-term rental → Long-term rentalRequirement cycle 3",
        "1.250.000\u00a0₫/night → No price",
        "The season is over",
        "02/11/2026: Message of the owner",
        "Binh Leader · 03/11/2026 10:30",
      ],
      [
        "Long-term rental → Short-term rentalRequirement cycle 2",
        "12.000.000\u00a0₫/month → 1.250.000\u00a0₫/night",
        "Wants guests in the summer",
        "20/10/2026: Call with the owner",
        "Anh Sale · 21/10/2026 09:00",
      ],
    ]);
  });

  it("requirementChanges_none_showsNothing", () => {
    const { container } = show([]);
    expect(container.innerHTML).toBe("");
  });
});
