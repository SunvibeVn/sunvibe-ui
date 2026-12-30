import { act, configure, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CaseOwner, CaseOwnerSide, InventoryCase } from "../types";

// Only the network and the router are fakes.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: vi.fn() }),
}));

import { CaseDetailView } from "./case-detail";
import {
  type FakeApi,
  fakeApi,
  hidePage,
  json,
  KeptRoute,
  leaveOrReturn,
  press,
  renderSignedIn,
  serve,
  showPage,
  signOut,
  titles,
  type,
} from "./intake-page.test-support";

configure({ asyncUtilTimeout: 10_000 });

const READ = "GET /inventory-cases/C1";
const DECIDE = "POST /inventory-cases/C1/decision";

/** A case between two intakes as a server answers it that knows nothing of answers about owners. */
const OPEN_CASE: InventoryCase = {
  caseId: "C1",
  status: "OPEN",
  signal: "ADDRESS",
  version: 4,
  intake: { intakeId: "I1", leadCode: "SV-AAAA-0001", wardName: "Hai Chau", parts: [{ code: "P101", location: "Floor 1" }] },
  candidate: {
    kind: "INTAKE",
    code: "SV-BBBB-0002",
    intakeId: "I2",
    ownerMatches: null,
    boundary: { assetType: "HOUSE", layout: "WHOLE", wardName: "Thanh Khe", addressText: "12 Example street" },
    units: [{ code: "U1", location: null }],
    earlierRulings: [],
    surveyedPlaces: [],
  },
  outcome: null,
  basis: null,
  decidedAt: null,
};
const DECISION: Partial<InventoryCase> = {
  status: "DECIDED",
  version: 5,
  outcome: "SAME_ASSET",
  basis: "Seen on the spot",
  decidedAt: "2026-12-20T02:05:00Z",
};

const BINH: CaseOwner = { kind: "PAPER", fullName: "Trần Thị Bình", documentType: "SALE_CONTRACT", documentDate: "2019-05-20" };
const LAN: CaseOwner = { kind: "PAPER", fullName: "Lê Thị Lan", documentType: "TITLE_CERTIFICATE", documentDate: "2015-01-31" };
const ACCOUNT: CaseOwner = { kind: "ACCOUNT", fullName: null, documentType: null, documentDate: null };
const asks = (intakeId: string | null, proofId: string | null, owner: CaseOwner | null, answerNeeded = true): CaseOwnerSide => ({
  intakeId,
  proofId,
  answerNeeded,
  owner,
});
/** Two landlords on paper: ruling "same asset" needs an answer, whichever intake goes on. */
const ASKED: InventoryCase = {
  ...OPEN_CASE,
  waitingIntakeId: null,
  ownerSides: [asks("I1", "PR1", BINH), asks("I2", "PR2", LAN)],
  ownerAnswers: [],
  ownerAnswerDue: false,
};
/** The other side is a home that somebody with an account owns. */
const ASKED_HOME: InventoryCase = {
  ...ASKED,
  candidate: { ...OPEN_CASE.candidate, kind: "PROPERTY", code: "SV-HOU-001", intakeId: null, ownerMatches: false, earlierRulings: [], surveyedPlaces: [] },
  ownerSides: [asks("I1", "PR1", BINH), asks(null, null, ACCOUNT, false)],
};

const nobodyAsked = (intakeId: string, proofId: string) => ({ intakeId, proofId, answerNeeded: false, owner: null });
const SIDES = { waitingIntakeId: null, ownerSides: [nobodyAsked("I1", "PR1"), nobodyAsked("I2", "PR2")], ownerAnswers: [], ownerAnswerDue: false };
/** The server lists the owner of a decided case also where nobody is asked about them. */
const UNASKED = {
  ...SIDES,
  waitingIntakeId: "I1",
  ownerAnswers: [{ proofId: "PR1", answer: null, answeredAt: null, due: false, mayAnswer: false, owner: null, otherOwner: null }],
};
const withOneLandlord = (item: InventoryCase): InventoryCase => ({ ...item, candidate: { ...item.candidate, ownerMatches: true, earlierRulings: [], surveyedPlaces: [] } });

const CASES = [
  { name: "a server without answers", open: OPEN_CASE, decided: { ...OPEN_CASE, ...DECISION }, sameOwner: "No checked confirmation yet" },
  { name: "two accounts", open: { ...OPEN_CASE, ...SIDES }, decided: { ...OPEN_CASE, ...DECISION, ...UNASKED }, sameOwner: "No checked confirmation yet" },
  {
    name: "one landlord on both sides",
    open: withOneLandlord({ ...OPEN_CASE, ...SIDES }),
    decided: withOneLandlord({ ...OPEN_CASE, ...DECISION, ...UNASKED }),
    sameOwner: "Yes",
  },
];

function open(answer: () => Response, change: Partial<FakeApi> = {}): FakeApi {
  const api = fakeApi({}, { roles: ["SALES_MANAGER"], userId: "U-manager", answers: { [READ]: answer }, ...change });
  serve(api);
  renderSignedIn(
    <KeptRoute>
      <CaseDetailView caseId="C1" />
    </KeptRoute>,
  );
  return api;
}
const shown = () => screen.findByRole("heading", { level: 1, name: "Inventory case" });
const reads = (api: FakeApi) => api.sent.filter(({ method }) => method === "GET").length;
const bodies = (api: FakeApi) => api.sent.filter(({ method }) => method === "POST").map(({ body }) => body);
const outcome = () => screen.getByLabelText<HTMLSelectElement>(/^Outcome/);
const proceeding = () => screen.getByLabelText<HTMLSelectElement>(/^The intake that goes on/);
const basis = () => screen.getByLabelText<HTMLTextAreaElement>(/^Basis/);
/** The labels of every field on the page, from top to bottom. */
const fields = () =>
  [...document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea")].map(
    (field) => field.labels?.[0]?.textContent,
  );
const QUESTION = "Are the two owners one person?";
const answer = () => screen.getByLabelText<HTMLSelectElement>(/^Are the two owners one person\?/);
const save = () => screen.getByRole<HTMLButtonElement>("button", { name: "Save the decision" });
/** The value beside a label of the facts. */
const fact = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling?.textContent;

function fillIn(): void {
  type(outcome(), "SAME_ASSET");
  type(proceeding(), "I2");
  type(basis(), "The same house");
}

afterEach(signOut);

describe("CaseDetailView (spec 4.10)", { timeout: 60_000 }, () => {
  describe.each(CASES)("a case of $name", ({ open: opened, decided, sameOwner }) => {
    it("caseDetail_openCase_factsAndFormOfToday", async () => {
      open(() => json(200, opened));
      await shown();
      expect(titles()).toEqual(["This intake", "Candidate", "Decision"]);
      expect([fact("Lead"), fact("Address"), fact("Same owner")]).toEqual(["SV-AAAA-0001", "12 Example street", sameOwner]);
      expect(screen.getByText("Intake of lead SV-BBBB-0002")).toBeTruthy();
      expect(fields()).toEqual(["Outcome*", "Basis*"]);
      type(outcome(), "SAME_ASSET");
      expect(fields()).toEqual(["Outcome*", "The intake that goes on*", "Basis*"]);
      type(proceeding(), "I2");
      expect(fields()).toEqual(["Outcome*", "The intake that goes on*", "Basis*"]);
      expect(document.body.textContent).not.toMatch(/answer|person|people/i);
    });

    it("caseDetail_decisionWithoutAQuestion_sendsTodaysBody", async () => {
      const api = open(() => json(200, opened));
      api.answers[DECIDE] = () => json(200, decided);
      await shown();
      fillIn();
      await press("Save the decision");
      await waitFor(() => expect(fact("Basis")).toBe("Seen on the spot"));
      expect(bodies(api)).toEqual([{ outcome: "SAME_ASSET", proceedingIntakeId: "I2", basis: "The same house", expectedVersion: 4 }]);
      expect(screen.queryByRole("button", { name: "Save the decision" })).toBeNull();
      expect(reads(api)).toBe(1);
    });

    it("caseDetail_decidedCase_showsOutcomeTimeAndBasis", async () => {
      open(() => json(200, decided));
      await shown();
      expect(titles()).toEqual(["This intake", "Candidate", "Decision"]);
      expect([fact("Outcome"), fact("Decided"), fact("Basis"), fact("Same owner")]).toEqual([
        "Same asset",
        "20/12/2026 09:05",
        "Seen on the spot",
        sameOwner,
      ]);
      expect(fields()).toEqual([]);
      expect(document.body.textContent).not.toMatch(/answer|person|people/i);
    });
  });

  it("caseDetail_conflict_readsAgainAndKeepsWhatWasChosen", async () => {
    let item = OPEN_CASE;
    const api = open(() => json(200, item));
    api.answers[DECIDE] = () => {
      item = { ...OPEN_CASE, version: 7 };
      return json(409, { code: "CONCURRENT_MODIFICATION" });
    };
    await shown();
    fillIn();
    await press("Save the decision");
    expect(await screen.findByText("Something changed on this intake. The page has been reloaded.")).toBeTruthy();
    expect(reads(api)).toBe(2);
    expect([outcome().value, proceeding().value, basis().value]).toEqual(["SAME_ASSET", "I2", "The same house"]);
    await press("Save the decision");
    await waitFor(() => expect(bodies(api)).toHaveLength(2));
    expect(bodies(api)[1]).toEqual({ outcome: "SAME_ASSET", proceedingIntakeId: "I2", basis: "The same house", expectedVersion: 7 });
  });

  it("caseDetail_refusedAndDecidedMeanwhile_theMessageOutlivesTheForm", async () => {
    let item = OPEN_CASE;
    const api = open(() => json(200, item));
    api.answers[DECIDE] = () => {
      item = { ...OPEN_CASE, ...DECISION };
      return json(409, { code: "CONCURRENT_MODIFICATION" });
    };
    await shown();
    fillIn();
    await press("Save the decision");
    await waitFor(() => expect(fact("Basis")).toBe("Seen on the spot"));
    expect(screen.queryByRole("button", { name: "Save the decision" })).toBeNull();
    expect(screen.getByText("Something changed on this intake. The page has been reloaded.")).toBeTruthy();
  });

  it.each([
    [404, "NOT_FOUND"],
    [403, "CASE_NOT_ALLOWED"],
  ])("caseDetail_noRightOrGone_showsNothingOfTheCase (%i %s)", async (status, code) => {
    open(() => json(status, { code }));
    expect(await screen.findByText("This case is not available.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Inventory case" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("caseDetail_failedRead_offersAnother", async () => {
    let answer = json(500, { code: "INTERNAL_ERROR", correlationId: "c-9" });
    const api = open(() => answer);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("The cases could not be read.Support code: c-9");
    answer = json(200, OPEN_CASE);
    await press("Try again");
    await shown();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(reads(api)).toBe(2);
  });

  it("caseDetail_basisHidden_saysWhy", async () => {
    open(() => json(200, { ...OPEN_CASE, ...DECISION, ...UNASKED, basis: null }));
    await shown();
    expect(fact("Basis")).toBe("Not shown, because it may name a landlord.");
  });

  it("caseDetail_leftInsideTheApp_forgetsTheCase", async () => {
    const api = open(() => json(200, OPEN_CASE));
    await shown();
    fillIn();
    await leaveOrReturn();
    // Activity keeps the hidden page in the document.
    for (const kept of ["SV-AAAA-0001", "SV-BBBB-0002", "12 Example street", "The same house"]) {
      expect([kept, document.body.innerHTML.includes(kept)]).toEqual([kept, false]);
    }
    await leaveOrReturn();
    await shown();
    expect(reads(api)).toBe(2);
    expect([outcome().value, basis().value]).toEqual(["", ""]);
  });
});

describe("CaseDetailView: a ruling that needs an answer about the owners (PU-6, E-23)", { timeout: 60_000 }, () => {
  /** A whole ruling: Lan's intake goes on, and Bình's waits. */
  function rule(): void {
    fillIn();
    type(answer(), "SAME_PERSON");
  }
  const values = () => [outcome().value, proceeding().value, answer().value, basis().value];
  const BASIS_HINT = "Why you decide this. No phone number and no identity number.";
  const READ_BY_ALL = "Everybody who can open this case reads this. Don't name a landlord.";
  /** What stands at the basis, as a screen reader gets it. */
  const basisSays = () =>
    (basis().getAttribute("aria-describedby") ?? "")
      .split(" ")
      .filter(Boolean)
      .map((id) => document.getElementById(id)?.textContent);

  it("caseDetail_questionStands_showsBothOwnersAndSendsTheAnswer", async () => {
    const api = open(() => json(200, ASKED));
    api.answers[DECIDE] = () => json(200, { ...ASKED, ...DECISION });
    await shown();
    // Nobody is named before a ruling asks about them.
    expect(document.body.textContent).not.toMatch(/Bình|Lan/);
    fillIn();
    expect(fields()).toEqual(["Outcome*", "The intake that goes on*", `${QUESTION}*`, "Basis*"]);
    expect(fact("Owner on the side that waits")).toBe("Trần Thị BìnhSale contract, 20/05/2019");
    expect(fact("Owner on the side that goes on")).toBe("Lê Thị LanOwnership certificate, 31/01/2015");
    expect(screen.getByText("Names are shown for this answer only. Each look is logged.")).toBeTruthy();
    const hints = document.getElementById(answer().getAttribute("aria-describedby") ?? "")?.textContent;
    expect(hints).toContain("Same person: the evidence of the side that waits may end.");
    expect(hints).toContain("Different people: the side that waits goes on waiting.");
    expect(hints).toContain("Not sure? Open each lead and call first.");
    // Nothing is sent without it.
    await press("Save the decision");
    await waitFor(() => expect(document.activeElement).toBe(answer()));
    expect([answer().getAttribute("aria-invalid"), bodies(api)]).toEqual(["true", []]);
    type(answer(), "SAME_PERSON");
    await press("Save the decision");
    await waitFor(() => expect(fact("Basis")).toBe("Seen on the spot"));
    expect(bodies(api)).toEqual([
      { outcome: "SAME_ASSET", proceedingIntakeId: "I2", ownerAnswer: "SAME_PERSON", basis: "The same house", expectedVersion: 4 },
    ]);
  });

  it("caseDetail_twoIntakes_asksAfterTheSideIsChosen", async () => {
    // Only one of the two would need an answer to wait.
    const item: InventoryCase = { ...ASKED, ownerSides: [asks("I1", "PR1", BINH), asks("I2", "PR2", LAN, false)] };
    open(() => json(200, item));
    await shown();
    type(outcome(), "SAME_ASSET");
    expect(screen.queryByLabelText(/^Are the two owners/)).toBeNull();
    type(proceeding(), "I1");
    expect(screen.queryByLabelText(/^Are the two owners/)).toBeNull();
    type(proceeding(), "I2");
    type(answer(), "OTHER_PERSON");
    // Another side, another question: the answer does not come back with the choice.
    type(proceeding(), "I1");
    type(proceeding(), "I2");
    expect(answer().value).toBe("");
  });

  it("caseDetail_accountOnOneSide_saysThatItWaitsEitherWay", async () => {
    const api = open(() => json(200, ASKED_HOME));
    api.answers[DECIDE] = () => json(200, { ...ASKED_HOME, ...DECISION });
    await shown();
    type(outcome(), "SAME_ASSET");
    expect(fact("Owner on the side that goes on")).toBe("An owner with an account. The name is not shown here.");
    expect(screen.getByText(/because an account and a landlord on paper can't be joined yet/)).toBeTruthy();
    expect(screen.queryByText(/the evidence of the side that waits may end/)).toBeNull();
    type(answer(), "OTHER_PERSON");
    type(basis(), "The same house");
    await press("Save the decision");
    await waitFor(() => expect(bodies(api)).toEqual([{ outcome: "SAME_ASSET", ownerAnswer: "OTHER_PERSON", basis: "The same house", expectedVersion: 4 }]));
  });

  it.each([["SALES_MANAGER"], ["SALE_LEADER"]])("caseDetail_notYours_saysWhoMayAndTurnsSaveOff (%s)", async (role) => {
    const item: InventoryCase = { ...ASKED, ownerSides: [asks("I1", "PR1", null), asks("I2", "PR2", null)] };
    const api = open(() => json(200, item), { roles: [role] });
    api.answers[DECIDE] = () => json(200, { ...item, ...DECISION, outcome: "DIFFERENT_ASSET" });
    await shown();
    expect(save().disabled).toBe(false);
    fillIn();
    expect(screen.queryByLabelText(/^Are the two owners/)).toBeNull();
    expect(save().disabled).toBe(true);
    expect(document.getElementById(save().getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "The two sides have different owners. Only a sales manager or an admin with no part in either side can rule that this is the same asset.",
    );
    type(outcome(), "DIFFERENT_ASSET");
    await press("Save the decision");
    await waitFor(() => expect(bodies(api)).toEqual([{ outcome: "DIFFERENT_ASSET", basis: "The same house", expectedVersion: 4 }]));
  });

  /** The ruling is refused, and the read after it answers `next`. */
  async function refusedWith(status: number, body: object, next: InventoryCase): Promise<FakeApi> {
    let item = ASKED;
    const api = open(() => json(200, item));
    api.answers[DECIDE] = () => {
      item = next;
      return json(status, body);
    };
    await shown();
    rule();
    await press("Save the decision");
    return api;
  }

  it("caseDetail_ownerChangedAfterA409_dropsTheAnswerAndKeepsTheRest", async () => {
    const next = { ...ASKED, version: 5, ownerSides: [asks("I1", "PR9", { ...BINH, fullName: "Nguyễn Văn Cường" }), asks("I2", "PR2", LAN)] };
    const api = await refusedWith(409, { code: "CONCURRENT_MODIFICATION" }, next);
    await screen.findByText("Something changed on this intake. The page has been reloaded.");
    expect(fact("Owner on the side that waits")).toContain("Nguyễn Văn Cường");
    expect(values()).toEqual(["SAME_ASSET", "I2", "", "The same house"]);
    await press("Save the decision");
    await waitFor(() => expect(answer().getAttribute("aria-invalid")).toBe("true"));
    expect(bodies(api)).toHaveLength(1);
  });

  it("caseDetail_sameOwnersAfterA409_keepsTheAnswer", async () => {
    await refusedWith(409, { code: "CONCURRENT_MODIFICATION" }, { ...ASKED, version: 5 });
    await screen.findByText("Something changed on this intake. The page has been reloaded.");
    expect(values()).toEqual(["SAME_ASSET", "I2", "SAME_PERSON", "The same house"]);
  });

  it("caseDetail_basisRefused_standsAtTheField", async () => {
    const api = await refusedWith(400, { code: "VALIDATION_FAILED", errors: [{ field: "basis", message: "x" }] }, ASKED);
    const error = await screen.findByText("This can't be saved. Leave out phone and identity numbers.");
    expect(basis().getAttribute("aria-describedby")).toBe(error.id);
    await waitFor(() => expect(document.activeElement).toBe(basis()));
    expect([reads(api), values()]).toEqual([1, ["SAME_ASSET", "I2", "SAME_PERSON", "The same house"]]);
  });

  it("caseDetail_answerNotAskedAnyMore_readsAgainAndSaysSo", async () => {
    const next = { ...ASKED, version: 5, ownerSides: [asks("I1", "PR1", null, false), asks("I2", null, null, false)] };
    const api = await refusedWith(400, { code: "VALIDATION_FAILED", errors: [{ field: "ownerAnswer", message: "x" }] }, next);
    expect(await screen.findByText("No answer about the owners is needed any more. Look at the case and save again.")).toBeTruthy();
    expect([reads(api), screen.queryByLabelText(/^Are the two owners/), basis().value]).toEqual([2, null, "The same house"]);
    expect(basisSays()).toEqual([BASIS_HINT, READ_BY_ALL]);
    await press("Save the decision");
    await waitFor(() => expect(bodies(api)).toHaveLength(2));
    expect(bodies(api)[1]).toEqual({ outcome: "SAME_ASSET", proceedingIntakeId: "I2", basis: "The same house", expectedVersion: 5 });
  });

  it("caseDetail_answerRequiredMeanwhile_showsTheQuestion", async () => {
    let item = OPEN_CASE;
    const api = open(() => json(200, item));
    api.answers[DECIDE] = () => {
      item = ASKED;
      return json(400, { code: "OWNER_ANSWER_REQUIRED", errors: [{ field: "ownerAnswer", message: "x" }] });
    };
    await shown();
    fillIn();
    await press("Save the decision");
    expect(await screen.findByText("This ruling needs an answer about the two owners. The case has been read again: answer below.")).toBeTruthy();
    expect([reads(api), values()]).toEqual([2, ["SAME_ASSET", "I2", "", "The same house"]]);
  });

  it("caseDetail_basisHint_staysWithTheText", async () => {
    open(() => json(200, ASKED));
    await shown();
    // Today's form, until a ruling asks about two landlords.
    expect(basis().getAttribute("aria-describedby")).toBeNull();
    rule();
    // Beside an answer about the owners the server keeps the basis from everybody else.
    expect(basisSays()).toEqual([BASIS_HINT]);
    type(outcome(), "DIFFERENT_ASSET");
    expect([basisSays(), basis().value]).toEqual([[BASIS_HINT, READ_BY_ALL], "The same house"]);
  });

  it("caseDetail_rulingWithoutAnAnswer_saysWhoReadsTheBasis", async () => {
    open(() => json(200, OPEN_CASE));
    await shown();
    type(outcome(), "SAME_ASSET");
    // Which side waits decides whether an answer goes with it.
    expect(basisSays()).toEqual([]);
    type(proceeding(), "I2");
    expect(basisSays()).toEqual([READ_BY_ALL]);
    await press("Save the decision");
    // An error at the field does not take it away.
    await waitFor(() => expect(basis().getAttribute("aria-invalid")).toBe("true"));
    expect(basisSays()).toHaveLength(2);
    expect(basisSays()).toContain(READ_BY_ALL);
    type(outcome(), "DIFFERENT_ASSET");
    expect(basisSays()).toContain(READ_BY_ALL);
    type(outcome(), "");
    expect(basisSays()).not.toContain(READ_BY_ALL);
  });

  it.each([
    ["not asked any more", { code: "VALIDATION_FAILED", errors: [{ field: "ownerAnswer", message: "x" }] }],
    ["asked now", { code: "OWNER_ANSWER_REQUIRED", errors: [{ field: "ownerAnswer", message: "x" }] }],
  ])("caseDetail_questionChangedAndNothingRead_saysToTryAgain (%s)", async (_name, body) => {
    let read = json(200, ASKED);
    const api = open(() => read);
    api.answers[DECIDE] = () => {
      read = json(500, {});
      return json(400, body);
    };
    await shown();
    rule();
    await press("Save the decision");
    expect(await screen.findByText("Something went wrong. Please try again.")).toBeTruthy();
    expect(screen.queryByText(/read again|any more/)).toBeNull();
    expect([reads(api), values()]).toEqual([2, ["SAME_ASSET", "I2", "SAME_PERSON", "The same house"]]);
  });

  it.each([["CASE_NOT_ALLOWED"], ["FORBIDDEN"]])("caseDetail_noRightAndNothingRead_namesNobody (%s)", async (code) => {
    let read = json(200, ASKED);
    const api = open(() => read);
    api.answers[DECIDE] = () => {
      read = json(500, {});
      return json(403, { code });
    };
    await shown();
    rule();
    await press("Save the decision");
    expect(await screen.findByText("This case is not available.")).toBeTruthy();
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(["Bình", "Lan", "The same house"].filter((kept) => document.body.innerHTML.includes(kept))).toEqual([]);
  });

  it("caseDetail_anotherCaseInTheWay_linksToIt", async () => {
    await refusedWith(409, { code: "INTAKE_STATE", errors: [{ field: "case.C2", message: "x" }] }, ASKED);
    const link = await screen.findByRole("link", { name: "Open that case" });
    expect(link.getAttribute("href")).toBe("/workspace/inventory-cases/C2");
    expect(screen.getByText(/^Another decided case ties this intake to a different property/)).toBeTruthy();
  });
});

describe("CaseDetailView: leaving a page with names on it (P8-D8)", { timeout: 60_000 }, () => {
  /** What must not stay: the names, and what was chosen and written about them. */
  const KEPT = ["Bình", "Lan", "SV-AAAA-0001", "The same house"];
  const onPage = () => KEPT.filter((text) => document.body.innerHTML.includes(text));

  async function openAsked(): Promise<FakeApi> {
    const api = open(() => json(200, ASKED));
    await shown();
    fillIn();
    type(answer(), "SAME_PERSON");
    return api;
  }

  it("caseDetail_pageLeft_forgetsTheNamesAndReadsAgainOnReturn", async () => {
    const api = await openAsked();
    expect(onPage()).toEqual(KEPT);
    hidePage();
    expect([onPage(), reads(api)]).toEqual([[], 1]);
    showPage();
    await shown();
    expect(reads(api)).toBe(2);
    expect([outcome().value, basis().value]).toEqual(["", ""]);
    // A page that was not left is not read again.
    showPage();
    await act(async () => undefined);
    expect(reads(api)).toBe(2);
  });

  it("caseDetail_answerAfterLeaving_isDropped", async () => {
    let release: (() => void) | undefined;
    const held = () => new Promise<Response>((resolve) => (release = () => resolve(json(200, ASKED))));
    const api = open(held as unknown as () => Response);
    await waitFor(() => expect(release).toBeDefined());
    hidePage();
    await act(async () => release?.());
    expect([onPage(), screen.queryByRole("heading", { level: 1 })]).toEqual([[], null]);
    expect(reads(api)).toBe(1);
  });

  it.each([
    ["stored", 200, { ...ASKED, ...DECISION }],
    ["refused", 409, { code: "CONCURRENT_MODIFICATION" }],
    ["gone", 404, { code: "NOT_FOUND" }],
  ])("caseDetail_commandRefusedAfterLeaving_readsNothing (%s)", async (_name, status, body) => {
    const api = await openAsked();
    let release: (() => void) | undefined;
    api.answers[DECIDE] = (() => new Promise<Response>((resolve) => (release = () => resolve(json(status, body))))) as unknown as () => Response;
    await press("Save the decision");
    await waitFor(() => expect(release).toBeDefined());
    hidePage();
    await act(async () => release?.());
    // Nobody asked for that look at the case, and nothing is said about it.
    expect([onPage(), reads(api), screen.queryByRole("alert"), screen.queryByText("This case is not available.")]).toEqual([[], 1, null, null]);
    showPage();
    await shown();
    // The new visit shows what the server has, and no word of the earlier one.
    expect([reads(api), screen.queryByRole("alert"), outcome().value]).toEqual([2, null, ""]);
  });

  it("caseDetail_names_areInNoAddressAndNoStorage", async () => {
    const logged = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => undefined));
    try {
      const api = await openAsked();
      api.answers[DECIDE] = () => json(409, { code: "CONCURRENT_MODIFICATION" });
      await press("Save the decision");
      await screen.findByText("Something changed on this intake. The page has been reloaded.");
      expect(basis().getAttribute("spellcheck")).toBe("false");
      const traces = JSON.stringify([
        api.sent.map(({ path, search }) => path + search),
        { ...localStorage },
        { ...sessionStorage },
        document.cookie,
        window.location.href,
        logged.flatMap((spy) => spy.mock.calls.map((call) => call.map(String))),
      ]);
      for (const secret of ["Bình", "Lan", encodeURIComponent("Bình"), "The same house"]) expect([secret, traces.includes(secret)]).toEqual([secret, false]);
    } finally {
      logged.forEach((spy) => spy.mockRestore());
    }
  });
});
