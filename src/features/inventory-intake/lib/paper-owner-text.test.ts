import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import en from "@/i18n/messages/en.json";

import type { IntakeBlock, IntakeStatus, PaperOwnerState, PaperRefusalReason, ReadinessReason } from "../types";

import { takesEvidence } from "./intake-steps";
import { INTAKE_STATUS_LABEL, type IntakeKey, READINESS_REASON_LABEL } from "./labels";
import { messageKey, paperStateText, readinessReasonKey, statusKey } from "./paper-owner-text";

const t = createTranslator({ locale: "en", messages: en, namespace: "InventoryIntake" });
const say = (key: IntakeKey | null): string | null => (key === null ? null : t(key as never));

const paper = (state: PaperOwnerState, change: Partial<IntakeBlock> = {}): IntakeBlock => ({
  status: "OWNER_CONFIRMED",
  gate: { ready: true, reasons: [] },
  ownerPath: "PAPER",
  paperOwner: { state },
  ownerState: "NONE",
  ownerCheck: "NONE",
  caseState: "NONE",
  ...change,
});
const words = (block: IntakeBlock) => {
  const { label, detail, next } = paperStateText(block);
  return [say(label), say(detail), say(next)];
};

describe("paperStateText (US-11 AC-4, spec 5.3)", () => {
  it("paperStateText_everyState_labelAndNextStep", () => {
    const rows: [IntakeBlock, string, string][] = [
      [paper("NONE"), "Nothing recorded yet", "Record what the landlord's paper says. Another person then checks it."],
      [paper("CHECK_REQUIRED"), "Waiting for the check", "A manager reads the paper and calls the landlord. Search, target and completion open after that."],
      [
        paper("CHECK_REQUIRED", { status: "COMPLETED" }),
        "Waiting for the check",
        "A manager reads the paper and calls the landlord. The result can be restored after that.",
      ],
      [
        paper("CHECK_REQUIRED", { paperOwner: { state: "CHECK_REQUIRED", documentType: "AUTHORIZATION" } }),
        "Waiting for the check",
        "An authorization can't be accepted yet. The evidence waits until that is possible, or a manager refuses it.",
      ],
      [paper("WITHDRAWN"), "The landlord withdrew this property", "If the landlord wants to go on, record the evidence again."],
      [paper("STOPPED"), "The landlord stopped everything", "If the landlord comes back, record the evidence again. It is checked anew."],
      [paper("RECHECK_REQUIRED"), "The landlord's contact is being checked again", "A manager has to finish that. There is nothing to record now."],
      [paper("PROPERTY_PAUSED"), "This property is paused", "Record the evidence again. A finished result may also wait for a later check on another lead."],
      [paper("CASE_ANSWERED"), "A manager's answer in a duplicate case ended this evidence", "Record the evidence again."],
      [
        paper("CASE_ANSWERED", { status: "COMPLETED" }),
        "A manager's answer in a duplicate case ended this evidence",
        "The managers have to answer the case first. Evidence recorded before that wins nothing.",
      ],
    ];
    for (const [block, label, next] of rows) expect(words(block)).toEqual([label, null, next]);
  });

  it("paperStateText_closedGate_promisesNothing", () => {
    // The steps offer neither a form nor a restoration behind a closed gate.
    const closed = (state: PaperOwnerState, change: Partial<IntakeBlock> = {}) =>
      words(paper(state, { status: "COMPLETED", gate: { ready: false }, readiness: { state: "SUSPENDED", reasons: ["OWNER_NOT_CONFIRMED"] }, ...change }))[2];
    for (const state of ["NONE", "CHECK_REQUIRED", "CHECKED", "REFUSED", "WITHDRAWN", "STOPPED", "PROPERTY_PAUSED"] as const) {
      expect([state, closed(state)]).toEqual([state, "Nothing can be done here now, because the lead is not ready for inventory."]);
    }
    // What promises nothing stays as it is.
    expect(closed("RECHECK_REQUIRED")).toBe("A manager has to finish that. There is nothing to record now.");
    expect(closed("CASE_ANSWERED")).toBe("The managers have to answer the case first. Evidence recorded before that wins nothing.");
    expect(closed("CHECKED", { readiness: { state: "USABLE", reasons: [] } })).toBe("There is nothing to record now.");
    expect(closed("CHECKED", { readiness: { state: "SUSPENDED", reasons: ["OWNER_NOT_ELIGIBLE"] } })).toBe("A manager has to look at the landlord's record. Nothing you record here changes that.");
    expect(words(paper("REFUSED", { gate: { ready: false }, paperOwner: { state: "REFUSED", refusalReason: "OTHER_PERSON" } }))[1]).toBe("This is not the right person.");
  });

  it("paperStateText_checked_saysWhatItMeansAndWhatComesNext", () => {
    const means = "The papers were seen, they match the record, and the landlord was asked. This is no legal proof of ownership and no right to advertise.";
    const suspended = (...reasons: ReadinessReason[]) => paper("CHECKED", { status: "COMPLETED", readiness: { state: "SUSPENDED", reasons } });
    const rows: [IntakeBlock, string][] = [
      [paper("CHECKED"), "Search, target and completion are open now."],
      [paper("CHECKED", { status: "CASE_OPEN", caseState: "OPEN" }), "A manager has to answer the duplicate check first."],
      [paper("CHECKED", { status: "COMPLETED", readiness: { state: "USABLE", reasons: [] } }), "There is nothing to record now."],
      [suspended("LEAD_ON_HOLD"), "There is nothing to record now."],
      [suspended("OWNER_NOT_CONFIRMED"), "The result can be restored now."],
      [suspended("OWNER_NOT_CONFIRMED", "OWNER_NOT_ELIGIBLE"), "A manager has to look at the landlord's record. Nothing you record here changes that."],
    ];
    for (const [block, next] of rows) expect(words(block)).toEqual(["Paper checked", means, next]);
  });

  it("paperStateText_everyRefusalReason_wordsForTheSale", () => {
    const again = "Correct it with the paper in hand, then record the evidence again.";
    const askManager = "Ask a manager what to do next.";
    const rows: [PaperRefusalReason | null, string | null, string][] = [
      ["DOCUMENT_MISMATCH", "The paper does not match what was recorded.", again],
      // The number may belong to somebody else's record, which a manager settles first (BR-23, E-18).
      ["OTHER_PERSON", "This is not the right person.", askManager],
      ["LANDLORD_DENIED", "The landlord said that something is not right.", askManager],
      ["OTHER", "For another reason.", askManager],
      ["OUT_OF_SCOPE", "This evidence can't be used here.", askManager],
      ["DOCUMENT_MISSING", "The paper was not in the company file.", "Put the paper into the company file, then record the evidence again."],
      ["PHONE_OUTDATED", "Record the phone again.", "Ask the landlord for their present number, then record the evidence again."],
      [null, null, askManager],
      ["SOMETHING_NEW" as PaperRefusalReason, null, askManager],
    ];
    for (const [refusalReason, detail, next] of rows) {
      const shown = words(paper("REFUSED", { status: "DRAFT", paperOwner: { state: "REFUSED", refusalReason } }));
      expect(shown).toEqual(["Evidence refused", detail, next]);
      // Why a number can't be used stays with the managers (spec 4.4, PA-4).
      if (refusalReason === "OUT_OF_SCOPE") expect(shown.join(" ")).not.toMatch(/phone|number|staff|stop/i);
    }
  });

  it("paperStateText_heldByADecidedCase_namesTheWaysOn", () => {
    const held = "A decided case holds this intake. Recording evidence again changes nothing. It goes on when the managers have worked the case, or this lead is closed.";
    expect(words(paper("CHECKED", { status: "CASE_OPEN", caseState: "WAITING" }))[2]).toBe(held);
    for (const caseState of ["NONE", "OPEN", "DECIDED"] as const) expect(words(paper("CHECKED", { caseState }))[2]).not.toBe(held);
  });

  it("paperStateText_checkedButNotEligible_sendsToAManager", () => {
    const lost = paper("CHECKED", { status: "COMPLETED", readiness: { state: "SUSPENDED", reasons: ["OWNER_NOT_ELIGIBLE"] } });
    expect(words(lost)[2]).toBe("A manager has to look at the landlord's record. Nothing you record here changes that.");
  });
});

describe("paperStateText beside the server's word on evidence (P8-D17)", () => {
  const AGAIN = "Record the evidence again.";
  const MEANS = "The papers were seen, they match the record, and the landlord was asked. This is no legal proof of ownership and no right to advertise.";
  const selection = { spaceIds: ["S1"] };
  const takes = (state: PaperOwnerState, change: Partial<IntakeBlock> = {}) => paper(state, { selection, takesEvidence: true, ...change });
  const suspended = (...reasons: ReadinessReason[]): Partial<IntakeBlock> => ({ status: "COMPLETED", readiness: { state: "SUSPENDED", reasons } });

  it("paperStateText_checkedButTakesEvidence_saysRecordAgainAndNoCause", () => {
    const rows: Partial<IntakeBlock>[] = [
      {},
      { status: "CASE_OPEN", caseState: "WAITING" },
      { status: "CASE_OPEN", caseState: "OPEN" },
      suspended("OWNER_NOT_CONFIRMED"),
      suspended("OWNER_NOT_CONFIRMED", "OWNER_NOT_ELIGIBLE"),
    ];
    for (const change of rows) {
      const shown = words(takes("CHECKED", change));
      expect(shown).toEqual(["Paper checked", MEANS, AGAIN]);
      // The assignee learns neither why nor that somebody is gone (PL-31, PL-47).
      expect(shown.join(" ")).not.toMatch(/account|withdr|stop|gone|other (party|side|lead)/i);
    }
    expect(words(takes("CHECKED", { status: "COMPLETED", readiness: { state: "USABLE", reasons: [] } }))[2]).toBe("There is nothing to record now.");
    for (const change of rows) {
      expect(words(takes("CHECKED", { ...change, gate: { ready: false } }))[2]).toBe("Nothing can be done here now, because the lead is not ready for inventory.");
    }
  });

  it("paperStateText_resultStoppedByAccount_readsPaused", () => {
    const stopped = takes("PROPERTY_PAUSED", suspended("OWNER_NOT_CONFIRMED"));
    expect(words(stopped)).toEqual(["This property is paused", null, AGAIN]);
    expect(takesEvidence(stopped)).toBe(true);
    expect(words(stopped).join(" ")).not.toMatch(/account|withdr|lead/i);
  });

  it("paperStateText_pausedByAnotherLead_asToday", () => {
    const readiness: IntakeBlock["readiness"] = { state: "SUSPENDED", reasons: [], units: [{ unitId: "U1", unitCode: "A-101", usable: false, reasons: ["PROPERTY_STOP"] }] };
    const paused = takes("PROPERTY_PAUSED", { status: "COMPLETED", readiness });
    expect(words(paused)).toEqual(["This property is paused", null, "Record the evidence again. A finished result may also wait for a later check on another lead."]);
  });

  it("paperStateText_recheckRequiredButTakesEvidence_saysRecordAgain", () => {
    const label = "The landlord's contact is being checked again";
    expect(words(takes("RECHECK_REQUIRED"))).toEqual([label, null, AGAIN]);
    for (const word of [{ takesEvidence: false }, { takesEvidence: undefined }]) {
      expect(words(takes("RECHECK_REQUIRED", word))).toEqual([label, null, "A manager has to finish that. There is nothing to record now."]);
    }
  });

  it("messageKey_checkedButTakesEvidence_saysRecordAgain", () => {
    const refused = { key: "errors.proof-required" as const };
    expect(messageKey(refused, takes("CHECKED"))).toBe("errors.proof-required-paper");
    expect(messageKey(refused, takes("CHECKED", { takesEvidence: false }))).toBe("errors.proof-required-manager");
  });
});

describe("the words that both paths have", () => {
  const paths: Partial<IntakeBlock>[] = [{}, { ownerPath: "ACCOUNT", paperOwner: null }, { ownerPath: null, paperOwner: null }];

  it("statusKey_paperAndAccount_eachItsWords", () => {
    const statuses: (IntakeStatus | null)[] = [null, "DRAFT", "AWAITING_OWNER", "OWNER_CONFIRMED", "CASE_OPEN", "COMPLETED"];
    for (const path of paths) {
      for (const status of statuses) expect(statusKey({ status, ...path })).toBe(INTAKE_STATUS_LABEL[status ?? "NONE"]);
    }
    const onPaper = (status: IntakeStatus | null, state: PaperOwnerState) => say(statusKey(paper(state, { status })));
    expect(onPaper("AWAITING_OWNER", "CHECK_REQUIRED")).toBe("Waiting for the paper check");
    expect(onPaper("OWNER_CONFIRMED", "CHECKED")).toBe("Paper checked");
    expect(onPaper("OWNER_CONFIRMED", "STOPPED")).toBe("Paper check on hold");
    for (const status of [null, "DRAFT", "CASE_OPEN", "COMPLETED"] as const) {
      expect(statusKey(paper("NONE", { status }))).toBe(INTAKE_STATUS_LABEL[status ?? "NONE"]);
    }
  });

  it("readinessReasonKey_paperAndAccount_eachItsWords", () => {
    const all = Object.keys(READINESS_REASON_LABEL) as ReadinessReason[];
    for (const path of paths) expect(all.map((reason) => readinessReasonKey(reason, path))).toEqual(all.map((reason) => READINESS_REASON_LABEL[reason]));
    const onPaper = (reason: string) => say(readinessReasonKey(reason, paper("STOPPED")));
    expect(onPaper("OWNER_NOT_CONFIRMED")).toBe("The landlord's evidence no longer stands.");
    expect(onPaper("OWNER_NOT_ELIGIBLE")).toBe("The landlord can't be used as the owner now.");
    expect(readinessReasonKey("LEAD_ON_HOLD", paper("STOPPED"))).toBe("readiness.reasons.LEAD_ON_HOLD");
    expect([readinessReasonKey("NEW_REASON", paper("NONE")), readinessReasonKey("NEW_REASON", {})]).toEqual([null, null]);
  });

  it("messageKey_proofRequired_dependsOnTheStateReadAgain", () => {
    const refused = { key: "errors.proof-required" as const };
    expect(say(messageKey(refused, paper("CHECKED")))).toBe("A manager has to look at the landlord's record. Nothing you record here changes that.");
    expect(say(messageKey(refused, paper("STOPPED")))).toBe("The landlord's evidence no longer carries this intake. The page has been reloaded.");
    // Also the refusal of a suspension, which has nothing to do with the evidence.
    expect(messageKey({ key: "errors.check-not-allowed" }, paper("CHECK_REQUIRED"))).toBe("errors.check-not-allowed");
    expect(messageKey({ key: "errors.stale" }, paper("CHECKED"))).toBe("errors.stale");
    for (const path of paths) {
      expect(messageKey(refused, path)).toBe("errors.proof-required");
      expect(messageKey({ key: "errors.check-not-allowed" }, path)).toBe("errors.check-not-allowed");
    }
  });

  it("paperTexts_neverSayVerified", () => {
    const { landlord, paperCheck, restoration, selection, errors } = en.InventoryIntake;
    const codes = ["path-closed", "already-checked", "not-of-result", "phone-differs", "recheck-pending", "contact-not-accepted", "check-incomplete", "check-unanswered", "evidence-limit", "proof-required-paper", "proof-required-manager", "check-not-allowed-paper"] as const;
    const texts = JSON.stringify([landlord, paperCheck, restoration.introPaper, selection.changeWarningPaper, codes.map((code) => errors[code])]);
    expect(texts).not.toMatch(/verif|sunvibe|legal owner/i);
  });
});
