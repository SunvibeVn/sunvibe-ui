import { describe, expect, it } from "vitest";

import type { IntakeBlock, PaperOwnerState } from "../types";

import { intakeSteps, paperState, restorationView, takesEvidence, targetModes } from "./intake-steps";

const open: IntakeBlock["gate"] = { ready: true, reasons: [] };
const closed: IntakeBlock["gate"] = { ready: false, reasons: ["NOT_QUALIFIED"] };
const ASSIGNEE = { assignee: true };
const OTHER = { assignee: false };

const names = (block: IntakeBlock, viewer = ASSIGNEE) => intakeSteps(block, viewer).map((step) => step.name);
const acting = (block: IntakeBlock, viewer = ASSIGNEE) =>
  intakeSteps(block, viewer)
    .filter((step) => step.mode === "act")
    .map((step) => step.name);

describe("intakeSteps", () => {
  it("steps_gateClosed_noWayPast: a closed gate offers no step at all, whatever the row holds", () => {
    expect(intakeSteps({ gate: closed, status: undefined }, ASSIGNEE)).toEqual([]);
    expect(intakeSteps({ gate: closed, status: "DRAFT", version: 2 }, ASSIGNEE)).toEqual([]);
    expect(intakeSteps({ gate: closed, status: "OWNER_CONFIRMED", ownerState: "CONFIRMED", ownerCheck: "DONE" }, ASSIGNEE)).toEqual([]);
  });

  it("steps_gateClosed_noWayPast: a block with no gate reads as closed", () => {
    expect(intakeSteps({ status: "DRAFT" }, ASSIGNEE)).toEqual([]);
  });

  it("steps_gateClosed_noWayPast: a completed result stays readable behind a closed gate, with nothing to act on", () => {
    const block: IntakeBlock = { gate: closed, status: "COMPLETED", result: { propertyCode: "SV-1" } };
    expect(intakeSteps(block, ASSIGNEE)).toEqual([{ name: "result", mode: "read" }]);
  });

  it("starts at the selection, as D5-9 orders it", () => {
    expect(intakeSteps({ gate: open, version: null }, ASSIGNEE)).toEqual([{ name: "selection", mode: "act" }]);
  });

  it("asks for the owner after the selection, and keeps the selection open to change", () => {
    const block: IntakeBlock = { gate: open, status: "DRAFT", version: 1, ownerState: "NONE" };
    expect(names(block)).toEqual(["selection", "owner"]);
    expect(acting(block)).toEqual(["selection", "owner"]);
  });

  it("can ask again while waiting", () => {
    const block: IntakeBlock = { gate: open, status: "AWAITING_OWNER", version: 2, ownerState: "WAITING" };
    expect(acting(block)).toEqual(["selection", "owner"]);
  });

  it("waits for the check after the owner confirms, and offers no target before it", () => {
    const block: IntakeBlock = { gate: open, status: "OWNER_CONFIRMED", ownerState: "CONFIRMED", ownerCheck: "REQUIRED" };
    expect(names(block)).toEqual(["selection", "owner", "ownerCheck"]);
    expect(acting(block)).toEqual(["selection"]);
  });

  it("offers the target once the check is done", () => {
    const block: IntakeBlock = { gate: open, status: "OWNER_CONFIRMED", ownerState: "CONFIRMED", ownerCheck: "DONE" };
    expect(names(block)).toEqual(["selection", "owner", "ownerCheck", "target"]);
  });

  it("offers availability after the target, and the preview only when every part has its row", () => {
    const base: IntakeBlock = {
      gate: open,
      status: "OWNER_CONFIRMED",
      ownerState: "CONFIRMED",
      ownerCheck: "DONE",
      selection: { spaceIds: ["S1", "S2"] },
      target: { mode: "CREATE" },
    };
    expect(names(base).slice(-2)).toEqual(["target", "availability"]);
    expect(names({ ...base, availability: [{ spaceId: "S1" }] })).not.toContain("preview");
    expect(names({ ...base, availability: [{ spaceId: "S1" }, { spaceId: "S2" }] }).at(-1)).toBe("preview");
  });

  it("offers the preview to the assignee alone: the server refuses it to anyone else", () => {
    const block: IntakeBlock = {
      gate: open,
      status: "OWNER_CONFIRMED",
      ownerState: "CONFIRMED",
      ownerCheck: "DONE",
      selection: { spaceIds: ["S1"] },
      target: { mode: "CREATE" },
      availability: [{ spaceId: "S1" }],
    };
    expect(names(block)).toContain("preview");
    expect(names(block, OTHER)).not.toContain("preview");
  });

  it("holds at the manager check while a case stands, with the selection still open", () => {
    const block: IntakeBlock = { gate: open, status: "CASE_OPEN", ownerState: "CONFIRMED", ownerCheck: "DONE", caseState: "OPEN" };
    expect(names(block)).toEqual(["selection", "owner", "ownerCheck", "case"]);
    expect(acting(block)).toEqual(["selection"]);
  });

  it("shows the result of a completed intake", () => {
    expect(names({ gate: open, status: "COMPLETED", result: { propertyCode: "SV-1" } })).toEqual(["result"]);
  });

  it("offers commands to the assignee only", () => {
    const block: IntakeBlock = { gate: open, status: "DRAFT", ownerState: "NONE" };
    expect(names(block, OTHER)).toEqual(["selection", "owner"]);
    expect(acting(block, OTHER)).toEqual([]);
  });

  it("steps_afterMark_earlierResultAndLink: after a mark a lead starts over from the selection", () => {
    const block: IntakeBlock = { gate: open, status: undefined, version: null, earlierResult: { propertyCode: "SV-HOU-1" } };
    expect(names(block)).toContain("selection");
    expect(targetModes(block)).toEqual(["LINK"]);
  });

  it("steps_afterMark_earlierResultAndLink: the earlier result stays readable with its readiness (spec 4.1)", () => {
    const ended: IntakeBlock = {
      gate: open,
      status: undefined,
      version: null,
      earlierResult: { propertyCode: "SV-HOU-1" },
      readiness: { state: "ENDED", reasons: ["REQUALIFIED"] },
    };
    expect(intakeSteps(ended, ASSIGNEE)).toEqual([
      { name: "result", mode: "read" },
      { name: "selection", mode: "act" },
    ]);
  });

  it("steps_gateClosed_noWayPast: an ended result stays readable behind a closed gate", () => {
    const ended: IntakeBlock = { gate: closed, earlierResult: { propertyCode: "SV-1" }, readiness: { state: "ENDED", reasons: ["REQUALIFIED"] } };
    expect(intakeSteps(ended, ASSIGNEE)).toEqual([{ name: "result", mode: "read" }]);
  });

  it("shows no result with no readiness to read", () => {
    expect(names({ gate: open, readiness: { state: "NONE" } })).toEqual(["selection"]);
  });
});

describe("restoration", () => {
  const lost: IntakeBlock = {
    gate: open,
    status: "COMPLETED",
    result: { propertyCode: "SV-1" },
    readiness: { state: "SUSPENDED", reasons: ["OWNER_NOT_CONFIRMED"] },
    ownerState: "NONE",
    ownerCheck: "NONE",
  };

  it("result_restorationWhenReasonCalls: stays out of a result that stands", () => {
    expect(restorationView({ ...lost, readiness: { state: "USABLE", reasons: [] } })).toBe("none");
    expect(restorationView({ ...lost, readiness: { state: "SUSPENDED", reasons: ["LEAD_ON_HOLD"] } })).toBe("none");
    // A recheck of the owner's contact ends by itself (paper owner spec 4.9).
    expect(restorationView({ ...lost, readiness: { state: "SUSPENDED", reasons: ["OWNER_RECHECK_REQUIRED"] } })).toBe("none");
    expect(restorationView({ ...lost, status: "OWNER_CONFIRMED" })).toBe("none");
  });

  it("result_restorationWhenReasonCalls: stays out behind a closed gate: a held lead resumes first", () => {
    expect(restorationView({ ...lost, gate: closed })).toBe("none");
    expect(names({ ...lost, gate: closed })).toEqual(["result"]);
  });

  it("result_restorationWhenReasonCalls: a lost confirmation asks for a new one", () => {
    expect(restorationView(lost)).toBe("needs-confirmation");
    expect(restorationView({ ...lost, ownerState: "WAITING" })).toBe("needs-confirmation");
    expect(intakeSteps(lost, ASSIGNEE)).toEqual([
      { name: "result", mode: "read" },
      { name: "owner", mode: "act" },
    ]);
  });

  it("result_restorationWhenReasonCalls: a new confirmation waits for its owner check", () => {
    const confirmed: IntakeBlock = { ...lost, ownerState: "CONFIRMED", ownerCheck: "REQUIRED" };
    expect(restorationView(confirmed)).toBe("needs-check");
    expect(names(confirmed)).toEqual(["result", "ownerCheck"]);
  });

  it("result_restorationWhenReasonCalls: a checked confirmation can restore, for the assignee only", () => {
    const checked: IntakeBlock = { ...lost, ownerState: "CONFIRMED", ownerCheck: "DONE" };
    expect(restorationView(checked)).toBe("ready");
    expect(intakeSteps(checked, ASSIGNEE)).toEqual([
      { name: "result", mode: "read" },
      { name: "restoration", mode: "act" },
    ]);
    expect(names(checked, OTHER)).toEqual(["result"]);
  });
});

// The server leaves ownerState and ownerCheck at NONE on this path: only paperOwner says where the owner stands.
const onPaper = (state: PaperOwnerState, change: Partial<IntakeBlock> = {}): IntakeBlock => ({
  gate: open,
  status: "DRAFT",
  version: 1,
  ownerPath: "PAPER",
  paperOwner: { state },
  ownerState: "NONE",
  ownerCheck: "NONE",
  caseState: "NONE",
  selection: { spaceIds: ["S1"] },
  ...change,
});
const NOT_CHECKED: readonly PaperOwnerState[] = ["NONE", "REFUSED", "CHECK_REQUIRED", "WITHDRAWN", "STOPPED", "RECHECK_REQUIRED", "PROPERTY_PAUSED", "CASE_ANSWERED"];

describe("the paper path (property-create paper owner 4.8, 5.3)", () => {
  it("steps_paperBeforeTheCheck_selectionAndLandlord", () => {
    expect(names(onPaper("NONE", { status: null, version: null }))).toEqual(["selection"]);
    for (const status of ["DRAFT", "AWAITING_OWNER"] as const) {
      const block = onPaper(status === "DRAFT" ? "NONE" : "CHECK_REQUIRED", { status });
      expect(names(block)).toEqual(["selection", "landlord"]);
      expect(acting(block)).toEqual(["selection", "landlord"]);
      expect(acting(block, OTHER)).toEqual([]);
    }
    expect(names(onPaper("NONE", { gate: closed }))).toEqual([]);
  });

  it("steps_paperChecked_opensTheLaterSteps", () => {
    const checked = onPaper("CHECKED", { status: "OWNER_CONFIRMED" });
    expect(names(checked)).toEqual(["selection", "landlord", "target"]);
    const target: IntakeBlock = { ...checked, target: { mode: "CREATE" } };
    expect(names(target)).toEqual(["selection", "landlord", "target", "availability"]);
    const full: IntakeBlock = { ...target, availability: [{ spaceId: "S1" }] };
    expect(names(full)).toEqual(["selection", "landlord", "target", "availability", "preview"]);
    expect(names(full, OTHER)).toEqual(["selection", "landlord", "target", "availability"]);
  });

  it("steps_paperCheckNoLongerHolds_offersNoTarget", () => {
    for (const state of NOT_CHECKED) {
      expect([state, names(onPaper(state, { status: "OWNER_CONFIRMED", target: { mode: "CREATE" } }))]).toEqual([state, ["selection", "landlord"]]);
    }
  });

  it("steps_paperCaseOpen_holdsAtTheCase", () => {
    for (const state of ["CHECKED", "CASE_ANSWERED"] as const) {
      expect(names(onPaper(state, { status: "CASE_OPEN", caseState: "OPEN" }))).toEqual(["selection", "landlord", "case"]);
    }
  });

  const lost = (state: PaperOwnerState, change: Partial<IntakeBlock> = {}): IntakeBlock =>
    onPaper(state, { status: "COMPLETED", result: { propertyCode: "SV-1" }, readiness: { state: "SUSPENDED", reasons: ["OWNER_NOT_CONFIRMED"] }, ...change });

  it("steps_paperCompleted_landlordBelowTheResult", () => {
    expect(names(lost("CHECKED", { readiness: { state: "USABLE", reasons: [] } }))).toEqual(["result", "landlord"]);
    expect(names(lost("STOPPED"))).toEqual(["result", "landlord"]);
    expect(acting(lost("STOPPED"))).toEqual(["landlord"]);
    expect(acting(lost("STOPPED"), OTHER)).toEqual([]);
  });

  it("steps_paperCompletedBehindAClosedGate_landlordIsReadOnly", () => {
    expect(intakeSteps(lost("STOPPED", { gate: closed }), ASSIGNEE)).toEqual([
      { name: "result", mode: "read" },
      { name: "landlord", mode: "read" },
    ]);
  });

  it("restoration_paperChecked_isReadyForTheAssigneeOnly", () => {
    expect([restorationView(lost("CHECKED")), restorationView(lost("CHECK_REQUIRED")), restorationView(lost("STOPPED"))]).toEqual([
      "ready",
      "needs-check",
      "needs-confirmation",
    ]);
    expect(names(lost("CHECKED"))).toEqual(["result", "landlord", "restoration"]);
    expect(names(lost("CHECKED"), OTHER)).toEqual(["result", "landlord"]);
    expect(names(lost("CHECKED", { gate: closed }))).toEqual(["result", "landlord"]);
    expect(names(lost("CHECKED", { readiness: { state: "SUSPENDED", reasons: ["OWNER_NOT_ELIGIBLE"] } }))).toEqual(["result", "landlord"]);
    // The server refuses every restoration while a manager has to look at the landlord's record.
    expect(names(lost("CHECKED", { readiness: { state: "SUSPENDED", reasons: ["OWNER_NOT_CONFIRMED", "OWNER_NOT_ELIGIBLE"] } }))).toEqual(["result", "landlord"]);
  });

  it("steps_paperEarlierResult_staysOnTop", () => {
    const again = onPaper("NONE", { status: null, version: null, earlierResult: { propertyCode: "SV-1" }, readiness: { state: "ENDED", reasons: ["REQUALIFIED"] } });
    expect(names(again)).toEqual(["result", "selection"]);
  });

  it("takesEvidence_everyState_asDecided", () => {
    const takes: Record<PaperOwnerState, boolean> = {
      NONE: true,
      REFUSED: true,
      CHECK_REQUIRED: true,
      CHECKED: false,
      WITHDRAWN: true,
      STOPPED: true,
      RECHECK_REQUIRED: false,
      PROPERTY_PAUSED: true,
      CASE_ANSWERED: true,
    };
    for (const [state, wanted] of Object.entries(takes) as [PaperOwnerState, boolean][]) {
      expect([state, takesEvidence(onPaper(state)), takesEvidence(lost(state))]).toEqual([state, wanted, wanted]);
    }
    expect(takesEvidence(onPaper("NONE", { gate: closed }))).toBe(false);
    expect(takesEvidence(lost("STOPPED", { readiness: { state: "USABLE", reasons: [] } }))).toBe(false);
    expect(takesEvidence({ ...onPaper("NONE"), ownerPath: "ACCOUNT" })).toBe(false);
  });

  it("paperState_nothingSaid_isNone", () => {
    expect([paperState({}), paperState({ paperOwner: null }), paperState({ paperOwner: { state: "CHECKED" } })]).toEqual(["NONE", "NONE", "CHECKED"]);
  });
});

describe("the account path beside the paper path", () => {
  const account: IntakeBlock = { gate: open, status: "DRAFT", version: 1, ownerState: "NONE", ownerCheck: "NONE", selection: { spaceIds: ["S1"] } };
  const completed: IntakeBlock = { ...account, status: "COMPLETED", readiness: { state: "SUSPENDED", reasons: ["OWNER_NOT_CONFIRMED"] } };
  const confirmed = { ownerState: "CONFIRMED", ownerCheck: "DONE" } as const;
  const blocks: IntakeBlock[] = [
    { ...account, status: null },
    account,
    { ...account, gate: closed },
    { ...account, status: "AWAITING_OWNER", ownerState: "WAITING" },
    { ...account, status: "OWNER_CONFIRMED", ownerState: "CONFIRMED", ownerCheck: "REQUIRED" },
    { ...account, status: "OWNER_CONFIRMED", ...confirmed, target: { mode: "CREATE" }, availability: [{ spaceId: "S1" }] },
    { ...account, status: "CASE_OPEN", ...confirmed },
    completed,
    { ...completed, ownerState: "CONFIRMED", ownerCheck: "REQUIRED" },
    { ...completed, ...confirmed },
    { ...account, status: null, earlierResult: { propertyCode: "SV-1" }, readiness: { state: "ENDED" } },
  ];

  // Null too: the result of an account whose home is gone keeps its account path (BR-31, spec PL-33).
  it("steps_ownerPathAbsentAccountOrUnknown_areTheSame", () => {
    for (const block of blocks) {
      for (const viewer of [ASSIGNEE, OTHER]) {
        for (const ownerPath of ["ACCOUNT", null] as const) {
          expect(intakeSteps({ ...block, ownerPath, paperOwner: null }, viewer)).toEqual(intakeSteps(block, viewer));
          expect(restorationView({ ...block, ownerPath })).toBe(restorationView(block));
        }
        expect(names(block, viewer)).not.toContain("landlord");
      }
    }
  });
});

describe("a block without the server's word on evidence", () => {
  const paper = (state: PaperOwnerState): [IntakeBlock, IntakeBlock] => [
    onPaper(state),
    onPaper(state, { status: "COMPLETED", result: { propertyCode: "SV-1" }, readiness: { state: "SUSPENDED", reasons: ["OWNER_NOT_CONFIRMED"] } }),
  ];
  const account: IntakeBlock = { gate: open, status: "DRAFT", version: 1, ownerState: "NONE", ownerCheck: "NONE", selection: { spaceIds: ["S1"] } };

  it("steps_blockWithoutTheServersWord_areAsToday", () => {
    const today: Record<PaperOwnerState, [boolean, string[]]> = {
      NONE: [true, ["result", "landlord"]],
      REFUSED: [true, ["result", "landlord"]],
      CHECK_REQUIRED: [true, ["result", "landlord"]],
      CHECKED: [false, ["result", "landlord", "restoration"]],
      WITHDRAWN: [true, ["result", "landlord"]],
      STOPPED: [true, ["result", "landlord"]],
      RECHECK_REQUIRED: [false, ["result", "landlord"]],
      PROPERTY_PAUSED: [true, ["result", "landlord"]],
      CASE_ANSWERED: [true, ["result", "landlord"]],
    };
    for (const [state, [takes, afterwards]] of Object.entries(today) as [PaperOwnerState, [boolean, string[]]][]) {
      const [running, completed] = paper(state);
      expect([state, takesEvidence(running), takesEvidence(completed)]).toEqual([state, takes, takes]);
      expect([state, names(running), names(completed)]).toEqual([state, ["selection", "landlord"], afterwards]);
    }
    const rows: [IntakeBlock, string[]][] = [
      [{ ...account, status: null }, ["selection"]],
      [account, ["selection", "owner"]],
      [{ ...account, status: "AWAITING_OWNER", ownerState: "WAITING" }, ["selection", "owner"]],
      [{ ...account, status: "OWNER_CONFIRMED", ownerState: "CONFIRMED", ownerCheck: "REQUIRED" }, ["selection", "owner", "ownerCheck"]],
      [{ ...account, status: "OWNER_CONFIRMED", ownerState: "CONFIRMED", ownerCheck: "DONE" }, ["selection", "owner", "ownerCheck", "target"]],
      [{ ...account, status: "CASE_OPEN", ownerState: "CONFIRMED", ownerCheck: "DONE" }, ["selection", "owner", "ownerCheck", "case"]],
    ];
    for (const [block, steps] of rows) expect([block.status, takesEvidence(block), names(block)]).toEqual([block.status, false, steps]);
  });
});

describe("the server's word on evidence (paper owner 7.3, P8-D17)", () => {
  const completed = (state: PaperOwnerState, change: Partial<IntakeBlock> = {}): IntakeBlock =>
    onPaper(state, { status: "COMPLETED", result: { propertyCode: "SV-1" }, readiness: { state: "SUSPENDED", reasons: ["OWNER_NOT_CONFIRMED"] }, ...change });

  it("takesEvidence_theServersWord_decides", () => {
    for (const state of ["CHECKED", ...NOT_CHECKED] as const) {
      for (const word of [true, false]) {
        const said = { takesEvidence: word };
        expect([state, word, takesEvidence(onPaper(state, said)), takesEvidence(completed(state, said))]).toEqual([state, word, word, word]);
      }
      // Beside the word: the gate, a selection, and a result that needs nothing new.
      const nothing: [string, Partial<IntakeBlock>][] = [
        ["gate closed", { gate: closed }],
        ["no selection", { selection: null }],
        ["an empty selection", { selection: { spaceIds: [] } }],
        ["a usable result", { status: "COMPLETED", readiness: { state: "USABLE", reasons: [] } }],
      ];
      for (const [name, change] of nothing) expect([state, name, takesEvidence(onPaper(state, { takesEvidence: true, ...change }))]).toEqual([state, name, false]);
    }
  });

  it("steps_checkedButTakesEvidence_offersNoCompletionAndNoRestoration", () => {
    // The server refuses both until new evidence is checked (PL-44); the other steps stay.
    const full = onPaper("CHECKED", { status: "OWNER_CONFIRMED", target: { mode: "CREATE" }, availability: [{ spaceId: "S1" }] });
    expect(names({ ...full, takesEvidence: false })).toEqual(["selection", "landlord", "target", "availability", "preview"]);
    expect(names({ ...full, takesEvidence: true })).toEqual(["selection", "landlord", "target", "availability"]);
    expect(names(completed("CHECKED", { takesEvidence: false }))).toEqual(["result", "landlord", "restoration"]);
    expect(names(completed("CHECKED", { takesEvidence: true }))).toEqual(["result", "landlord"]);
  });

  const account: IntakeBlock = { gate: open, status: "DRAFT", version: 1, ownerPath: "ACCOUNT", ownerState: "NONE", ownerCheck: "NONE", selection: { spaceIds: ["S1"] }, takesEvidence: true };
  const confirmed = { ownerState: "CONFIRMED", ownerCheck: "DONE" } as const;

  it("steps_openAccountRowThatTakesEvidence_offersPaper", () => {
    const rows: [IntakeBlock, string[]][] = [
      [account, ["selection", "owner", "paperOffer"]],
      [{ ...account, status: "AWAITING_OWNER", ownerState: "WAITING" }, ["selection", "owner", "paperOffer"]],
      [{ ...account, status: "OWNER_CONFIRMED", ownerState: "CONFIRMED", ownerCheck: "REQUIRED" }, ["selection", "owner", "ownerCheck", "paperOffer"]],
      [{ ...account, status: "OWNER_CONFIRMED", ...confirmed }, ["selection", "owner", "ownerCheck", "paperOffer", "target"]],
      [
        { ...account, status: "OWNER_CONFIRMED", ...confirmed, target: { mode: "CREATE" }, availability: [{ spaceId: "S1" }] },
        ["selection", "owner", "ownerCheck", "paperOffer", "target", "availability", "preview"],
      ],
      [{ ...account, status: "CASE_OPEN", ...confirmed }, ["selection", "owner", "ownerCheck", "paperOffer", "case"]],
    ];
    for (const [block, wanted] of rows) {
      expect([block.status, names(block)]).toEqual([block.status, wanted]);
      expect(intakeSteps(block, ASSIGNEE).find((step) => step.name === "paperOffer")?.mode).toBe("act");
      const without = wanted.filter((name) => name !== "paperOffer");
      expect([block.status, names({ ...block, takesEvidence: false })]).toEqual([block.status, without]);
    }
    expect([names({ ...account, status: null, selection: null }), names({ ...account, gate: closed })]).toEqual([["selection"], []]);
  });

  it("steps_accountRowWithAResult_offersNothing", () => {
    const lost: IntakeBlock = { ...account, status: "COMPLETED", result: { propertyCode: "SV-1" }, readiness: { state: "SUSPENDED", reasons: ["OWNER_NOT_CONFIRMED"] } };
    expect([names(lost), names({ ...lost, ownerState: "CONFIRMED", ownerCheck: "REQUIRED" }), names({ ...lost, ...confirmed })]).toEqual([
      ["result", "owner"],
      ["result", "ownerCheck"],
      ["result", "restoration"],
    ]);
  });

  it("steps_accountRowReadByAManager_offersNothing", () => {
    expect(names(account, OTHER)).toEqual(["selection", "owner"]);
    expect(names({ ...account, status: "OWNER_CONFIRMED", ...confirmed }, OTHER)).toEqual(["selection", "owner", "ownerCheck", "target"]);
  });
});

describe("targetModes", () => {
  it("offers both ways to an intake with nothing that binds it", () => {
    expect(targetModes({ gate: open })).toEqual(["CREATE", "LINK"]);
  });

  it("steps_earlierResult_createHidden: an earlier result leaves only the link", () => {
    expect(targetModes({ earlierResult: { propertyCode: "SV-HOU-1" } })).toEqual(["LINK"]);
  });

  it("steps_earlierResult_createHidden: a forced property leaves only the link", () => {
    expect(targetModes({ forcedPropertyCode: "SV-HOU-1" })).toEqual(["LINK"]);
  });

  it("an earlier result with no code binds nothing", () => {
    expect(targetModes({ earlierResult: { propertyCode: null } })).toEqual(["CREATE", "LINK"]);
  });
});
