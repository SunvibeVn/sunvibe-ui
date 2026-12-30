import { act, configure, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { IntakeBlock } from "../types";

// Only the network and the router are fakes: the section inside a real session, so every request is seen.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: vi.fn() }),
}));

import { IntakePage } from "./intake-page";
import { type FakeApi, fakeApi, hidePage, json, press, renderSignedIn, restorePage, serve, signOut, titles, type } from "./intake-page.test-support";
import { IntakeSection } from "./intake-section";

configure({ asyncUtilTimeout: 10_000 });

const BLOCK: IntakeBlock = { status: "DRAFT", version: 3, gate: { ready: true, reasons: [] } };
const READ_BLOCK = "GET /inventory-intake";
const READ_OFFER = "GET /landlord-withdrawals";
const RECORD = "POST /landlord-withdrawals";
const OPEN = "Record that the landlord withdraws";
const THIS = "Withdraw this property";
const OFFER = { scopes: ["PROPERTY"], version: 3, landlord: null, withdrawals: null };
const STOPPED = { workStopped: true, resultStopped: false, propertyStoppedForOtherLeads: false, properties: 0 };
const off = () => json(404, { code: "NOT_FOUND" });
const section = () => screen.findByRole("region", { name: "Inventory intake" });
/** What was asked, in the words of an address's end. */
const asked = (api: FakeApi) => api.sent.map(({ method, path }) => `${method} /${path.split("/").pop()}`);
async function record(): Promise<void> {
  await press(OPEN);
  type(screen.getByLabelText(/^How 43space was told/), "PHONE_CALL");
  type(screen.getByLabelText(/^Who said so/), "LANDLORD");
  await press(THIS);
}

function show(answers: FakeApi["answers"] = {}, change: Partial<FakeApi> = {}) {
  const api = fakeApi(BLOCK, { answers, ...change });
  serve(api);
  return { api, ...renderSignedIn(<IntakeSection leadId="L1" refreshKey={1} />) };
}
/** Longer than a request to the fake takes: what was not sent by now is not sent. */
const settle = () => act(() => new Promise<void>((resolve) => void setTimeout(resolve, 100)));

afterEach(signOut);

describe("IntakeSection and what it asks the server", { timeout: 60_000 }, () => {
  it("intakeSection_forbiddenOrSignedOut_asksNothingMore", async () => {
    const seen: [string, string[], boolean][] = [];
    const forbidden = show({ [READ_BLOCK]: () => json(403, { code: "FORBIDDEN" }) });
    await waitFor(() => expect(forbidden.api.sent).not.toEqual([]));
    await settle();
    seen.push(["forbidden", forbidden.api.sent.map(({ path }) => path), document.body.textContent !== ""]);
    // In this order: the session ends only while the page still listens.
    await signOut();
    forbidden.unmount();

    // The session ended meanwhile: the token is refused, and so is the refresh after it.
    const ended = show({ [READ_BLOCK]: () => json(401, { code: "UNAUTHORIZED" }) });
    const served = globalThis.fetch as unknown as (request: Request) => Promise<Response>;
    vi.stubGlobal("fetch", (request: Request) =>
      ended.api.sent.length > 0 && request.url.endsWith("/auth/session/refresh") ? Promise.resolve(json(401, { code: "UNAUTHORIZED" })) : served(request),
    );
    await waitFor(() => expect(ended.api.sent).not.toEqual([]));
    await settle();
    seen.push(["signed out", ended.api.sent.map(({ path }) => path), screen.queryByRole("region", { name: "Inventory intake" }) !== null]);

    const once = ["/api/v1/staff/owner-leads/L1/inventory-intake"];
    expect(seen).toEqual([
      ["forbidden", once, false],
      ["signed out", once, false],
    ]);
  });
});

describe("The withdrawal in the lead's section and on the intake page (PU-5, PL-8)", { timeout: 60_000 }, () => {
  it("intakeSection_intakeOff_offersTheWithdrawalAlone", async () => {
    const { api } = show({ [READ_BLOCK]: off, [READ_OFFER]: () => json(200, OFFER), [RECORD]: () => json(200, STOPPED) });
    const drawn = await section();
    expect(titles()).toEqual(["Inventory intake"]);
    expect(drawn.querySelectorAll("dl, a")).toHaveLength(0);
    expect(drawn.textContent).not.toMatch(/could not be read|Not ready|Status/);
    expect(asked(api)).toEqual([READ_BLOCK, READ_OFFER]);

    await record();
    expect(await screen.findByText("The withdrawal is recorded.")).toBeTruthy();
    expect(api.sent.find(({ method }) => method === "POST")?.body).toMatchObject({ scope: "PROPERTY", channel: "PHONE_CALL", informant: "LANDLORD", expectedVersion: 3 });
    await settle();
    // Nothing of the intake appears with it.
    expect([titles(), (await section()).querySelectorAll("dl, a").length]).toEqual([["Inventory intake"], 0]);
  });

  it("intakeSection_intakeOffAndNothingToWithdraw_showsNothing", async () => {
    for (const [status, code] of [[409, "NOTHING_TO_WITHDRAW"], [404, "NOT_FOUND"], [403, "INTAKE_NOT_ASSIGNEE"]] as const) {
      const { api, unmount } = show({ [READ_BLOCK]: off, [READ_OFFER]: () => json(status, { code }) });
      await waitFor(() => expect(asked(api)).toEqual([READ_BLOCK, READ_OFFER]));
      await settle();
      expect([code, document.body.textContent]).toEqual([code, ""]);
      await signOut();
      unmount();
    }
  });

  it("intakeSection_ready_hasThePanel", async () => {
    const { api } = show({ [READ_OFFER]: () => json(200, OFFER), [RECORD]: () => json(200, STOPPED) });
    expect(await screen.findByRole("button", { name: OPEN })).toBeTruthy();
    // Inside the section of today, below its link.
    expect((await section()).contains(screen.getByRole("button", { name: OPEN }))).toBe(true);
    expect(screen.getByRole("link", { name: "Open the intake" }).compareDocumentPosition(screen.getByRole("button", { name: OPEN }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    api.block = { ...BLOCK, version: 4, status: "OWNER_CONFIRMED" };
    await record();
    expect(await screen.findByText("Owner confirmed")).toBeTruthy();
    expect(screen.getByText("The withdrawal is recorded.")).toBeTruthy();
  });

  it("intakeSection_withdrawalRefusedForGood_saysThatNothingWasStored", async () => {
    // The lead got another assignee while the landlord was on the phone: every later read is refused as well.
    const SAID = "You can't record this on this lead any more, so nothing was stored.";
    const none = () => json(404, { code: "NOT_FOUND" });
    const notMine = () => json(403, { code: "INTAKE_NOT_ASSIGNEE" });
    for (const [name, before, after] of [["intake off", off, none], ["intake off, still seen", off, notMine], ["intake on", null, none]] as const) {
      const { api, unmount } = show({ ...(before === null ? {} : { [READ_BLOCK]: before }), [READ_OFFER]: () => json(200, OFFER) });
      await screen.findByRole("button", { name: OPEN });
      api.answers[RECORD] = after;
      api.answers[READ_OFFER] = after;
      api.answers[READ_BLOCK] = none;
      await record();
      expect([name, (await screen.findByRole("alert")).textContent]).toEqual([name, expect.stringContaining(SAID)]);
      await waitFor(() => expect(asked(api).filter((address) => address === READ_BLOCK).length).toBeGreaterThan(1));
      await settle();
      expect([name, (await section()).textContent?.includes(SAID), screen.queryByRole("button")]).toEqual([name, true, null]);
      await signOut();
      unmount();
    }
  });

  it("intakePage_withdrawalRefusedForGood_saysItOnThePageThatIsLeft", async () => {
    const api = fakeApi({ ...BLOCK, suspensions: [] }, { answers: { [READ_OFFER]: () => json(200, OFFER) } });
    serve(api);
    renderSignedIn(<IntakePage leadId="L1" />);
    await screen.findByRole("button", { name: OPEN });
    for (const address of [RECORD, READ_OFFER, READ_BLOCK]) api.answers[address] = () => json(404, { code: "NOT_FOUND" });
    await record();
    expect(await screen.findByText("Inventory intake is not available for this lead.")).toBeTruthy();
    expect(screen.getByText("You can't record this on this lead any more, so nothing was stored.")).toBeTruthy();
  });

  it("intakePage_leadGone_leavesAlsoWhenTheIntakeCannotBeRead", async () => {
    const api = fakeApi({ ...BLOCK, suspensions: [] }, { answers: { [READ_OFFER]: () => json(200, OFFER) } });
    serve(api);
    renderSignedIn(<IntakePage leadId="L1" />);
    await screen.findByRole("button", { name: OPEN });
    api.answers[RECORD] = () => json(404, { code: "NOT_FOUND" });
    for (const address of [READ_OFFER, READ_BLOCK]) api.answers[address] = () => json(500, { code: "INTERNAL_ERROR" });
    await record();
    expect(await screen.findByText("Inventory intake is not available for this lead.")).toBeTruthy();
    expect(screen.getByText("You can't record this on this lead any more, so nothing was stored.")).toBeTruthy();
  });

  it("intakeSection_failedBlock_asksNothingMore", async () => {
    const { api } = show({ [READ_BLOCK]: () => json(500, { code: "INTERNAL_ERROR" }), [READ_OFFER]: () => json(200, OFFER) });
    expect(await screen.findByText("The intake could not be read.")).toBeTruthy();
    await settle();
    expect([asked(api), screen.queryByRole("button", { name: OPEN })]).toEqual([[READ_BLOCK], null]);
  });

  it("intakePage_withdrawnOnThePage_theStepsFollow", async () => {
    const waiting: IntakeBlock = {
      ...BLOCK,
      status: "AWAITING_OWNER",
      ownerPath: "PAPER",
      paperOwner: { state: "CHECK_REQUIRED", documentType: "SALE_CONTRACT", documentDate: "2019-05-20" },
      takesEvidence: true,
      selection: { spaceIds: ["S1"] },
      source: { rentalScope: "PARTS", spaces: [{ spaceId: "S1", code: "P101" }] },
      suspensions: [],
    };
    const api: FakeApi = fakeApi(waiting, { answers: { [READ_OFFER]: () => json(200, { ...OFFER, version: api.block.version }) } });
    api.answers[RECORD] = () => {
      api.block = { ...waiting, status: "DRAFT", version: 4, paperOwner: { state: "WITHDRAWN" } };
      return json(200, STOPPED);
    };
    serve(api);
    renderSignedIn(<IntakePage leadId="L1" />);
    await screen.findByRole("button", { name: OPEN });
    expect(titles()).toEqual(["Parts", "Landlord's paper", "The landlord withdraws"]);
    expect(screen.queryByText("The landlord withdrew this property")).toBeNull();

    await record();
    expect(await screen.findByText("The landlord withdrew this property")).toBeTruthy();
    expect(screen.getByText("The open work on this lead has stopped.")).toBeTruthy();
    expect(titles()).toEqual(["Parts", "Landlord's paper", "The landlord withdraws"]);
    // The block moved, so what can be recorded was read with it.
    await waitFor(() => expect(asked(api).filter((address) => address === READ_OFFER).length).toBeGreaterThan(1));
    await record();
    expect(api.sent.filter(({ method }) => method === "POST").map(({ body }) => (body as { expectedVersion: number }).expectedVersion)).toEqual([3, 4]);
  });

  it("restoredByTheBrowser_thePageReadsAgain", async () => {
    const draft: IntakeBlock = { ...BLOCK, selection: { spaceIds: ["S1"] }, suspensions: [] };
    const api: FakeApi = fakeApi(draft, { answers: { [READ_OFFER]: () => json(200, { ...OFFER, version: api.block.version }) } });
    serve(api);
    renderSignedIn(<IntakePage leadId="L1" />);
    await screen.findByRole("button", { name: OPEN });
    const reads = () => asked(api).filter((address) => address === READ_BLOCK).length;
    // Every page is shown once when it opens: that reads nothing a second time.
    await restorePage(false);
    await settle();
    expect(reads()).toBe(1);
    // Somebody else moved the intake while the browser kept the page.
    api.block = { ...draft, version: 9, status: "OWNER_CONFIRMED" };
    hidePage();
    await restorePage();
    await waitFor(() => expect(reads()).toBe(2));
    await screen.findByText("Owner confirmed");
    await waitFor(() => expect(asked(api).at(-1)).toBe(READ_OFFER));
  });

  it("restoredByTheBrowser_nothingTypedGoesWithTheNewerIntake", async () => {
    // Another account confirmed while the browser kept the page: what was written about the first one is not said of it.
    const waiting: IntakeBlock = { ...BLOCK, status: "OWNER_CONFIRMED", ownerCheck: "REQUIRED", selection: { spaceIds: ["S1"] }, suspensions: [] };
    const account = (proofId: string, accountAddressMasked: string) => () => json(200, { proofId, accountAddressMasked });
    const READ_CHECK = "GET /owner-check-context";
    const api = fakeApi(waiting, { userId: "U-manager", roles: ["SALES_MANAGER"], answers: { [READ_CHECK]: account("PR1", "a***@example.com") } });
    serve(api);
    renderSignedIn(<IntakePage leadId="L1" />);
    await screen.findByText("a***@example.com");
    type(screen.getByLabelText(/^Basis/), "The first account is the owner");
    hidePage();
    api.block = { ...waiting, version: 7 };
    api.answers[READ_CHECK] = account("PR2", "b***@example.com");
    await restorePage();
    await screen.findByText("b***@example.com");
    expect(screen.getByLabelText<HTMLTextAreaElement>(/^Basis/).value).toBe("");
  });

  it("restoredByTheBrowser_aSaveAnsweredMeanwhile_doesNotStopTheRead", async () => {
    const waiting: IntakeBlock = { ...BLOCK, status: "OWNER_CONFIRMED", ownerCheck: "REQUIRED", selection: { spaceIds: ["S1"] }, suspensions: [] };
    const held: Record<string, (response: Response) => void> = {};
    const hold = (name: string) => () => new Promise<Response>((resolve) => void (held[name] = resolve));
    const api = fakeApi(waiting, {
      userId: "U-manager",
      roles: ["SALES_MANAGER"],
      answers: {
        "GET /owner-check-context": () => json(200, { proofId: "PR1", accountAddressMasked: "a***@example.com" }),
        "POST /refusal": hold("save"),
      },
    });
    serve(api);
    renderSignedIn(<IntakePage leadId="L1" />);
    await screen.findByText("a***@example.com");
    type(screen.getByLabelText(/^Basis/), "A stranger answered");
    await press("Record a refusal");
    await waitFor(() => expect(held.save).toBeTruthy());
    api.answers[READ_BLOCK] = hold("read");
    await restorePage();
    await waitFor(() => expect(held.read).toBeTruthy());
    const first = held.read;
    const saved: IntakeBlock = { ...waiting, status: "DRAFT", version: 4, ownerCheck: "NONE" };
    await act(async () => held.save(json(200, saved)));
    // What was asked for before the save was stored may be older than it.
    api.answers[READ_BLOCK] = () => json(200, saved);
    await act(async () => first(json(200, waiting)));
    if (held.read !== first) await act(async () => held.read(json(200, saved)));
    expect(await screen.findByRole("heading", { level: 1 })).toBeTruthy();
    expect(screen.queryByText("Owner check by a manager")).toBeNull();
  });

  it("intakePage_earlierLandlordChosen_theWithdrawalSpeaksOfThatOne", async () => {
    // An account's row: the lead still speaks for the landlord of evidence on an earlier row (4.6, 4.8).
    const draft: IntakeBlock = { ...BLOCK, selection: { spaceIds: ["S1"] }, suspensions: [] };
    const CONTACT = "The landlord's contact";
    const left = { checkersLeft: 2, leadNumbersLeft: 1 };
    const none = { newest: [], total: 0 };
    const homes = (proofId: string | null) => (proofId === "PR0" ? 5 : 2);
    const api = fakeApi(draft, { userId: "U-manager", roles: ["SALES_MANAGER"] });
    const asId = () => new URLSearchParams(api.sent.at(-1)?.search).get("proofId");
    api.answers[READ_OFFER] = () => {
      const proofId = asId();
      return json(200, { scopes: ["PROPERTY", "LANDLORD"], version: 3, landlord: { proofId: proofId ?? "PR1", landlordVersion: 1, affectedProperties: homes(proofId) }, withdrawals: none });
    };
    api.answers["GET /landlord"] = () => {
      const proofId = asId();
      const managed = { proofId: proofId ?? "PR1", landlordVersion: 1, affectedProperties: homes(proofId), change: left, release: left, stops: none, withdrawals: none, otherLandlords: [{ proofId: proofId === null ? "PR0" : "PR1" }] };
      return json(200, { state: "NONE", fullName: proofId === null ? "Trần Thị Bình" : "Lê Văn An", phone: "+84905123456", managed });
    };
    serve(api);
    renderSignedIn(<IntakePage leadId="L1" />);
    await screen.findByRole("heading", { name: CONTACT });
    await press("Read the landlord's record");
    await screen.findByText("Trần Thị Bình");
    fireEvent.change(screen.getByLabelText("Which landlord"), { target: { value: "PR0" } });
    await screen.findByText("Lê Văn An");
    await screen.findByText("Everything of this landlord means the earlier landlord record that you opened above.");
    await press(OPEN);
    fireEvent.click(screen.getByRole("radio", { name: "Everything of this landlord" }));
    expect(screen.getByRole("button", { name: "Stop 5 properties" })).toBeTruthy();

    // Leaving forgets the choice: the next read is again about the landlord of now.
    hidePage();
    await waitFor(() => expect(screen.queryByText(/that you opened above/)).toBeNull());
    await waitFor(() => expect(api.sent.at(-1)).toMatchObject({ method: "GET", search: "" }));
    expect(document.body.textContent).not.toContain("Lê Văn An");
  });

  it("intakePage_saleLeaderOrNoRecord_hasNoContactPanel", async () => {
    const landlord = { proofId: "PR1", landlordVersion: 1, affectedProperties: 2 };
    for (const [roles, named] of [[["SALE_LEADER"], landlord], [["SALES_MANAGER"], null]] as const) {
      const offer = { scopes: named === null ? ["PROPERTY"] : ["PROPERTY", "LANDLORD"], version: 3, landlord: named, withdrawals: { newest: [], total: 0 } };
      const api = fakeApi({ ...BLOCK, suspensions: [] }, { userId: "U-manager", roles: [...roles], answers: { [READ_OFFER]: () => json(200, offer) } });
      serve(api);
      const { unmount } = renderSignedIn(<IntakePage leadId="L1" />);
      await screen.findByRole("button", { name: OPEN });
      expect([roles, titles().includes("The landlord's contact")]).toEqual([roles, false]);
      await signOut();
      unmount();
    }
  });

  it("intakePage_evidenceRecordedFirst_theWithdrawalAppears", async () => {
    // A lead whose owner nobody ever named has nothing to withdraw; the first evidence names one.
    const nothing: IntakeBlock = { ...BLOCK, ownerPath: "PAPER", paperOwner: { state: "NONE" }, takesEvidence: true, selection: { spaceIds: ["S1"] }, suspensions: [] };
    const api: FakeApi = fakeApi(nothing, {
      answers: { [READ_OFFER]: () => (api.block === nothing ? json(409, { code: "NOTHING_TO_WITHDRAW" }) : json(200, OFFER)) },
    });
    api.answers["PUT /landlord-evidence"] = () => {
      api.block = { ...nothing, version: 4, status: "AWAITING_OWNER", paperOwner: { state: "CHECK_REQUIRED" } };
      return json(200, api.block);
    };
    serve(api);
    renderSignedIn(<IntakePage leadId="L1" />);
    await screen.findByRole("button", { name: "Record the evidence" });
    await waitFor(() => expect(asked(api)).toContain(READ_OFFER));
    await settle();
    expect(titles()).not.toContain("The landlord withdraws");
    for (const [label, value] of [
      [/^Landlord's name/, "Trần Thị Bình"],
      [/^Landlord's phone/, "0905123456"],
      [/^Kind of paper/, "SALE_CONTRACT"],
      [/^Date on the paper/, "2019-05-20"],
      [/^File reference/, "HS-2026-00012"],
    ] as const) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    await press("Record the evidence");
    expect(await screen.findByRole("button", { name: OPEN })).toBeTruthy();
  });
});
