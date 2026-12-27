import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { IntakeBlock } from "../types";

// Only the network and the router are fakes: the whole page as staff see it.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: vi.fn() }),
}));

import { IntakePage } from "./intake-page";
import { type FakeApi, fakeApi, json, press, renderSignedIn, serve, signOut, titles, type } from "./intake-page.test-support";

// The whole page takes seconds to draw on a busy machine.
configure({ asyncUtilTimeout: 10_000 });

const DRAFT: IntakeBlock = {
  status: "DRAFT",
  version: 3,
  gate: { ready: true, reasons: [] },
  caseState: "NONE",
  ownerPath: "PAPER",
  paperOwner: { state: "NONE" },
  ownerState: "NONE",
  ownerCheck: "NONE",
  selection: { spaceIds: ["S1"] },
  source: { rentalScope: "PARTS", spaces: [{ spaceId: "S1", code: "P101" }, { spaceId: "S2", code: "P102" }] },
  suspensions: [],
};
const WAITING: IntakeBlock = {
  ...DRAFT,
  status: "AWAITING_OWNER",
  version: 4,
  paperOwner: { state: "CHECK_REQUIRED", documentType: "SALE_CONTRACT", documentDate: "2019-05-20" },
};
const CHECKED: IntakeBlock = { ...WAITING, status: "OWNER_CONFIRMED", version: 5, paperOwner: { ...WAITING.paperOwner, state: "CHECKED" } };
const NAME = "Trần Thị Bình";
const PHONE = "0905123456";
const REFERENCE = "HS-2026-00012";

async function open(block: IntakeBlock, change: Partial<FakeApi> = {}): Promise<FakeApi> {
  const api = fakeApi(block, change);
  serve(api);
  renderSignedIn(<IntakePage leadId="L1" />);
  await screen.findByRole("heading", { level: 1, name: "Inventory intake" });
  return api;
}
const badge = () => screen.getByRole("heading", { level: 1 }).nextElementSibling?.textContent;
/** Every address asked for and everything the browser stores. */
const traces = (api: FakeApi) =>
  JSON.stringify([api.sent.map(({ path, search }) => path + search), { ...localStorage }, { ...sessionStorage }, document.cookie, window.location.href]);

afterEach(signOut);

describe("The intake page of a landlord who signs on paper", { timeout: 60_000 }, () => {
  it("paperRow_recordThenWait_theWholePage", async () => {
    const api = await open(DRAFT);
    api.answers["PUT /landlord-evidence"] = () => {
      api.block = WAITING;
      return json(200, WAITING);
    };
    expect([badge(), titles()]).toEqual(["Parts selected", ["Parts", "Landlord's paper"]]);
    type(screen.getByLabelText(/^Landlord's name/), NAME);
    type(screen.getByLabelText(/^Landlord's phone/), PHONE);
    type(screen.getByLabelText(/^Kind of paper/), "SALE_CONTRACT");
    type(screen.getByLabelText(/^Date on the paper/), "2019-05-20");
    type(screen.getByLabelText(/^File reference/), REFERENCE);
    await press("Record the evidence");

    const done = await screen.findByText("The evidence is recorded. It waits for a manager's check.");
    await waitFor(() => expect(document.activeElement?.contains(done)).toBe(true));
    expect([badge(), titles()]).toEqual(["Waiting for the paper check", ["Parts", "Landlord's paper"]]);
    expect(screen.queryByRole("button", { name: "Record the evidence" })).toBeNull();
    expect(api.sent.filter(({ method }) => method !== "GET").map(({ path, body }) => [path.split("/owner-leads/")[1], body])).toEqual([
      [
        "L1/inventory-intake/landlord-evidence",
        { fullName: NAME, phone: PHONE, documentType: "SALE_CONTRACT", documentDate: "2019-05-20", fileReference: REFERENCE, expectedVersion: 3 },
      ],
    ]);
    // Personal data travels in the body alone, and nothing of it stays on screen.
    for (const secret of [NAME, encodeURIComponent(NAME), PHONE, REFERENCE]) {
      expect([secret, traces(api).includes(secret), document.body.innerHTML.includes(secret)]).toEqual([secret, false, false]);
    }
  });

  it("paperRow_pathClosedMeanwhile_takesTheFormAwayAndSaysSo", async () => {
    const api = await open(DRAFT);
    api.answers["PUT /landlord-evidence"] = () => json(409, { code: "OWNER_PATH_CLOSED" });
    type(screen.getByLabelText(/^Landlord's name/), NAME);
    type(screen.getByLabelText(/^Landlord's phone/), PHONE);
    type(screen.getByLabelText(/^Kind of paper/), "SALE_CONTRACT");
    type(screen.getByLabelText(/^Date on the paper/), "2019-05-20");
    type(screen.getByLabelText(/^File reference/), REFERENCE);
    await press("Record the evidence");
    // Each try counts against the Sale's attempts, so no second one is offered.
    expect(await screen.findByText("Evidence on paper can't be recorded here now. Ask a manager.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Record the evidence" })).toBeNull();
    expect(api.sent.filter(({ method }) => method === "PUT")).toHaveLength(1);
  });

  it("paperRow_checked_opensTheTargetAndSaysPaperChecked", async () => {
    await open(CHECKED);
    expect([badge(), titles()]).toEqual(["Paper checked", ["Parts", "Landlord's paper", "Target"]]);
    expect(document.body.textContent).not.toMatch(/verified/i);
  });

  it("paperRow_commandRefusedForItsEvidence_saysWhatThePageNowShows", async () => {
    const api = await open(CHECKED);
    const stopped: IntakeBlock = { ...CHECKED, version: 6, paperOwner: { ...WAITING.paperOwner, state: "STOPPED" } };
    api.answers["PUT /selection"] = () => {
      api.block = stopped;
      return json(409, { code: "OWNER_PROOF_REQUIRED" });
    };
    fireEvent.click(screen.getByRole("checkbox", { name: "P102" }));
    expect(screen.getByText("Saving a new selection ends the landlord's evidence, and clears the target and availability.")).toBeTruthy();
    await press("Save the selection");
    expect(await screen.findByText("The landlord's evidence no longer carries this intake. The page has been reloaded.")).toBeTruthy();
    expect([badge(), titles()]).toEqual(["Paper check on hold", ["Parts", "Landlord's paper"]]);
    expect(screen.queryByText("This needs a checked owner confirmation first.")).toBeNull();
  });

  it("paperRow_checkByAManager_theWholePage", async () => {
    const api = await open(WAITING, { roles: ["SALES_MANAGER"], userId: "U-manager" });
    const context = {
      proofId: "PR1", version: 4, landlordVersion: 2, questionVersion: "landlord-check-2026-12", accepted: false, onCurrentIntake: true, gateReady: true,
      recheckDue: false, stopped: false, countingRefusalUsed: false, storedPhoneNotAccepted: false, documentType: "SALE_CONTRACT", documentDate: "2019-05-20",
      fileReference: REFERENCE, typedName: NAME, typedPhone: "+84905123456", storedName: NAME, storedPhone: "+84905123456", nameDiffers: false, phoneDiffers: false,
      nameAfterCheck: NAME, sameAsLeadPhone: false, leadPhoneUsable: true, signals: {}, refusals: [],
    };
    api.answers["GET /paper-check-context"] = () => json(200, context);
    api.answers["POST /paper-check"] = () => {
      api.block = CHECKED;
      return json(200, CHECKED);
    };
    expect(titles()).toEqual(["Parts", "Landlord's paper", "Paper check by a manager", "Suspensions"]);
    expect(api.sent.some(({ path }) => path.endsWith("/paper-check-context") || path.endsWith("/landlord"))).toBe(false);
    await press("Read the evidence");
    fireEvent.click(await screen.findByRole("radio", { name: "In person, with the original paper" }));
    const form = within(screen.getByRole("form", { name: "Accept" }));
    type(form.getByLabelText(/^Time of the meeting/), "2026-12-20T09:05");
    type(form.getByLabelText(/^Who sent the lead/), "OTHER_NOT_STAFF");
    fireEvent.click(form.getByRole("checkbox", { name: `The name on the paper is ${NAME}` }));
    type(form.getByLabelText(/^What you heard/), "Showed the original");
    await press("Accept the evidence");

    expect(await screen.findByText("The evidence is accepted.")).toBeTruthy();
    expect([badge(), titles()]).toEqual(["Paper checked", ["Parts", "Landlord's paper", "Target", "Paper check by a manager", "Suspensions"]]);
    expect(api.sent.filter(({ method }) => method === "POST")).toHaveLength(1);
    for (const secret of [NAME, encodeURIComponent(NAME), "905123456", REFERENCE, "Showed the original"]) {
      expect([secret, traces(api).includes(secret), document.body.innerHTML.includes(secret)]).toEqual([secret, false, false]);
    }
  });

  it("paperRow_caseAnswered_saysWhyAndTakesTheEvidenceAgain", async () => {
    // A manager answered in a duplicate case: the row went back to its parts, and the evidence ended (PL-37).
    const api = await open({ ...DRAFT, version: 6, paperOwner: { ...WAITING.paperOwner, state: "CASE_ANSWERED" } });
    expect([badge(), titles()]).toEqual(["Parts selected", ["Parts", "Landlord's paper"]]);
    expect(screen.getByText("A manager's answer in a duplicate case ended this evidence")).toBeTruthy();
    expect(screen.getByText("Record the evidence again.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Record the evidence" })).toBeTruthy();
    for (const secret of [NAME, "905123456", "/inventory-cases"]) expect([secret, document.body.innerHTML.includes(secret)]).toEqual([secret, false]);
    expect(api.sent.some(({ path }) => path.endsWith("/landlord"))).toBe(false);
  });

  it("paperRow_caseAnsweredOnAResult_sendsToTheManagers", async () => {
    await open({
      ...CHECKED,
      status: "COMPLETED",
      paperOwner: { ...WAITING.paperOwner, state: "CASE_ANSWERED" },
      result: { propertyCode: "SV-HOU-001" },
      readiness: { state: "SUSPENDED", reasons: ["OWNER_NOT_CONFIRMED"], units: [] },
    });
    expect(badge()).toBe("Completed");
    expect(screen.getByText("The managers have to answer the case first. Evidence recorded before that wins nothing.")).toBeTruthy();
  });

  it("ownerPathUnknown_keepsTheAccountStepsOfToday", async () => {
    const lost: IntakeBlock = {
      ...DRAFT,
      status: "COMPLETED",
      ownerPath: null,
      paperOwner: null,
      result: { propertyCode: "SV-HOU-001" },
      readiness: { state: "SUSPENDED", reasons: ["OWNER_NOT_CONFIRMED"], units: [] },
    };
    // The home of an account's result is gone: the account path goes on as before the paper path (BR-31, spec PL-33).
    const api = await open(lost);
    api.answers["POST /owner-confirmation"] = () => json(409, { code: "OWNER_PATH_CLOSED" });
    expect([badge(), titles()]).toEqual(["Completed", ["Result", "Owner confirmation"]]);
    type(screen.getByRole("textbox", { name: /^Owner's email/ }), "owner@example.com");
    await press("Create the request");
    // Where the server closes both paths, its refusal says what to do.
    expect(await screen.findByText("The owner can't be recorded this way on this intake now. Ask a manager. The page has been reloaded.")).toBeTruthy();
  });
});
