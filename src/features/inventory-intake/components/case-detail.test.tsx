import { configure, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { InventoryCase } from "../types";

// Only the network and the router are fakes.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: vi.fn() }),
}));

import { CaseDetailView } from "./case-detail";
import { type FakeApi, fakeApi, json, KeptRoute, leaveOrReturn, press, renderSignedIn, serve, signOut, titles, type } from "./intake-page.test-support";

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

const nobodyAsked = (intakeId: string, proofId: string) => ({ intakeId, proofId, answerNeeded: false, owner: null });
const SIDES = { waitingIntakeId: null, ownerSides: [nobodyAsked("I1", "PR1"), nobodyAsked("I2", "PR2")], ownerAnswers: [], ownerAnswerDue: false };
/** The server lists the owner of a decided case also where nobody is asked about them. */
const UNASKED = {
  ...SIDES,
  waitingIntakeId: "I1",
  ownerAnswers: [{ proofId: "PR1", answer: null, answeredAt: null, due: false, mayAnswer: false, owner: null, otherOwner: null }],
};
const withOneLandlord = (item: InventoryCase): InventoryCase => ({ ...item, candidate: { ...item.candidate, ownerMatches: true } });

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
        "09:05 20/12/2026",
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
