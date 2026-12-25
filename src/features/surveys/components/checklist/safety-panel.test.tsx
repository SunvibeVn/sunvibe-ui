import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionSnapshot } from "@/features/auth/client";
import { tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";

import { checklistDraftKey, readChecklistDraft } from "../../lib/checklist/checklist-draft";
import { contextOf } from "../../lib/checklist/correction-rule";
import { A, emptyContent, siteMeta, viewOf } from "../../lib/checklist/fixtures.test-support";
import { NO_LOCKS } from "../../lib/checklist/page-state";
import { spaceCodes } from "../../lib/checklist/readiness-view";
import { unitKey } from "../../lib/checklist/units";
import type { ChecklistView } from "../../types";

vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  useSession: (): SessionSnapshot => ({ status: "signed-in", user: { userId: A } }) as SessionSnapshot,
}));

import { type ChecklistController, ChecklistProvider } from "./checklist-context";
import { pageController } from "./media-fixtures.test-support";
import { SafetyPanel } from "./safety-panel";

const fields = en.OwnerLeads.checklist.fields;
const NOT_CHECKED = en.OwnerLeads.checklist.states.UNKNOWN;

/** The checklist with the stored list of risks: "None seen", or not checked. */
function stored(list: "NONE" | "UNKNOWN"): ChecklistView {
  const content = emptyContent("PARTS");
  if (list === "NONE") content.safety.hazards = { state: "VALUE", value: [], naReason: null, meta: siteMeta() } as never;
  return viewOf(content);
}

const page = (view: ChecklistView): ChecklistController =>
  pageController({ view, ctx: contextOf(view), locks: NO_LOCKS, spaceCodes: spaceCodes(view) });

function openPanel(view: ChecklistView) {
  const controller = page(view);
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <ChecklistProvider value={controller}>
        <SafetyPanel />
      </ChecklistProvider>
    </NextIntlClientProvider>,
  );
  return () => readChecklistDraft(tabDrafts.get(checklistDraftKey({ ...controller, group: "safety" })) ?? "");
}

const choices = () => within(screen.getByRole("radiogroup", { name: fields.hazards }));
const choice = (name: string) => choices().getByRole<HTMLInputElement>("radio", { name });

beforeEach(() => tabDrafts.resetFor(null));
afterEach(() => tabDrafts.resetFor(null));

describe("SafetyPanel, the three choices of the risks (survey-checklist spec 6.2)", () => {
  it("riskChoice_none_writesListWithoutEntries", () => {
    const draft = openPanel(stored("UNKNOWN"));
    fireEvent.click(choice(fields.hazardsNone));
    expect(draft()?.edits).toEqual({ [unitKey.hazardList]: { state: "VALUE", naReason: null } });
  });

  it("riskChoice_unknown_writesUnknown", () => {
    const draft = openPanel(stored("NONE"));
    fireEvent.click(choice(NOT_CHECKED));
    expect(draft()?.edits).toEqual({ [unitKey.hazardList]: { state: "UNKNOWN", naReason: null } });
  });

  it("riskChoice_list_addsAnEntry", () => {
    const draft = openPanel(stored("UNKNOWN"));
    fireEvent.click(choice(fields.hazardsList));
    const edits = Object.entries(draft()?.edits ?? {});
    expect(edits).toHaveLength(1);
    const [key, entry] = edits[0];
    expect(key).toBe(unitKey.hazard((entry as { hazardId: string }).hazardId));
    expect(entry).toMatchObject({ description: "", severity: "UNCLASSIFIED", status: "OPEN" });
    expect(draft()?.created).toEqual([key]);
  });

  it.each(["NONE", "UNKNOWN"] as const)("addRisk_afterNoneOrUnknown_makesTheList: %s", (list) => {
    openPanel(stored(list));
    expect(choice(fields.hazardsList).checked).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: en.OwnerLeads.checklist.safety.addHazard }));
    expect(choice(fields.hazardsList).checked).toBe(true);
  });
});

describe("SafetyPanel, the last risk removed (survey-checklist AS-D2)", () => {
  it("lastRiskRemoved_noChoiceIsChosen_noneSeenIsTaken", () => {
    const content = emptyContent("PARTS");
    const risk = { hazardId: "H1", spaceId: null, previous: null, description: "Loose rail", severity: "MINOR", status: "OPEN", statusNote: null, ownerReportedOn: null, receivedByUserId: null, relayBasis: null };
    content.safety.hazards = { state: "VALUE", value: [{ ...risk, meta: siteMeta() }], naReason: null, meta: siteMeta() } as never;
    const draft = openPanel(viewOf(content));
    expect(choice(fields.hazardsList).checked).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: en.OwnerLeads.checklist.safety.removeHazard }));
    expect(choices().getAllByRole<HTMLInputElement>("radio").filter((radio) => radio.checked)).toEqual([]);

    fireEvent.click(choice(fields.hazardsNone));
    expect(choice(fields.hazardsNone).checked).toBe(true);
    expect(draft()?.edits).toEqual({ [unitKey.hazard("H1")]: null, [unitKey.hazardList]: { state: "VALUE", naReason: null } });
  });
});

describe("SafetyPanel, a choice that a risk took back (survey-checklist AS-7e)", () => {
  function withRisk(): ChecklistView {
    const content = emptyContent("PARTS");
    const risk = { hazardId: "H1", spaceId: null, previous: null, description: "Loose rail", severity: "MINOR", status: "OPEN", statusNote: null, ownerReportedOn: null, receivedByUserId: null, relayBasis: null };
    content.safety.hazards = { state: "VALUE", value: [{ ...risk, meta: siteMeta() }], naReason: null, meta: siteMeta() } as never;
    return viewOf(content);
  }
  const REMOVED = { [unitKey.hazard("H1")]: null };

  it.each<[string, () => ChecklistView, string, string[], object | undefined]>([
    ["noneSeenOverARisk", withRisk, fields.hazardsNone, [], REMOVED],
    ["notCheckedOverARisk", withRisk, NOT_CHECKED, [], REMOVED],
    ["noneSeenOverNotChecked", () => stored("UNKNOWN"), fields.hazardsNone, [NOT_CHECKED], undefined],
    ["notCheckedOverNoneSeen", () => stored("NONE"), NOT_CHECKED, [fields.hazardsNone], undefined],
  ])("takenBackChoice_riskRemoved_%s_showsWhatIsStored", (_name, view, chosen, shown, edits) => {
    const draft = openPanel(view());
    fireEvent.click(choice(chosen));
    fireEvent.click(screen.getByRole("button", { name: en.OwnerLeads.checklist.safety.addHazard }));
    expect(choice(fields.hazardsList).checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: en.OwnerLeads.checklist.safety.removeHazard }));
    const names = [fields.hazardsList, fields.hazardsNone, NOT_CHECKED].filter((name) => choice(name).checked);
    expect(names).toEqual(shown);
    expect(draft()?.edits).toEqual(edits);
  });
});
