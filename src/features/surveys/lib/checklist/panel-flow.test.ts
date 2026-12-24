import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import type { OwnerLeadsKey } from "@/features/lead-shared";
import en from "@/i18n/messages/en.json";

import { compareRows, notKeptText, unitLabel } from "./compare-view";
import { B, C, emptyContent, P1, P2, siteMeta, sourced } from "./fixtures.test-support";
import { inputOfContent, unitsOfInput } from "./group-input";
import { saveFailureEvent } from "./panel-state";
import { unitKey } from "./units";

const translator = createTranslator({ locale: "en", messages: en, namespace: "OwnerLeads" });
const t = (key: OwnerLeadsKey, values?: Record<string, string | number>) => translator(key, values);
const CODES = new Map([
  [P1, "P1"],
  [P2, "P2"],
]);

describe("saveFailureEvent (spec 6.3 for a panel)", () => {
  it("opens the correction box on a 400 that names correction (also for an entry put back, A-29)", () => {
    expect(saveFailureEvent({ kind: "correction-required", fieldErrors: { correction: "x" } })).toEqual({ type: "correction", server: true });
  });

  it("puts the other 400 fields on their paths and keeps the edits", () => {
    expect(saveFailureEvent({ kind: "validation", fieldErrors: { "content.spaces.0.area.value": "x" } })).toEqual({
      type: "invalid",
      problems: { "content.spaces.0.area.value": "server" },
      reason: "server",
    });
    expect(saveFailureEvent({ kind: "form" })).toEqual({ type: "failed", reason: "server" });
  });

  it("says which group changed on a 409 (spec 6.3); the page reads again and the compare view follows", () => {
    expect(saveFailureEvent({ kind: "stale", staleGroup: null })).toEqual({ type: "failed", reason: "stale", staleGroup: null });
    expect(saveFailureEvent({ kind: "stale", staleGroup: "terms" })).toEqual({ type: "failed", reason: "stale", staleGroup: "terms" });
  });

  it("says why a save failed otherwise", () => {
    expect(saveFailureEvent({ kind: "retry" })).toEqual({ type: "failed", reason: "network" });
    expect(saveFailureEvent({ kind: "surveyor-ineligible" })).toEqual({ type: "failed", reason: "ineligible" });
    expect(saveFailureEvent({ kind: "forbidden" })).toEqual({ type: "failed", reason: "forbidden" });
    expect(saveFailureEvent({ kind: "signed-out" })).toEqual({ type: "cancel" });
    // The page stays on screen while the session cannot be restored (SV-191), so the panel says what happened.
    expect(saveFailureEvent({ kind: "unavailable" })).toEqual({ type: "failed", reason: "session" });
  });

  it("failure_refusedForGood_isNotALostConnection", () => {
    // A 413 or an unknown 422 has the class of a lost connection, and no try helps (survey-checklist AS-D7c).
    expect(saveFailureEvent({ kind: "retry" }, true)).toEqual({ type: "failed", reason: "refused" });
    expect(saveFailureEvent({ kind: "stale", staleGroup: null }, true)).toEqual({ type: "failed", reason: "stale", staleGroup: null });
  });
});

describe("compareRows (W16-27: a 409 shows both versions)", () => {
  it("lists each edited unit with the newly saved value next to the user's", () => {
    const content = emptyContent();
    content.dimensions.spaces![0].area = { ...sourced("VALUE", 40, "MEASURED"), meta: siteMeta() } as never;
    const stored = unitsOfInput("dimensions", inputOfContent("dimensions", content.dimensions, { spaces: [P1, P2], scope: "PARTS" }));
    const rows = compareRows({ [unitKey.spaceField("dimensions", P1, "area")]: sourced("VALUE", 35, "MEASURED") }, stored, CODES, t);
    expect(rows).toEqual([{ key: unitKey.spaceField("dimensions", P1, "area"), label: "P1 · Area (m2)", savedNow: "40 m2", yours: "35 m2" }]);
  });

  it("reads a removed entry and an added one", () => {
    const stored = new Map<string, unknown>([[unitKey.otherItem("X1"), { itemId: "X1", label: "Fan", presence: "YES" }]]);
    const rows = compareRows(
      { [unitKey.otherItem("X1")]: null, [unitKey.otherItem("X2")]: { itemId: "X2", label: "Heater", presence: "NO" } },
      stored,
      CODES,
      t,
    );
    expect(rows.map((row) => [row.savedNow, row.yours])).toEqual([
      ["Fan: Yes", "Removed"],
      ["Nothing", "Heater: No"],
    ]);
  });

  it("compareRows_relayTextsDiffer_showsBoth_alsoOfAMovedRisk", () => {
    const report = { hazardId: "H1", description: "Loose rail", status: "OWNER_REPORTED_FIXED", ownerReportedOn: "2026-10-20", receivedByUserId: "U1", statusNote: "Fixed" };
    const key = unitKey.hazard("H1");
    const stored = new Map<string, unknown>([[key, { ...report, spaceId: P1, relayBasis: "Told in the office" }]]);
    const rows = (yours: Record<string, unknown>) => compareRows({ [key]: { ...report, ...yours } }, stored, CODES, t).map((row) => [row.savedNow, row.yours]);
    const [[savedNow, yours]] = rows({ spaceId: P2, relayBasis: "Her message" });
    expect(savedNow).toMatch(/^P1 · Loose rail.* · How it reached you: Told in the office$/);
    expect(yours).toMatch(/^P2 · Loose rail.* · How it reached you: Her message$/);
    // The same text on both sides says nothing.
    expect(rows({ spaceId: P2, relayBasis: "Told in the office" })[0].join()).not.toContain("How it reached you");
  });

  describe("shows whatever \"Save mine on top\" would replace (SV-465)", () => {
    const RISK = unitKey.hazard("H1");
    const OPEN = { hazardId: "H1", spaceId: P1, previous: null, description: "Loose rail", severity: "MINOR", status: "OPEN", statusNote: null, ownerReportedOn: null, receivedByUserId: null, relayBasis: null };
    const REPORT = { status: "OWNER_REPORTED_FIXED", statusNote: "Fixed", ownerReportedOn: "2026-10-20", receivedByUserId: B, relayBasis: "Told in the office" };
    const NAMES = new Map([
      [B, "Binh Leader"],
      [C, "Chi Manager"],
    ]);
    const rowsOf = (key: string, saved: unknown, mine: unknown) =>
      compareRows({ [key]: mine }, new Map([[key, saved]]), CODES, t, (userId) => (userId === null ? null : (NAMES.get(userId) ?? null))).map((row) => [row.label, row.savedNow, row.yours]);

    it("risk_severity_isNamedWhereItDiffers", () => {
      expect(rowsOf(RISK, OPEN, { ...OPEN, description: "Loose rail upstairs", severity: "IMPORTANT" })).toEqual([
        ["P1 · Risks", "Loose rail · Severity: Minor", "Loose rail upstairs · Severity: Important"],
      ]);
    });

    it("risk_reportsOfTwoPeople_areBothShown", () => {
      const mine = { ...OPEN, ...REPORT, ownerReportedOn: "2026-10-21", receivedByUserId: C, relayBasis: null, statusNote: "Fixed with screws" };
      expect(rowsOf(RISK, { ...OPEN, ...REPORT }, mine)).toEqual([
        [
          "P1 · Risks",
          "Loose rail · Status note: Fixed · Owner said on 20/10/2026 (heard by Binh Leader; passed on: Told in the office)",
          "Loose rail · Status note: Fixed with screws · Owner said on 21/10/2026 (heard by Chi Manager)",
        ],
      ]);
    });

    it("risk_aReportOverAnOpenOne_namesTheStatusOfBoth", () => {
      expect(rowsOf(RISK, { ...OPEN, ...REPORT }, { ...OPEN, spaceId: P2 })).toEqual([
        [
          "Risks",
          "P1 · Loose rail · Status: Owner says fixed · Status note: Fixed · Owner said on 20/10/2026 (heard by Binh Leader; passed on: Told in the office)",
          "P2 · Loose rail · Status: Open",
        ],
      ]);
    });

    it("risk_aReportWithoutADate_namesWhoHeardIt", () => {
      const mine = { ...OPEN, ...REPORT, ownerReportedOn: null };
      expect(rowsOf(RISK, { ...OPEN, ...REPORT, receivedByUserId: C }, mine)[0][2]).toBe("Loose rail · Who heard it: Binh Leader · How it reached you: Told in the office");
    });

    it("risk_removed_showsEveryPartThatSaysSomething", () => {
      expect(rowsOf(RISK, { ...OPEN, severity: "UNCLASSIFIED" }, null)).toEqual([["P1 · Risks", "Loose rail", "Removed"]]);
      expect(rowsOf(RISK, { ...OPEN, ...REPORT, previous: { checklistId: "C1", hazardId: "H0" } }, null)).toEqual([
        [
          "P1 · Risks",
          "Loose rail · Severity: Minor · Status: Owner says fixed · Status note: Fixed · Owner said on 20/10/2026 (heard by Binh Leader; passed on: Told in the office)",
          "Removed",
        ],
      ]);
    });

    it("risks_setToNotChecked_nameEveryStoredOne_alsoOneAddedSince", () => {
      const added = { ...OPEN, hazardId: "H2", spaceId: P2, description: "No light", severity: "UNCLASSIFIED" };
      const stored = new Map<string, unknown>([
        [unitKey.hazardList, { state: "VALUE", naReason: null, none: false }],
        [RISK, OPEN],
        [unitKey.hazard("H2"), added],
      ]);
      const rows = (state: string) =>
        compareRows({ [RISK]: null, [unitKey.hazardList]: { state, naReason: null } }, stored, CODES, t).map((row) => [row.label, row.savedNow, row.yours]);
      expect(rows("UNKNOWN")).toEqual([
        ["P1 · Risks", "Loose rail · Severity: Minor", "Removed"],
        ["Risks", "Risks seen", "Not checked"],
        ["P2 · Risks", "No light", "Removed"],
      ]);
      // "None seen" keeps one that was added since.
      expect(rows("VALUE")).toEqual([
        ["P1 · Risks", "Loose rail · Severity: Minor", "Removed"],
        ["Risks", "Risks seen", "None seen"],
      ]);
    });

    it.each([
      ["noneSeen", { state: "VALUE", naReason: null, none: true }, [["Risks", "None seen", "Risks seen"]]],
      ["notChecked", { state: "UNKNOWN", naReason: null, none: false }, []],
      ["otherRisks", { state: "VALUE", naReason: null, none: false }, []],
    ])("risk_addedOver_%s_namesTheChoiceItReplaces", (_name, list, named) => {
      const added = unitKey.hazard("H2");
      const risk = { [added]: { ...OPEN, hazardId: "H2", severity: "UNCLASSIFIED" } };
      const rows = (edits: Record<string, unknown>, created: string[]) =>
        compareRows(edits, new Map([[unitKey.hazardList, list]]), CODES, t, () => null, created).map((row) => [row.label, row.savedNow, row.yours]);
      expect(rows(risk, [added])).toEqual([["P1 · Risks", "Nothing", "Loose rail"], ...named]);
      // The choice that the user took back by adding the risk is not theirs any more.
      for (const state of ["UNKNOWN", "VALUE"]) {
        expect(rows({ [unitKey.hazardList]: { state, naReason: null }, ...risk }, [added])).toEqual(rows(risk, [added]));
      }
      // Someone else removed the risk that the user edited: the edit is not kept, and the stored choice stays.
      expect(rows(risk, [])).toEqual([["P1 · Risks", "Nothing", "Loose rail"]]);
    });

    const RULES = unitKey.commonTerm("houseRules");
    const said = (value: string, confirmedOn: string, receivedByUserId: string, relayBasis: string | null = null) =>
      sourced("VALUE", value, "OWNER_STATED", { confirmedOn, receivedByUserId, relayBasis });

    it("term_sameWordsSaidLaterToSomeoneElse_namesBothStatements", () => {
      expect(rowsOf(RULES, said("No smoking", "2026-10-21", C, "Her message"), said("No pets", "2026-10-20", B))).toEqual([
        [
          "House rules",
          "No smoking · Owner said on 21/10/2026 (heard by Chi Manager; passed on: Her message)",
          "No pets · Owner said on 20/10/2026 (heard by Binh Leader)",
        ],
      ]);
    });

    it("value_fromAnotherSource_namesBothSources", () => {
      const area = unitKey.spaceField("dimensions", P1, "area");
      expect(rowsOf(area, sourced("VALUE", 40, "MEASURED"), sourced("VALUE", 40, "ESTIMATED"))).toEqual([["P1 · Area (m2)", "40 m2 · Measured", "40 m2 · Estimated"]]);
      // Nothing was recorded: there is nothing to replace.
      expect(rowsOf(area, sourced(), sourced("VALUE", 40, "MEASURED"))).toEqual([["P1 · Area (m2)", "Not checked", "40 m2"]]);
      expect(rowsOf(area, sourced("VALUE", 40, "MEASURED"), sourced())).toEqual([["P1 · Area (m2)", "40 m2 · Measured", "Not checked"]]);
    });

    it("rent_fromTheOwnersForm_namesIt", () => {
      const rent = unitKey.spaceField("terms", P1, "minimumTermMonths");
      expect(rowsOf(rent, sourced("VALUE", 6, "OWNER_FORM"), said(6 as never, "2026-10-20", B))[0].slice(1)).toEqual([
        "6 months · Owner's form",
        "6 months · Owner said on 20/10/2026 (heard by Binh Leader)",
      ]);
    });

    it("item_removed_namesWhereItCameFrom", () => {
      const bed = { code: "BED", presence: "YES", source: "OWNER_STATED", confirmedOn: "2026-10-21", receivedByUserId: C, relayBasis: null };
      expect(rowsOf(unitKey.sharedItem("BED"), bed, null)).toEqual([["Bed", "Bed: Yes · Owner said on 21/10/2026 (heard by Chi Manager)", "Removed"]]);
    });

    it("space_descriptionOfBoth_whereItDiffers", () => {
      const space = { spaceId: P1, code: "P1", location: "Floor 1", description: "Two windows" };
      expect(rowsOf(unitKey.space(P1), space, { ...space, location: "Floor 2", description: null })).toEqual([["P1", "P1 · Floor 1 · Description: Two windows", "P1 · Floor 2"]]);
      expect(rowsOf(unitKey.space(P1), space, null)).toEqual([["P1", "P1 · Floor 1 · Description: Two windows", "Removed"]]);
    });
  });

  it("notKeptText_withATypedText_isOneLineEach", () => {
    const area = { key: unitKey.spaceField("dimensions", P1, "area"), spaceId: P1 };
    const rule = { key: unitKey.sharedItem("BED"), spaceId: null };
    expect(notKeptText([area, rule], CODES, t)).toBe("P1 · Area (m2), Bed");
    expect(notKeptText([{ ...rule, relay: "Her message, then a call" }, area], CODES, t)).toBe("Bed · How it reached you: Her message, then a call\nP1 · Area (m2)");
  });

  it("names units for the Not kept list", () => {
    expect(unitLabel(unitKey.spaceField("terms", P2, "monthlyRent"), CODES, t)).toBe("P2 · Monthly rent (VND)");
    expect(unitLabel(unitKey.override(P1, "water"), CODES, t)).toBe("P1 · Water (Different for this space)");
    expect(unitLabel("condition/sharedKitchen", CODES, t)).toBe("Shared kitchen");
    expect(unitLabel(unitKey.sharedItem("BED"), CODES, t)).toBe("Bed");
  });
});
