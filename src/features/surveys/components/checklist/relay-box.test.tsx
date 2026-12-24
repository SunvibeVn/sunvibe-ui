import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionSnapshot } from "@/features/auth/client";
import { tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";

import { contextOf } from "../../lib/checklist/correction-rule";
import { A, B, C, emptyContent, ownerMeta, siteMeta, sourced, viewOf } from "../../lib/checklist/fixtures.test-support";
import { NO_LOCKS } from "../../lib/checklist/page-state";
import { spaceCodes } from "../../lib/checklist/readiness-view";
import type { ChecklistView } from "../../types";

vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  useSession: (): SessionSnapshot => ({ status: "signed-in", user: { userId: A } }) as SessionSnapshot,
}));

import { AmenitiesPanel } from "./amenities-panel";
import { ChecklistProvider } from "./checklist-context";
import { pageController } from "./media-fixtures.test-support";
import { SafetyPanel } from "./safety-panel";
import { TermsPanel } from "./terms-panel";

// Who sees the box "How it reached you" of a stored statement (survey-checklist W16-45): a field, an item and a risk.
const TOLD = "Told in the office";
const SAID = `Owner said on 20/10/2026 (heard by Binh Leader; passed on: ${TOLD})`;
const HEARD = { confirmedOn: "2026-10-20", receivedByUserId: B, relayBasis: TOLD };

/** The checklist with a house rule, a bed and a risk's fix report that B heard; `enteredBy` entered all three. */
function stored(enteredBy: string): ChecklistView {
  const content = emptyContent("PARTS");
  const meta = ownerMeta(B, "2026-10-20", enteredBy);
  Object.assign(content.terms.common ?? {}, { houseRules: { ...sourced("VALUE", "No smoking", "OWNER_STATED", HEARD), meta } });
  content.amenities.sharedItems = [{ code: "BED", presence: "YES", source: "OWNER_STATED", ...HEARD, meta }] as never;
  const risk = {
    hazardId: "H1",
    spaceId: null,
    previous: null,
    description: "Loose rail",
    severity: "MINOR",
    status: "OWNER_REPORTED_FIXED",
    statusNote: "Fixed",
    ownerReportedOn: "2026-10-20",
    receivedByUserId: B,
    receivedByName: "Binh Leader",
    relayBasis: TOLD,
    meta: siteMeta({ enteredByUserId: enteredBy }),
  };
  content.safety.hazards = { state: "VALUE", naReason: null, meta: siteMeta(), value: [risk] } as never;
  return viewOf(content);
}

function open(Panel: ComponentType, enteredBy: string, userId = A) {
  const view = stored(enteredBy);
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <ChecklistProvider value={pageController({ userId, view, ctx: contextOf(view), locks: NO_LOCKS, spaceCodes: spaceCodes(view) })}>
        <Panel />
      </ChecklistProvider>
    </NextIntlClientProvider>,
  );
}
const box = () => screen.queryByRole<HTMLTextAreaElement>("textbox", { name: /^How it reached you/ });
const change = (name: RegExp, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });

beforeEach(() => tabDrafts.resetFor(null));
afterEach(() => tabDrafts.resetFor(null));

describe.each([
  ["field", TermsPanel, /^Date the owner said it/],
  ["item", AmenitiesPanel, /^Date the owner said it/],
  ["risk", SafetyPanel, new RegExp(`^${en.OwnerLeads.checklist.fields.ownerReportedOn}`)],
] as const)("the box How it reached you of a stored %s (survey-checklist W16-45)", (name, Panel, date) => {
  it("ownStatement_isOpen_withTheStoredText", () => {
    open(Panel, A);
    expect(box()?.value).toBe(TOLD);
  });

  it("anotherPersons_isALine_andOpensEmptyWhenTheDateChanges", () => {
    open(Panel, B);
    expect(box()).toBeNull();
    expect(screen.getByText(SAID)).toBeTruthy();
    change(date, "2026-10-19");
    expect(box()?.value).toBe("");
  });

  it("anotherAccountAtTheSameTab_seesTheLine", () => {
    open(Panel, A, C);
    expect(box()).toBeNull();
    expect(screen.getByText(SAID)).toBeTruthy();
  });

  it("ownStatement_theDateChanges", () => {
    open(Panel, A);
    change(date, "2026-10-19");
    // A risk names who last changed anything of it, so its box asks again.
    expect(box()?.value).toBe(name === "risk" ? "" : TOLD);
  });
});

describe("a stored fix report in Edit (survey-checklist W16-45)", () => {
  it("fixReport_standsBesideTheOnSiteLine", () => {
    open(SafetyPanel, B);
    const lines = [...(screen.getByText(SAID).parentElement?.children ?? [])].map((line) => line.textContent);
    expect(lines.slice(0, 2)).toEqual(["Seen on site at survey #1 by Anh Sale, 23/10/2026", SAID]);
  });

  it("risk_anotherDescription_asksNothing", () => {
    open(SafetyPanel, B);
    change(new RegExp(`^${en.OwnerLeads.checklist.fields.hazardDescription}`), "Loose rail on the stairs");
    expect(box()).toBeNull();
  });
});
