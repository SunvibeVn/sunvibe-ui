import { act, renderHook } from "@testing-library/react";
import { Activity, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionSnapshot } from "@/features/auth/client";
import { tabDrafts } from "@/features/lead-shared/client";

import { checklistDraftKey, checklistUnansweredKey, readChecklistDraft, writeChecklistDraft, writeUnanswered } from "../../lib/checklist/checklist-draft";
import { contextOf } from "../../lib/checklist/correction-rule";
import { A, B, emptyContent, ownerMeta, sourced, viewOf } from "../../lib/checklist/fixtures.test-support";
import { NO_LOCKS } from "../../lib/checklist/page-state";
import { unitKey } from "../../lib/checklist/units";

vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  useSession: (): SessionSnapshot => ({ status: "signed-in", user: { userId: A } }) as SessionSnapshot,
}));

import { inChecklist, pageController } from "./media-fixtures.test-support";
import { usePanel } from "./use-panel";

const RULES = unitKey.commonTerm("houseRules");
const HEARD = sourced("VALUE", "No smoking", "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: B, relayBasis: "Told in the office" });

const RISK = unitKey.hazard("H1");
const REPORTED = {
  hazardId: "H1",
  spaceId: null,
  previous: null,
  description: "Loose rail",
  severity: "MINOR",
  status: "OWNER_REPORTED_FIXED",
  statusNote: "Fixed",
  ownerReportedOn: "2026-10-20",
  receivedByUserId: B,
  relayBasis: "Told in the office",
};

/** House rules (G8) and a risk's fix report (G5) that B heard, edited by A one change after the other. */
function open(group: "terms" | "safety", key: string, enteredBy = B) {
  const content = emptyContent("PARTS");
  const meta = ownerMeta(B, "2026-10-20", enteredBy);
  Object.assign(content.terms.common ?? {}, { houseRules: { ...HEARD, meta } });
  content.safety.hazards = { state: "VALUE", naReason: null, meta, value: [{ ...REPORTED, meta }] } as never;
  const view = viewOf(content);
  const page = pageController({ view, ctx: contextOf(view), locks: NO_LOCKS });
  let mode: "visible" | "hidden" = "visible";
  const wrapper = ({ children }: { children: ReactNode }) => <Activity mode={mode}>{inChecklist(children, null, page)}</Activity>;
  const { result, rerender } = renderHook(() => usePanel(group), { wrapper });
  const unit = () => result.current.units.get(key) as Record<string, unknown>;
  return {
    unit,
    page,
    edits: () => result.current.edits,
    /** A page that is left stays mounted and hidden; Back shows it again. */
    show: (visible: boolean) => {
      mode = visible ? "visible" : "hidden";
      act(() => rerender());
    },
    edit: (patch: Record<string, unknown>) => act(() => result.current.setUnit(key, { ...unit(), ...patch })),
    /** "Save mine on top": the edits stand on the version on screen. */
    saveMine: () => act(() => result.current.replaceDraft(result.current.version, result.current.edits)),
  };
}

/** A field the person is in, and the next one. */
function focusFields() {
  document.body.append(document.createElement("input"), document.createElement("input"));
  const [field, next] = document.body.querySelectorAll<HTMLInputElement>("body > input");
  field.focus();
  return { field, next };
}

beforeEach(() => tabDrafts.resetFor(null));
afterEach(() => {
  tabDrafts.resetFor(null);
  document.body.replaceChildren();
});

describe("usePanel, how a statement reached the person (survey-checklist A-18)", () => {
  it("relay_typedThroughTheStoredValue_isTheTypedText", () => {
    const panel = open("terms", RULES);
    focusFields();
    panel.edit({ value: "No smoking in rooms" });
    panel.edit({ relayBasis: "Her message" });
    panel.edit({ value: "No smoking " });
    expect(panel.edits()).toEqual({});
    panel.edit({ value: "No smoking indoors" });
    expect(panel.unit()).toMatchObject({ value: "No smoking indoors", relayBasis: "Her message" });
  });

  it("relay_fieldLeftWhilePutBack_forgetsTheTypedText", () => {
    const panel = open("terms", RULES);
    const { next } = focusFields();
    panel.edit({ value: "No smoking in rooms", relayBasis: "Her message" });
    panel.edit({ value: "No smoking" });
    next.focus();
    panel.edit({ value: "No pets", confirmedOn: "2026-10-23" });
    expect(panel.unit()).toMatchObject({ value: "No pets", relayBasis: null });
  });

  it("relay_reportPutBack_anotherFieldOfTheRisk_leavesTheReportAsStored", () => {
    const panel = open("safety", RISK);
    const { next } = focusFields();
    panel.edit({ ownerReportedOn: "2026-10-23", relayBasis: "Her message" });
    panel.edit({ ownerReportedOn: "2026-10-20" });
    expect(panel.edits()).toEqual({});
    next.focus();
    panel.edit({ description: "Loose rail on the stairs" });
    expect(panel.unit()).toMatchObject({ description: "Loose rail on the stairs", relayBasis: "Told in the office" });
  });

  it.each(["nothing", "the page around it"])("relay_putBackWhile_%s_hasTheFocus_keepsNoText", (focused) => {
    // A browser may give a clicked select no focus, or give it to the page's <main tabIndex={-1}>.
    const panel = open("safety", RISK);
    const main = document.createElement("main");
    main.tabIndex = -1;
    document.body.append(main);
    if (focused !== "nothing") main.focus();
    expect(document.activeElement).toBe(focused === "nothing" ? document.body : main);
    panel.edit({ severity: "IMPORTANT", relayBasis: "Her message" });
    panel.edit({ severity: "MINOR" });
    panel.edit({ description: "Loose rail on the stairs" });
    expect(panel.unit()).toMatchObject({ description: "Loose rail on the stairs", relayBasis: "Told in the office" });
  });

  it("relay_panelHiddenWhilePutBack_forgetsTheTypedText", () => {
    const panel = open("terms", RULES);
    focusFields();
    panel.edit({ value: "No smoking in rooms", relayBasis: "Her message" });
    panel.edit({ value: "No smoking" });
    panel.show(false);
    panel.show(true);
    panel.edit({ value: "No pets" });
    expect(panel.unit()).toMatchObject({ value: "No pets", relayBasis: null });
  });

  it("relay_ownStatement_opensWithTheStoredText_andAnotherOnesEmpty", () => {
    const change = (enteredBy: string) => {
      tabDrafts.resetFor(null);
      const panel = open("terms", RULES, enteredBy);
      panel.edit({ value: "No pets" });
      return panel.unit().relayBasis;
    };
    expect(change(A)).toBe("Told in the office");
    expect(change(B)).toBeNull();
  });

  it("relay_ownStatement_theTextAlone_isAnEdit", () => {
    const panel = open("terms", RULES, A);
    panel.edit({ relayBasis: "Told in the office, then by phone" });
    expect(panel.edits()).toEqual({ [RULES]: { ...HEARD, relayBasis: "Told in the office, then by phone" } });
  });

  it("relay_ofARiskThatNamesTheUser_meAndBackWhileItsTextIsOnTheWay_isEmpty", () => {
    // The risk names A for another change of it: the stored words can be someone else's.
    const panel = open("safety", RISK, A);
    const sent = { ...REPORTED, relayBasis: "Her message" };
    const save = { id: "S1", group: "safety", body: {}, cascade: false, pressed: true, sent: { edits: { [RISK]: sent }, created: [] }, versions: { safety: 1 }, notBefore: 0 };
    panel.edit({ relayBasis: "Her message" });
    act(() => tabDrafts.set(checklistUnansweredKey(panel.page), writeUnanswered(save as never)));
    panel.edit({ receivedByUserId: A, relayBasis: null });
    panel.edit({ receivedByUserId: B });
    expect(panel.unit()).toEqual({ ...REPORTED, relayBasis: null });
  });

  it.each(["its own", "a cascading"])("relay_openConflictBehind_%s_saveWithoutAnAnswer_staysWhenAnotherFieldChanges", (kind) => {
    // The compare view is away until the answer; the text still waits for the choice in it.
    const panel = open("safety", RISK);
    const typed = { ...REPORTED, relayBasis: "Her message" };
    const cascade = kind === "a cascading";
    const group = cascade ? "identification" : "safety";
    const sent = { edits: cascade ? {} : { [RISK]: { ...typed, ownerReportedOn: "2026-10-21" } }, created: [] };
    const save = { id: "S1", group, body: {}, cascade, pressed: true, sent, versions: { [group]: 0 }, notBefore: 0 };
    act(() => {
      tabDrafts.set(checklistDraftKey({ ...panel.page, group: "safety" }), writeChecklistDraft(0, { [RISK]: typed }, []));
      tabDrafts.set(checklistUnansweredKey(panel.page), writeUnanswered(save as never));
    });
    panel.edit({ description: "Loose rail on the stairs" });
    expect(panel.unit()).toEqual({ ...typed, description: "Loose rail on the stairs" });
  });

  it("relay_putBackWhileTheScreenIsOlderThanTheDraft_leavesNoHiddenText", () => {
    // The page was opened again and its first read is older than the answer the draft stands on: no conflict.
    const panel = open("safety", RISK);
    const typed = { ...REPORTED, ownerReportedOn: "2026-10-21", relayBasis: "Her message" };
    act(() => tabDrafts.set(checklistDraftKey({ ...panel.page, group: "safety" }), writeChecklistDraft(9, { [RISK]: typed }, [])));
    panel.edit({ ownerReportedOn: REPORTED.ownerReportedOn });
    expect(panel.edits()).toEqual({});
  });

  describe("the parts of a risk that the user has touched (SV-465)", () => {
    /** An edit typed on an older version than the screen's. */
    const olderEdit = (touched: string[], typed: Record<string, unknown>) => {
      const panel = open("safety", RISK);
      const key = checklistDraftKey({ ...panel.page, group: "safety" });
      act(() => tabDrafts.set(key, writeChecklistDraft(0, { [RISK]: { ...REPORTED, ...typed } }, [], { [RISK]: touched } as never)));
      return { ...panel, draft: () => readChecklistDraft(tabDrafts.get(key) ?? "") };
    };
    const OLDER = { status: "OPEN", statusNote: null, ownerReportedOn: null, receivedByUserId: null, relayBasis: null };

    it("conflict_theUntouchedReport_isTheStoredOneOnScreen", () => {
      const panel = olderEdit(["description"], { ...OLDER, description: "Loose rail upstairs" });
      expect(panel.unit()).toEqual({ ...REPORTED, description: "Loose rail upstairs" });
      expect(panel.edits()).toEqual({ [RISK]: { ...REPORTED, description: "Loose rail upstairs" } });
    });

    it("conflict_anUntouchedPartSetToItsOldValue_isTouched", () => {
      const panel = olderEdit(["description"], { severity: "IMPORTANT", description: "Loose rail upstairs" });
      panel.edit({ severity: "IMPORTANT" });
      expect(panel.unit()).toMatchObject({ severity: "IMPORTANT" });
      expect(panel.draft()?.touched).toEqual({ [RISK]: ["description", "severity"] });
      expect(panel.draft()?.version).toBe(0);
    });

    it("saveMine_namesTheTouchedParts_forTheNextConflict", () => {
      const panel = olderEdit(["description"], { ...OLDER, description: "Loose rail upstairs" });
      panel.saveMine();
      expect(panel.draft()).toMatchObject({ version: 1, touched: { [RISK]: ["description"] } });
    });

    it("conflict_aPartTypedBackToItsOldText_isNotSwappedForTheNewer", () => {
      // "Loose" was stored when the edit began; "Loose rail" is stored now.
      const panel = olderEdit(["description"], { description: "Loose r" });
      panel.edit({ description: "Loose" });
      expect(panel.unit()).toMatchObject({ description: "Loose" });
    });

    it("edit_namesItsPart_andGoesWhenItIsPutBack", () => {
      const panel = open("safety", RISK);
      const key = checklistDraftKey({ ...panel.page, group: "safety" });
      panel.edit({ description: "Loose rail upstairs" });
      expect(readChecklistDraft(tabDrafts.get(key) ?? "")?.touched).toEqual({ [RISK]: ["description"] });
      panel.edit({ description: "Loose rail" });
      expect(tabDrafts.get(key) ?? "").toBe("");
    });

    it.each([
      ["theVersionItWasSentFrom", 1, ["description", "severity"]],
      // A read showed a newer version: what differs from the sent risk there is not the user's doing.
      ["aNewerVersion", 0, ["severity"]],
    ])("saveOut_onScreenIs_%s_touchedParts", (_name, sentFrom, touched) => {
      const panel = open("safety", RISK);
      const sent = { edits: { [RISK]: { ...REPORTED, description: "Loose rail upstairs" } }, created: [] };
      const save = { id: "S1", group: "safety", body: {}, cascade: false, pressed: true, sent, versions: { safety: sentFrom }, notBefore: 0 };
      act(() => tabDrafts.set(checklistUnansweredKey(panel.page), writeUnanswered(save as never)));
      panel.edit({ severity: "IMPORTANT" });
      const key = checklistDraftKey({ ...panel.page, group: "safety" });
      expect(readChecklistDraft(tabDrafts.get(key) ?? "")?.touched).toEqual({ [RISK]: touched });
      // Its answer is older than this edit then, so it does not settle it.
      expect(readChecklistDraft(tabDrafts.get(key) ?? "")?.newer).toEqual(sentFrom === 1 ? undefined : [RISK]);
    });
  });

  it("relay_windowLeftWhilePutBack_keepsTheTypedText", () => {
    const panel = open("terms", RULES);
    const { field } = focusFields();
    panel.edit({ value: "No smoking in rooms", relayBasis: "Her message" });
    panel.edit({ value: "No smoking" });
    // The window lost the focus, the page did not: the field is still the active one.
    field.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    expect(document.activeElement).toBe(field);
    panel.edit({ value: "No smoking indoors" });
    expect(panel.unit()).toMatchObject({ value: "No smoking indoors", relayBasis: "Her message" });
  });
});
