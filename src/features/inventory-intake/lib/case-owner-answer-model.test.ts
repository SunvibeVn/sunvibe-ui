import { describe, expect, it } from "vitest";

import type { CaseOwner, CaseOwnerAnswer, CaseOwnerSide, InventoryCase } from "../types";

import {
  answerFor,
  answerRows,
  basisHidden,
  decisionQuestion,
  NO_ANSWER,
  otherSide,
  withAccount,
} from "./case-owner-answer-model";

const BINH: CaseOwner = { kind: "PAPER", fullName: "Trần Thị Bình", documentType: "SALE_CONTRACT", documentDate: "2019-05-20" };
const LAN: CaseOwner = { kind: "PAPER", fullName: "Lê Thị Lan", documentType: "TITLE_CERTIFICATE", documentDate: "2015-01-31" };
const ACCOUNT: CaseOwner = { kind: "ACCOUNT", fullName: null, documentType: null, documentDate: null };

const side = (intakeId: string | null, proofId: string | null, answerNeeded: boolean, owner: CaseOwner | null): CaseOwnerSide => ({
  intakeId,
  proofId,
  answerNeeded,
  owner,
});

/** Two intakes of two landlords on paper: whichever waits, the question stands. */
const INTAKES: InventoryCase = {
  caseId: "C1",
  status: "OPEN",
  version: 4,
  intake: { intakeId: "I1", leadCode: "R-1" },
  candidate: { kind: "INTAKE", code: "R-2", intakeId: "I2", earlierRulings: [], surveyedPlaces: [] },
  ownerSides: [side("I1", "PR1", true, BINH), side("I2", "PR2", true, LAN)],
  ownerAnswers: [],
};
const HOME: InventoryCase = {
  ...INTAKES,
  candidate: { kind: "PROPERTY", code: "SV-1", intakeId: null, earlierRulings: [], surveyedPlaces: [] },
  ownerSides: [side("I1", "PR1", true, BINH), side(null, null, false, ACCOUNT)],
};
const SAME = { outcome: "SAME_ASSET", proceedingIntakeId: "" } as const;
const goesOn = (proceedingIntakeId: string) => ({ outcome: "SAME_ASSET", proceedingIntakeId }) as const;

const entry = (change: Partial<CaseOwnerAnswer>): CaseOwnerAnswer => ({
  proofId: "PR1",
  answer: null,
  answeredAt: null,
  due: false,
  mayAnswer: false,
  owner: null,
  otherOwner: null,
  ...change,
});
const decided = (...ownerAnswers: CaseOwnerAnswer[]): InventoryCase => ({
  ...INTAKES,
  status: "DECIDED",
  outcome: "SAME_ASSET",
  basis: "Seen on the spot",
  waitingIntakeId: "I1",
  ownerSides: [side("I1", "PR1", false, BINH), side("I2", "PR2", false, LAN)],
  ownerAnswers,
});
const STORED = { answer: "SAME_PERSON", answeredAt: "2026-12-20T02:05:00Z", owner: BINH, otherOwner: { kind: "PAPER", fullName: "Lê Thị Lan" } } as const;

describe("the question of a decision", () => {
  it("decisionQuestion_eachRow", () => {
    // A home on the other side: the case's own intake waits.
    expect(decisionQuestion(HOME, SAME)).toMatchObject({ kind: "ask", waiting: BINH, other: ACCOUNT });
    // Two intakes: the one that is not chosen waits; nothing is asked before the choice.
    expect(decisionQuestion(INTAKES, SAME)).toEqual({ kind: "none" });
    expect(decisionQuestion(INTAKES, goesOn("I9"))).toEqual({ kind: "none" });
    expect(decisionQuestion(INTAKES, goesOn("I2"))).toMatchObject({ kind: "ask", waiting: BINH, other: LAN });
    expect(decisionQuestion(INTAKES, goesOn("I1"))).toMatchObject({ kind: "ask", waiting: LAN, other: BINH });
    // Only one of the two would need the answer.
    const oneSide: InventoryCase = { ...INTAKES, ownerSides: [side("I1", "PR1", true, BINH), side("I2", null, false, ACCOUNT)] };
    expect(decisionQuestion(oneSide, goesOn("I2")).kind).toBe("ask");
    expect(decisionQuestion(oneSide, goesOn("I1"))).toEqual({ kind: "none" });
    // Needed, and an owner of either side is not shown to this reader.
    for (const ownerSides of [
      [side("I1", "PR1", true, null), side("I2", "PR2", true, null)],
      [side("I1", "PR1", true, BINH), side("I2", "PR2", true, null)],
      [side("I1", "PR1", true, null), side("I2", "PR2", true, LAN)],
    ]) {
      expect(decisionQuestion({ ...INTAKES, ownerSides }, goesOn("I2"))).toEqual({ kind: "notYours" });
    }
    // Another ruling, or a case nobody rules on any more.
    expect(decisionQuestion(HOME, { outcome: "DIFFERENT_ASSET", proceedingIntakeId: "" })).toEqual({ kind: "none" });
    expect(decisionQuestion(HOME, { outcome: "", proceedingIntakeId: "" })).toEqual({ kind: "none" });
    for (const status of ["DECIDED", "CLOSED"] as const) expect(decisionQuestion({ ...HOME, status }, SAME)).toEqual({ kind: "none" });
  });

  it("decisionQuestion_withoutTheNewFields_asksNothing", () => {
    for (const ownerSides of [undefined, []]) {
      expect(decisionQuestion({ ...HOME, ownerSides }, SAME)).toEqual({ kind: "none" });
      expect(decisionQuestion({ ...INTAKES, ownerSides }, goesOn("I2"))).toEqual({ kind: "none" });
    }
    const unsaid: CaseOwnerSide[] = [{ intakeId: "I1", proofId: "PR1", owner: BINH }, { intakeId: null, owner: LAN }];
    expect(decisionQuestion({ ...HOME, ownerSides: unsaid }, SAME)).toEqual({ kind: "none" });
  });

  it("decisionQuestion_anyChangeOfTheTwo_isAnotherPicture", () => {
    const about = (item: InventoryCase, intakeId = "I2") => {
      const question = decisionQuestion(item, goesOn(intakeId));
      return question.kind === "ask" ? question.about : null;
    };
    const first = about(INTAKES);
    expect(first).not.toBeNull();
    expect(about({ ...INTAKES, version: 9 })).toBe(first);
    const others: InventoryCase[] = [
      { ...INTAKES, ownerSides: [side("I1", "PR9", true, BINH), side("I2", "PR2", true, LAN)] },
      { ...INTAKES, ownerSides: [side("I1", "PR1", true, BINH), side("I2", "PR9", true, LAN)] },
      { ...INTAKES, ownerSides: [side("I1", "PR1", true, { ...BINH, documentDate: "2020-01-01" }), side("I2", "PR2", true, LAN)] },
      { ...INTAKES, ownerSides: [side("I1", "PR1", true, BINH), side("I2", "PR2", true, { ...LAN, fullName: "Lê Lan" })] },
    ];
    expect(new Set([first, about(INTAKES, "I1"), ...others.map((item) => about(item))]).size).toBe(6);
    // The home has no evidence id: its owner alone tells that it is somebody else's now.
    const home = (owner: CaseOwner) => decisionQuestion({ ...HOME, ownerSides: [side("I1", "PR1", true, BINH), side(null, null, false, owner)] }, SAME);
    expect(home(LAN)).not.toEqual(home(ACCOUNT));
  });
});

describe("the answers of a decided case", () => {
  it("answerRows_choices_eachRow", () => {
    const both = ["SAME_PERSON", "OTHER_PERSON"];
    const table: [Partial<CaseOwnerAnswer>, readonly string[]][] = [
      [{ due: true, owner: BINH }, []],
      [{ ...STORED }, []],
      [{ ...STORED, due: true }, []],
      [{ due: true, mayAnswer: true, owner: BINH }, both],
      [{ mayAnswer: true, owner: BINH }, both],
      [{ ...STORED, due: true, mayAnswer: true }, both],
      [{ ...STORED, mayAnswer: true }, ["OTHER_PERSON"]],
      [{ ...STORED, answer: "OTHER_PERSON", mayAnswer: true }, ["SAME_PERSON"]],
    ];
    for (const [change, choices] of table) {
      expect([change, answerRows(decided(entry(change))).map((row) => row.choices)]).toEqual([change, [choices]]);
    }
    // Whom the answer would be about is not known without the side that waits.
    expect(answerRows({ ...decided(entry({ due: true, mayAnswer: true })), waitingIntakeId: null })[0].choices).toEqual([]);
  });

  it("answerRows_accountsOrOneLandlord_haveNoRow", () => {
    // The server lists them all the same, and nobody is asked anything.
    expect(answerRows(decided(entry({})))).toEqual([]);
    expect(answerRows(decided())).toEqual([]);
    expect(answerRows({ ...decided(), ownerAnswers: undefined })).toEqual([]);
    expect(answerRows(decided(entry({}), entry({ proofId: "PR3", due: true }))).map(({ proofId }) => proofId)).toEqual(["PR3"]);
  });

  it("answerRows_ownerNotShown_keepsTheAnswerWithoutAName", () => {
    const [row] = answerRows(decided(entry({ answer: "OTHER_PERSON", answeredAt: "2026-12-20T02:05:00Z" })));
    expect(row).toMatchObject({ answer: "OTHER_PERSON", answeredAt: "2026-12-20T02:05:00Z", due: false, owner: null, otherOwner: null, choices: [] });
  });

  it("answerRows_otherOwnerGone_isUnknown", () => {
    const item: InventoryCase = {
      ...decided(entry({ ...STORED, mayAnswer: true })),
      ownerSides: [side("I1", "PR1", false, BINH), side("I2", null, false, null)],
    };
    const [row] = answerRows(item);
    // Whom the stored answer was about stays readable; whom the next one would be about is not known.
    expect([row.owner, row.otherOwner, row.otherNow]).toEqual([BINH, { kind: "PAPER", fullName: "Lê Thị Lan" }, null]);
  });

  it("answerRows_otherLandlordNow_isAnotherPicture", () => {
    const about = (item: InventoryCase) => answerRows(item)[0].about;
    const item = decided(entry({ due: true, mayAnswer: true, owner: BINH }));
    const changed = (other: CaseOwnerSide): InventoryCase => ({ ...item, ownerSides: [side("I1", "PR1", false, BINH), other] });
    expect(about({ ...item, version: 9 })).toBe(about(item));
    expect(about(changed(side("I2", "PR2", false, ACCOUNT)))).not.toBe(about(item));
    expect(about(changed(side("I2", "PR9", false, LAN)))).not.toBe(about(item));
    expect(about(decided(entry({ proofId: "PR9", due: true, mayAnswer: true, owner: BINH })))).not.toBe(about(item));
    expect(about(decided(entry({ due: true, mayAnswer: true, owner: LAN })))).not.toBe(about(item));
  });

  it("otherSide_waitingOnEitherSide_isTheOtherOne", () => {
    const home: InventoryCase = { ...decided(), ownerSides: [side("I1", "PR1", false, BINH), side(null, null, false, ACCOUNT)] };
    expect(otherSide(home)).toMatchObject({ intakeId: null, owner: ACCOUNT });
    expect(otherSide(decided())).toMatchObject({ intakeId: "I2" });
    expect(otherSide({ ...decided(), waitingIntakeId: "I2" })).toMatchObject({ intakeId: "I1" });
    expect(otherSide({ ...decided(), waitingIntakeId: null })).toBeNull();
    expect(otherSide({ ...decided(), waitingIntakeId: undefined, ownerSides: undefined })).toBeNull();
  });
});

describe("small readings", () => {
  it("answerFor_anotherPictureOrNoChoice_isNoAnswer", () => {
    const kept = { value: "SAME_PERSON", about: "a" } as const;
    expect(answerFor(kept, "a", ["SAME_PERSON", "OTHER_PERSON"])).toBe("SAME_PERSON");
    expect(answerFor(kept, "b", ["SAME_PERSON", "OTHER_PERSON"])).toBe("");
    expect(answerFor(kept, "a", ["OTHER_PERSON"])).toBe("");
    expect(answerFor(undefined, "a", ["SAME_PERSON"])).toBe("");
    expect(answerFor(NO_ANSWER, "", ["SAME_PERSON"])).toBe("");
  });

  it("basisHidden_decidedWithoutABasis", () => {
    expect(basisHidden({ ...decided(entry(STORED)), basis: null })).toBe(true);
    // The evidence of the answer was cancelled: the list is empty and the text stays hidden.
    expect(basisHidden({ ...decided(), basis: null })).toBe(true);
    expect(basisHidden(decided())).toBe(false);
    expect(basisHidden({ ...INTAKES, basis: null })).toBe(false);
    expect(basisHidden({ ...INTAKES, status: "CLOSED", basis: null })).toBe(false);
  });

  it("withAccount_eitherSide", () => {
    expect([withAccount(ACCOUNT, BINH), withAccount(BINH, ACCOUNT)]).toEqual([true, true]);
    expect([withAccount(BINH, LAN), withAccount(BINH, null), withAccount(null, null)]).toEqual([false, false, false]);
  });
});
