import { act, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// Only the network and the router are fakes: the page's own read takes the panel away that sent the command.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: vi.fn() }),
}));

import { SCRIPT_VERSION } from "../lib/paper-check-form";
import type { IntakeBlock } from "../types";

import { IntakePage } from "./intake-page";
import { fakeApi, json, KeptRoute, leaveOrReturn, press, renderSignedIn, serve, signOut, type } from "./intake-page.test-support";

// The whole page takes seconds to draw on a busy machine.
configure({ asyncUtilTimeout: 10_000 });

const NONE = { newest: [], total: 0 };
const BLOCK: IntakeBlock = { status: "OWNER_CONFIRMED", version: 5, gate: { ready: true, reasons: [] }, ownerPath: "PAPER", paperOwner: { state: "CHECKED" }, readiness: { state: "NONE", reasons: [] } };
const RECORD = {
  state: "CHECKED",
  fullName: "Trần Thị Bình",
  phone: "+84905123456",
  documentType: "SALE_CONTRACT",
  documentDate: "2019-05-20",
  fileReference: "HS-2026-00012",
  managed: { proofId: "PR1", landlordVersion: 4, affectedProperties: 1, change: { checkersLeft: 2, leadNumbersLeft: 1 }, release: null, otherLandlords: [], stops: NONE, withdrawals: NONE },
};
const OFFER = { scopes: ["LANDLORD"], version: 5, landlord: { proofId: "PR1", landlordVersion: 4, affectedProperties: 1 }, withdrawals: NONE };
const ACCEPTABLE = {
  proofId: "PR1",
  version: 5,
  landlordVersion: 4,
  questionVersion: SCRIPT_VERSION,
  accepted: false,
  onCurrentIntake: true,
  stopped: false,
  recheckDue: false,
  gateReady: true,
  documentType: "SALE_CONTRACT",
  storedName: "Trần Thị Bình",
  nameAfterCheck: "Trần Thị Bình",
  storedPhone: "+84905123456",
  storedPhoneNotAccepted: false,
  phoneDiffers: false,
  leadPhoneUsable: true,
};
const text = () => document.body.textContent ?? "";
const said = (words: string) => waitFor(() => expect(text()).toContain(words));

/** An answer that takes the network's time: the page has drawn the block that came before it. */
const afterADraw = (status: number, body: unknown) => new Promise<Response>((resolve) => void setTimeout(() => resolve(json(status, body)), 100));

async function open(block: IntakeBlock = BLOCK) {
  const api = fakeApi(block, { roles: ["SALES_MANAGER"], userId: "U-manager" });
  api.answers = {
    "GET /landlord": () => json(200, RECORD),
    "GET /landlord-withdrawals": () => json(200, OFFER),
    "GET /paper-check-context": () => json(200, { proofId: "PR1", version: 5, landlordVersion: 4, accepted: false, onCurrentIntake: true, storedName: "Trần Thị Bình" }),
  };
  serve(api);
  renderSignedIn(
    <KeptRoute>
      <IntakePage leadId="L1" />
    </KeptRoute>,
  );
  return api;
}
async function openContact() {
  const api = await open();
  await screen.findByRole("button", { name: "Read the landlord's record" });
  await press("Read the landlord's record");
  await screen.findByRole("form", { name: "Correct the evidence" });
  return api;
}
async function fillRefusal() {
  const api = await open({ ...BLOCK, paperOwner: { state: "CHECK_REQUIRED" } });
  await screen.findByRole("button", { name: "Read the evidence" });
  await press("Read the evidence");
  const form = within(await screen.findByRole("form", { name: "Refuse" }));
  type(form.getByLabelText(/^Reason/), "DOCUMENT_MISSING");
  type(form.getByLabelText(/^Who sent the lead/), "NOT_ASKED");
  type(form.getByLabelText(/^What you found/), "The folder is empty");
  return api;
}

async function fillAcceptance() {
  const api = await open({ ...BLOCK, paperOwner: { state: "CHECK_REQUIRED" } });
  api.answers["GET /paper-check-context"] = () => json(200, ACCEPTABLE);
  await screen.findByRole("button", { name: "Read the evidence" });
  await press("Read the evidence");
  const form = within(await screen.findByRole("form", { name: "Accept" }));
  fireEvent.click(form.getByRole("radio", { name: "In person, with the original paper" }));
  type(form.getByLabelText(/^Time of the meeting/), "2026-01-05T09:05");
  type(form.getByLabelText(/^Who sent the lead/), "LANDLORD");
  fireEvent.click(form.getByRole("checkbox", { name: /^The name on the paper is/ }));
  type(form.getByLabelText(/^What you heard/), "Met at the home");
  return api;
}

afterEach(signOut);

describe("IntakePage: a refusal outlives the panel that asked (PU-8)", () => {
  it("intakePage_checkRefusedAndLeadNoLongerOnPaper_saysSo", async () => {
    const api = await fillRefusal();
    api.answers["POST /refusal"] = () => {
      api.block = { ...BLOCK, version: 6, ownerPath: "ACCOUNT", paperOwner: null };
      api.answers["GET /paper-check-context"] = () => afterADraw(409, { code: "INTAKE_STATE" });
      return json(409, { code: "CONCURRENT_MODIFICATION" });
    };
    await press("Refuse the evidence");
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Read the evidence/ })).toBeNull());
    await said("Something changed on this intake. The page has been reloaded.");
  });

  it("intakePage_acceptanceRefusedAtAFieldThatIsGone_saysThatNothingWasStored", async () => {
    const api = await fillAcceptance();
    api.answers["POST /paper-check"] = () => {
      api.block = { ...BLOCK, version: 6, ownerPath: "ACCOUNT", paperOwner: null };
      api.answers["GET /paper-check-context"] = () => afterADraw(409, { code: "INTAKE_STATE" });
      return json(400, { code: "PAPER_CHECK_INCOMPLETE", errors: [{ field: "contactedAt", message: "server text" }] });
    };
    await press("Accept the evidence");
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Read the evidence/ })).toBeNull());
    await said("The check was not stored: something changed on this lead meanwhile.");
  });

  it("intakePage_checkRefusedAfterLeaving_saysNothingOnTheWayBack", async () => {
    const api = await fillRefusal();
    let answer: (response: Response) => void = () => undefined;
    api.answers["POST /refusal"] = () => new Promise((resolve) => void (answer = resolve));
    await press("Refuse the evidence");
    await waitFor(() => expect(api.sent.at(-1)?.method).toBe("POST"));
    await leaveOrReturn();
    await leaveOrReturn();
    await screen.findByRole("button", { name: "Read the evidence" });
    const before = api.sent.length;
    await act(async () => answer(json(409, { code: "CONCURRENT_MODIFICATION" })));
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Read the evidence" }).disabled).toBe(false));
    expect([api.sent.length - before, text().includes("Something changed")]).toEqual([0, false]);
  });

  it("intakePage_contactRefusedAndTheEvidenceGone_saysSo", async () => {
    const api = await openContact();
    api.answers["PUT /landlord/contact"] = () => {
      api.answers["GET /landlord-withdrawals"] = () => json(404, { code: "NOT_FOUND" });
      return json(404, { code: "NOT_FOUND" });
    };
    type(screen.getByLabelText(/^Phone/), "0905000222");
    await press("Save the new contact");
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Read the (landlord's )?record/ })).toBeNull());
    await said("The evidence no longer speaks for this landlord, so nothing was stored.");
  });

  it("intakePage_correctionRefusedAndTheLeadHandedOver_saysSo", async () => {
    const api = await openContact();
    api.answers["POST /corrections"] = () => {
      api.answers["GET /L1"] = () => json(200, { id: "L1", version: 2, assignedUserId: "U-manager", requestCode: "SV-E2EA-AA2N" });
      api.answers["GET /landlord"] = () => afterADraw(200, { ...RECORD, managed: null });
      return json(409, { code: "CONCURRENT_MODIFICATION" });
    };
    const form = screen.getByRole("form", { name: "Correct the evidence" });
    fireEvent.change(within(form).getByLabelText(/^File reference/), { target: { value: "HS-2026-00013" } });
    await press("Save the corrected evidence");
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Read the (landlord's )?record/ })).toBeNull());
    await said("Something changed in the landlord's record, so nothing was stored.");
  });
});
