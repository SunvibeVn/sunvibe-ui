import { cleanup, configure, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CaseOwner, CaseOwnerAnswer, CaseOwnerSide, InventoryCase } from "../types";

// Only the network and the router are fakes: the section stands on the page that reads the case.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: vi.fn() }),
}));

import { CaseDetailView } from "./case-detail";
import { type FakeApi, fakeApi, json, press, renderSignedIn, serve, signOut, titles, type } from "./intake-page.test-support";

configure({ asyncUtilTimeout: 10_000 });

const ANSWER = "POST /inventory-cases/C1/owner-answers";
const TITLE = "Are the owners one person?";
const SAVED = "The answer is saved.";

const BINH: CaseOwner = { kind: "PAPER", fullName: "Trần Thị Bình", documentType: "SALE_CONTRACT", documentDate: "2019-05-20" };
const LAN: CaseOwner = { kind: "PAPER", fullName: "Lê Thị Lan", documentType: "TITLE_CERTIFICATE", documentDate: "2015-01-31" };
const CUONG: CaseOwner = { ...LAN, fullName: "Nguyễn Văn Cường" };
const ACCOUNT: CaseOwner = { kind: "ACCOUNT", fullName: null, documentType: null, documentDate: null };
/** Whom a stored answer was about: a name and no paper. */
const ABOUT_LAN: CaseOwner = { kind: "PAPER", fullName: "Lê Thị Lan", documentType: null, documentDate: null };

const entry = (change: Partial<CaseOwnerAnswer> = {}): CaseOwnerAnswer => ({
  proofId: "PR1",
  answer: null,
  answeredAt: null,
  due: false,
  mayAnswer: false,
  owner: null,
  otherOwner: null,
  ...change,
});
const DUE = entry({ due: true, mayAnswer: true, owner: BINH });
const SAID_SAME = entry({ answer: "SAME_PERSON", answeredAt: "2026-12-20T02:05:00Z", owner: BINH, otherOwner: ABOUT_LAN });

const other = (owner: CaseOwner | null, change: Partial<CaseOwnerSide> = {}): CaseOwnerSide => ({
  intakeId: "I2",
  proofId: "PR2",
  answerNeeded: false,
  owner,
  ...change,
});
/** A case ruled to be one home, where the intake I1 waits; `second` is the side that goes on. */
const caseWith = (ownerAnswers: CaseOwnerAnswer[], second: CaseOwnerSide = other(LAN), version = 8): InventoryCase => ({
  caseId: "C1",
  status: "DECIDED",
  signal: "ADDRESS",
  version,
  intake: { intakeId: "I1", leadCode: "SV-AAAA-0001", parts: [] },
  candidate: { kind: "INTAKE", code: "SV-BBBB-0002", intakeId: "I2", ownerMatches: false, units: [], earlierRulings: [], surveyedPlaces: [] },
  outcome: "SAME_ASSET",
  basis: "Seen on the spot",
  decidedAt: "2026-12-20T02:05:00Z",
  waitingIntakeId: "I1",
  ownerSides: [{ intakeId: "I1", proofId: "PR1", answerNeeded: false, owner: BINH }, second],
  ownerAnswers,
  ownerAnswerDue: ownerAnswers.some(({ due }) => due === true),
});

/** The page over a case; `item` is what the server has now. */
async function open(first: InventoryCase): Promise<{ api: FakeApi; server: { item: InventoryCase } }> {
  const server = { item: first };
  const api = fakeApi({}, { roles: ["SALES_MANAGER"], userId: "U-manager", answers: { "GET /inventory-cases/C1": () => json(200, server.item) } });
  serve(api);
  renderSignedIn(<CaseDetailView caseId="C1" />);
  await screen.findByRole("heading", { level: 1, name: "Inventory case" });
  return { api, server };
}
/** The next case in the same test: signed out first, as between two tests. */
async function close(): Promise<void> {
  await signOut();
  cleanup();
}
const section = () => within(screen.getByRole("region", { name: TITLE }));
const text = () => screen.getByRole("region", { name: TITLE }).textContent ?? "";
const answer = () => section().getByLabelText<HTMLSelectElement>(/^Are the owners one person\?/);
const basis = () => section().getByLabelText<HTMLTextAreaElement>(/^Basis/);
const which = () => section().queryByLabelText<HTMLSelectElement>(/^Which landlord/);
const options = (select: HTMLSelectElement) => [...select.options].map((option) => option.textContent);
const heading = () => section().queryByRole("heading", { level: 3 })?.textContent;
const bodies = (api: FakeApi) => api.sent.filter(({ method }) => method === "POST").map(({ body }) => body);
const reads = (api: FakeApi) => api.sent.filter(({ method }) => method === "GET").length;
const fact = (label: string) => section().getByText(label, { selector: "dt" }).nextElementSibling?.textContent;

const WAITS = "Owner on the side that waits";
const GOES_ON = "Owner on the side that goes on";

afterEach(signOut);

describe("CaseOwnerAnswerSection (PU-6, E-23)", { timeout: 60_000 }, () => {
  it("caseOwnerAnswerSection_nothingAsked_isNotThere", async () => {
    const cases: InventoryCase[] = [
      caseWith([]),
      // Two accounts, or one landlord on both sides: the server lists the owner, and nobody is asked about them.
      caseWith([entry()], other(null)),
      { ...caseWith([entry()], other(null)), candidate: { kind: "INTAKE", code: "SV-BBBB-0002", intakeId: "I2", ownerMatches: true, earlierRulings: [], surveyedPlaces: [] } },
    ];
    for (const item of cases) {
      await open(item);
      expect(titles()).toEqual(["This intake", "Candidate", "Decision"]);
      await close();
    }
  });

  it("caseOwnerAnswerSection_firstAnswer_showsBothOwners", async () => {
    await open(caseWith([DUE]));
    expect(titles()).toEqual(["This intake", "Candidate", "Decision", TITLE]);
    expect([fact(WAITS), fact(GOES_ON)]).toEqual(["Trần Thị BìnhSale contract, 20/05/2019", "Lê Thị LanOwnership certificate, 31/01/2015"]);
    expect([section().getByText("Answer due") !== null, section().getByText("No answer yet") !== null, heading()]).toEqual([true, true, "Give the answer"]);
    expect(options(answer())).toEqual(["Choose an answer", "Same person", "Different people"]);
    expect(text()).toContain("Names are shown for this answer only. Each look is logged.");
  });

  it("caseOwnerAnswerSection_firstAnswer_showsBothOwners: an account has no name here", async () => {
    await open(caseWith([DUE], other(ACCOUNT, { intakeId: null, proofId: null })));
    expect(fact(GOES_ON)).toBe("An owner with an account. The name is not shown here.");
    expect(text()).toContain("because an account and a landlord on paper can't be joined yet");
  });

  it("caseOwnerAnswerSection_firstAnswer_showsBothOwners: a correction too, of a landlord whose evidence ended", async () => {
    const item = caseWith([{ ...SAID_SAME, mayAnswer: true }]);
    // The side that waits names nobody any more: the owner comes from the answer.
    await open({ ...item, ownerSides: [{ intakeId: "I1", proofId: null, answerNeeded: false, owner: null }, other(LAN)] });
    expect([fact(WAITS), fact(GOES_ON)]).toEqual(["Trần Thị BìnhSale contract, 20/05/2019", "Lê Thị LanOwnership certificate, 31/01/2015"]);
  });

  it("caseOwnerAnswerSection_dueAnswer_sendsWhatWasShown", async () => {
    const { api, server } = await open(caseWith([DUE]));
    const after = caseWith([SAID_SAME], other(LAN), 9);
    api.answers[ANSWER] = () => {
      server.item = after;
      return json(200, after);
    };
    await press("Save the answer");
    await waitFor(() => expect(document.activeElement).toBe(answer()));
    expect([basis().getAttribute("aria-invalid"), basis().getAttribute("spellcheck"), basis().getAttribute("autocomplete")]).toEqual(["true", "false", "off"]);
    type(answer(), "SAME_PERSON");
    type(basis(), " Both papers in hand ");
    await press("Save the answer");
    expect(await screen.findByText(SAVED)).toBeTruthy();
    expect(bodies(api)).toEqual([{ proofId: "PR1", otherProofId: "PR2", answer: "SAME_PERSON", basis: "Both papers in hand", expectedVersion: 8 }]);
    // The answer holds the case: it is not read once more.
    expect(reads(api)).toBe(1);
    expect(text()).toContain("Same person, 20/12/2026 09:05");
    expect(text()).toContain("Answered about Lê Thị Lan");
    expect(section().queryByRole("button")).toBeNull();
  });

  it("caseOwnerAnswerSection_dueAnswer_sendsWhatWasShown: a home has no evidence to name", async () => {
    const { api } = await open(caseWith([DUE], other(ACCOUNT, { intakeId: null, proofId: null })));
    api.answers[ANSWER] = () => json(200, caseWith([DUE]));
    type(answer(), "OTHER_PERSON");
    type(basis(), "Two people");
    await press("Save the answer");
    await screen.findByText(SAVED);
    expect(bodies(api)).toEqual([{ proofId: "PR1", otherProofId: null, answer: "OTHER_PERSON", basis: "Two people", expectedVersion: 8 }]);
    // The form is empty again, also when somebody may answer once more.
    expect([answer().value, basis().value]).toEqual(["", ""]);
  });

  it("caseOwnerAnswerSection_correction_offersOnlyTheOtherValue", async () => {
    await open(caseWith([{ ...SAID_SAME, answer: "OTHER_PERSON", mayAnswer: true }]));
    expect([heading(), options(answer())]).toEqual(["Correct the answer", ["Choose an answer", "Same person"]]);
    expect(text()).toContain("The latest answer counts. The earlier one stays in the record.");
    expect(text()).not.toContain("Different people: the side that waits");
  });

  it("caseOwnerAnswerSection_twoOwners_asksWhichOne", async () => {
    const former = { ...DUE, proofId: "PR0", owner: CUONG };
    const { api } = await open(caseWith([former, DUE]));
    api.answers[ANSWER] = () => json(200, caseWith([DUE]));
    expect(options(which()!)).toEqual([
      "Choose a landlord",
      "Nguyễn Văn Cường · Ownership certificate, 31/01/2015",
      "Trần Thị Bình · Sale contract, 20/05/2019",
    ]);
    await press("Save the answer");
    await waitFor(() => expect(document.activeElement).toBe(which()));
    expect(bodies(api)).toEqual([]);
    type(which()!, "PR1");
    type(answer(), "SAME_PERSON");
    // An answer is about the landlord it was picked beside, also when that one is picked again.
    type(which()!, "PR0");
    expect(answer().value).toBe("");
    type(which()!, "PR1");
    expect(answer().value).toBe("");
    type(which()!, "PR0");
    type(answer(), "OTHER_PERSON");
    type(basis(), "Two people");
    await press("Save the answer");
    await waitFor(() => expect(bodies(api)).toMatchObject([{ proofId: "PR0", answer: "OTHER_PERSON" }]));
  });

  it("caseOwnerAnswerSection_oneOfTwoOpen_saysWhomTheAnswerIsAbout", async () => {
    // This manager gave the answer about Cường, so only the one about Bình is open to them.
    const own = { ...SAID_SAME, proofId: "PR0", owner: CUONG };
    const { api } = await open(caseWith([own, { ...SAID_SAME, mayAnswer: true }]));
    api.answers[ANSWER] = () => json(200, caseWith([own, SAID_SAME], other(LAN), 9));
    expect([which(), heading()]).toEqual([null, "Correct the answer"]);
    const about = "This answer is about Trần Thị Bình · Sale contract, 20/05/2019.";
    const described = (answer().getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent ?? "");
    expect(described).toContain(about);
    const says = section().getAllByRole("listitem").map((row) => row.textContent?.includes("Another manager has to correct this answer."));
    expect(says).toEqual([true, false]);
    type(answer(), "OTHER_PERSON");
    type(basis(), "Two people");
    await press("Save the answer");
    await waitFor(() => expect(bodies(api)).toMatchObject([{ proofId: "PR1", answer: "OTHER_PERSON" }]));
    await close();

    // One landlord alone: there is nobody to mix them up with.
    await open(caseWith([DUE]));
    expect(text()).not.toContain("This answer is about");
  });

  it("caseOwnerAnswerSection_twoOwnersOneWithAnAccount_namesTheKind", async () => {
    // The waiting intake was accepted for an account first, and for a landlord on paper later.
    const account = { ...DUE, proofId: "PR0", owner: ACCOUNT };
    await open(caseWith([account, DUE]));
    expect(options(which()!)).toEqual(["Choose a landlord", "An owner with an account", "Trần Thị Bình · Sale contract, 20/05/2019"]);
    await close();
    await open(caseWith([account, SAID_SAME]));
    expect(text()).toContain("This answer is about an owner with an account.");
  });

  it("caseOwnerAnswerSection_firstOfTwoGiven_saysWhoIsLeft", async () => {
    const former = { ...DUE, proofId: "PR0", owner: CUONG };
    const { api } = await open(caseWith([former, DUE]));
    api.answers[ANSWER] = () => json(200, caseWith([former, SAID_SAME], other(LAN), 9));
    expect(text()).not.toContain("This answer is about");
    type(which()!, "PR1");
    type(answer(), "SAME_PERSON");
    type(basis(), "Both papers in hand");
    await press("Save the answer");
    expect(await screen.findByText(SAVED)).toBeTruthy();
    expect(text()).toContain("This answer is about Nguyễn Văn Cường · Ownership certificate, 31/01/2015.");
    expect([which(), answer().value, basis().value]).toEqual([null, "", ""]);
  });

  it("caseOwnerAnswerSection_mayNotAnswer_saysWhoCan", async () => {
    // Names that this reader is not shown, and an answer is waited for.
    await open(caseWith([entry({ due: true })], other(null)));
    expect(text()).toContain("The owners are not shown to you.");
    expect(text()).toContain("Only a sales manager or an admin with no part in either side can answer.");
    expect(section().queryByRole("button")).toBeNull();
    await close();

    // Names are shown, so somebody independent may answer: this reader gave the one that stands.
    await open(caseWith([SAID_SAME]));
    expect(text()).toContain("Another manager has to correct this answer.");
    expect(text()).not.toContain("Only a sales manager");
    expect(section().queryByRole("button")).toBeNull();
    await close();

    // An answer that stands, for a reader without the names: nothing to do.
    await open(caseWith([entry({ answer: "SAME_PERSON", answeredAt: "2026-12-20T02:05:00Z" })], other(null)));
    expect(text()).toContain("Same person, 20/12/2026 09:05");
    expect(text()).not.toMatch(/Only a sales manager|Another manager|Answered about/);
  });

  it("caseOwnerAnswerSection_otherOwnerNotKnown_saysSo", async () => {
    await open(caseWith([{ ...SAID_SAME, mayAnswer: true }], other(null, { proofId: null })));
    expect(fact(GOES_ON)).toBe("The owner of the other side is not known now.");
    expect(text()).toContain("Answered about Lê Thị Lan");
    await close();
    await open(caseWith([{ ...SAID_SAME, otherOwner: ACCOUNT, mayAnswer: true }], other(ACCOUNT, { intakeId: null, proofId: null })));
    expect(text()).toContain("Answered about an owner with an account");
    await close();
    // A correction speaks of the two that were stored: an account stays an account while the other side names nobody.
    await open(caseWith([{ ...SAID_SAME, answer: "OTHER_PERSON", otherOwner: ACCOUNT, mayAnswer: true }], other(null, { proofId: null })));
    expect(text()).toContain("because an account and a landlord on paper can't be joined yet");
    expect(text()).not.toContain("the evidence of the side that waits may end");
  });

  it("caseOwnerAnswerSection_dueAgain_saysWhy", async () => {
    await open(caseWith([{ ...SAID_SAME, due: true, mayAnswer: true }]));
    expect(text()).toContain("The same answer is needed again, so that the evidence accepted for this landlord ends.");
    expect([heading(), options(answer())]).toEqual(["Answer again", ["Choose an answer", "Same person", "Different people"]]);
  });

  it("caseOwnerAnswerSection_fromSameToDifferent_saysWhatEnds", async () => {
    const ends = 'If evidence was recorded because of "same person", it ends, behind a completed result too.';
    await open(caseWith([{ ...SAID_SAME, mayAnswer: true }]));
    expect(text()).toContain(ends);
    await close();
    // Nothing was recorded because of an answer that nobody has given yet.
    await open(caseWith([DUE]));
    expect(text()).not.toContain(ends);
  });

  it.each([
    ["another landlord on the other side", caseWith([DUE], other(CUONG, { proofId: "PR7" }), 9)],
    ["somebody else gave this answer", caseWith([{ ...SAID_SAME, mayAnswer: true }], other(LAN), 9)],
  ])("caseOwnerAnswerSection_conflict_dropsTheChoiceAndKeepsTheText (%s)", async (_name, next) => {
    const { api, server } = await open(caseWith([DUE]));
    api.answers[ANSWER] = () => {
      server.item = next;
      return json(409, { code: "CONCURRENT_MODIFICATION" });
    };
    type(answer(), "SAME_PERSON");
    type(basis(), "Both papers in hand");
    await press("Save the answer");
    expect(await screen.findByText("Something changed on this intake. The page has been reloaded.")).toBeTruthy();
    expect([reads(api), answer().value, basis().value]).toEqual([2, "", "Both papers in hand"]);
    await press("Save the answer");
    await waitFor(() => expect(answer().getAttribute("aria-invalid")).toBe("true"));
    expect(bodies(api)).toHaveLength(1);
  });

  it("caseOwnerAnswerSection_lostReply_readsAgainAndAsksNothingMore", async () => {
    const { api, server } = await open(caseWith([DUE]));
    api.answers[ANSWER] = () => {
      server.item = caseWith([SAID_SAME], other(LAN), 9);
      return json(502, {});
    };
    type(answer(), "SAME_PERSON");
    type(basis(), "Both papers in hand");
    await press("Save the answer");
    expect(await screen.findByText(SAVED)).toBeTruthy();
    expect([reads(api), text().includes("Same person, 20/12/2026 09:05"), section().queryByRole("button")]).toEqual([2, true, null]);
    expect(screen.queryByText("Something went wrong. Please try again.")).toBeNull();
  });

  it("caseOwnerAnswerSection_nothingStored_saysToTryAgainAndKeepsAll", async () => {
    const { api } = await open(caseWith([DUE]));
    api.answers[ANSWER] = () => json(503, { code: "CHANGE_IN_PROGRESS" });
    type(answer(), "SAME_PERSON");
    type(basis(), "Both papers in hand");
    await press("Save the answer");
    expect(await screen.findByText("Something went wrong. Please try again.")).toBeTruthy();
    expect([reads(api), answer().value, basis().value]).toEqual([2, "SAME_PERSON", "Both papers in hand"]);
  });

  it.each([
    // The server says that it stored nothing.
    ["busy", SAID_SAME, 503, { code: "CHANGE_IN_PROGRESS" }],
    // Whoever gave an answer can't correct it: one that this manager may correct is somebody else's.
    ["lost", { ...SAID_SAME, mayAnswer: true }, 502, {}],
  ])("caseOwnerAnswerSection_sameAnswerOfAnother_isNotOurs (%s)", async (_name, stored, status, body) => {
    const { api, server } = await open(caseWith([DUE]));
    api.answers[ANSWER] = () => {
      server.item = caseWith([stored], other(LAN), 9);
      return json(status, body);
    };
    type(answer(), "SAME_PERSON");
    type(basis(), "Both papers in hand");
    await press("Save the answer");
    expect(await screen.findByText("Something went wrong. Please try again.")).toBeTruthy();
    expect([screen.queryByText(SAVED), text().includes("Same person, 20/12/2026 09:05")]).toEqual([null, true]);
  });

  it("caseOwnerAnswerSection_noRightAndNothingRead_namesNobody", async () => {
    const { api } = await open(caseWith([DUE]));
    api.answers[ANSWER] = () => {
      api.answers["GET /inventory-cases/C1"] = () => json(500, {});
      return json(403, { code: "CASE_NOT_ALLOWED" });
    };
    type(answer(), "SAME_PERSON");
    type(basis(), "Both papers in hand");
    await press("Save the answer");
    expect(await screen.findByText("This case is not available.")).toBeTruthy();
    expect(screen.getByText(/^You can't give this answer/)).toBeTruthy();
    expect(["Bình", "Lan", "Both papers"].filter((kept) => document.body.innerHTML.includes(kept))).toEqual([]);
  });

  it("caseOwnerAnswerSection_notAllowed_namesBothCauses", async () => {
    const { api, server } = await open(caseWith([DUE]));
    api.answers[ANSWER] = () => {
      server.item = caseWith([entry({ due: true })], other(null));
      return json(403, { code: "CASE_NOT_ALLOWED" });
    };
    type(answer(), "SAME_PERSON");
    type(basis(), "Both papers in hand");
    await press("Save the answer");
    expect(await screen.findByText("You can't give this answer: you had a part in one of the two sides, or the answer that stands is yours.")).toBeTruthy();
    expect([reads(api), text().includes("Bình"), section().queryByRole("button")]).toEqual([2, false, null]);
  });

  it("caseOwnerAnswerSection_basisRefused_standsAtTheField", async () => {
    const { api } = await open(caseWith([DUE]));
    api.answers[ANSWER] = () => json(400, { code: "VALIDATION_FAILED", errors: [{ field: "basis", message: "x" }] });
    type(answer(), "SAME_PERSON");
    type(basis(), "Paper 048012345678");
    await press("Save the answer");
    const error = await screen.findByText("This can't be saved. Leave out phone and identity numbers.");
    expect(basis().getAttribute("aria-describedby")).toBe(error.id);
    await waitFor(() => expect(document.activeElement).toBe(basis()));
    expect([reads(api), answer().value, basis().value]).toEqual([1, "SAME_PERSON", "Paper 048012345678"]);
  });
});
