import { configure, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { IntakeBlock } from "../types";

// Only the network and the router are fakes: the whole page as staff see it.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: vi.fn() }),
}));

import { IntakePage } from "./intake-page";
import { fakeApi, hidePage, json, KeptRoute, leaveOrReturn, press, renderSignedIn, serve, signOut, titles, type } from "./intake-page.test-support";

// The whole page takes seconds to draw on a busy machine.
configure({ asyncUtilTimeout: 10_000 });

const ASKED: IntakeBlock = {
  status: "AWAITING_OWNER",
  version: 3,
  gate: { ready: true, reasons: [] },
  caseState: "NONE",
  ownerPath: "ACCOUNT",
  paperOwner: null,
  ownerState: "WAITING",
  ownerCheck: "NONE",
  takesEvidence: true,
  selection: { spaceIds: ["S1"] },
  source: { rentalScope: "PARTS", spaces: [{ spaceId: "S1", code: "P101" }] },
  suspensions: [],
};
const ON_PAPER: IntakeBlock = { ...ASKED, version: 4, ownerPath: "PAPER", ownerState: "NONE", paperOwner: { state: "CHECK_REQUIRED", documentType: "SALE_CONTRACT", documentDate: "2019-05-20" } };
const NAME = "Trần Thị Bình";
const PHONE = "0905123456";
const REFERENCE = "HS-2026-00012";
const OFFER = "The landlord signs on paper instead";
const SUBMIT = "Record the evidence";
const ENDS =
  "The request to the owner's account ends, and so does a confirmation. Target and availability are cleared, and a duplicate check that waits is closed. This intake can't go back to the account.";

async function open(block: IntakeBlock = ASKED) {
  const api = fakeApi(block);
  serve(api);
  renderSignedIn(
    <KeptRoute>
      <IntakePage leadId="L1" />
    </KeptRoute>,
  );
  await screen.findByRole("heading", { level: 1, name: "Inventory intake" });
  return api;
}
const name = () => screen.getByLabelText<HTMLInputElement>(/^Landlord's name/);
const phone = () => screen.getByLabelText<HTMLInputElement>(/^Landlord's phone/);
function fill(): void {
  type(name(), NAME);
  type(phone(), PHONE);
  type(screen.getByLabelText(/^Kind of paper/), "SALE_CONTRACT");
  type(screen.getByLabelText(/^Date on the paper/), "2019-05-20");
  type(screen.getByLabelText(/^File reference/), REFERENCE);
}
const has = (button: string) => screen.queryByRole("button", { name: button }) !== null;

afterEach(signOut);

describe("Moving an open account intake to paper (BR-31, PU-10)", { timeout: 60_000 }, () => {
  it("paperOffer_press_saysWhatEndsBeforeTheForm", async () => {
    await open();
    expect(titles()).toEqual(["Parts", "Owner confirmation", "Move to paper"]);
    expect([has(OFFER), has(SUBMIT), screen.queryByText(ENDS)]).toEqual([true, false, null]);
    // It also stands beside a confirmation and an open case, where no form asks the account again.
    expect(screen.getByText("If the landlord signs on paper, record here what the paper says.")).toBeTruthy();
    await press(OFFER);
    const ends = screen.getByText(ENDS);
    expect(ends.compareDocumentPosition(name()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // It takes the focus of the button that is gone, so it is read out before the first field.
    await waitFor(() => expect(document.activeElement).toBe(ends));
    expect(has(OFFER)).toBe(false);
  });

  it("paperOffer_saved_theRowIsOnPaper", async () => {
    const api = await open();
    api.answers["PUT /landlord-evidence"] = () => {
      api.block = ON_PAPER;
      return json(200, ON_PAPER);
    };
    await press(OFFER);
    fill();
    await press(SUBMIT);
    expect(await screen.findByText("The evidence is recorded. It waits for a manager's check.")).toBeTruthy();
    expect(titles()).toEqual(["Parts", "Landlord's paper"]);
    expect(screen.getByRole("heading", { level: 1 }).nextElementSibling?.textContent).toBe("Waiting for the paper check");
    expect(api.sent.filter(({ method }) => method !== "GET").map(({ path, body }) => [path.split("/owner-leads/")[1], body])).toEqual([
      [
        "L1/inventory-intake/landlord-evidence",
        { fullName: NAME, phone: PHONE, documentType: "SALE_CONTRACT", documentDate: "2019-05-20", fileReference: REFERENCE, expectedVersion: 3 },
      ],
    ]);
    for (const secret of [NAME, PHONE, REFERENCE]) expect([secret, document.body.innerHTML.includes(secret)]).toEqual([secret, false]);
  });

  it("paperOffer_conflict_keepsWhatWasTyped", async () => {
    const api = await open();
    api.answers["PUT /landlord-evidence"] = () => {
      api.block = { ...ASKED, version: 5 };
      return json(409, { code: "CONCURRENT_MODIFICATION" });
    };
    await press(OFFER);
    fill();
    await press(SUBMIT);
    expect(await screen.findByText("Something changed on this intake. The page has been reloaded.")).toBeTruthy();
    expect([name().value, phone().value]).toEqual([NAME, PHONE]);
  });

  it("paperOffer_pathClosedMeanwhile_takesTheFormAway", async () => {
    const api = await open();
    api.answers["PUT /landlord-evidence"] = () => json(409, { code: "OWNER_PATH_CLOSED" });
    await press(OFFER);
    fill();
    await press(SUBMIT);
    // Each try counts against the Sale's attempts, so no second one is offered.
    expect(await screen.findByText("Evidence on paper can't be recorded here now. Ask a manager.")).toBeTruthy();
    expect([has(SUBMIT), has(OFFER), screen.queryByText(ENDS)]).toEqual([false, false, null]);
    expect(api.sent.filter(({ method }) => method === "PUT")).toHaveLength(1);
  });

  it("paperOffer_leftThePage_forgetsWhatWasTyped", async () => {
    await open();
    await press(OFFER);
    fill();
    hidePage();
    expect([has(OFFER), has(SUBMIT), document.body.innerHTML.includes(NAME)]).toEqual([true, false, false]);
    await press(OFFER);
    expect([name().value, phone().value]).toEqual(["", ""]);

    fill();
    await leaveOrReturn();
    await leaveOrReturn();
    await screen.findByRole("heading", { level: 1, name: "Inventory intake" });
    await press(OFFER);
    expect([name().value, phone().value]).toEqual(["", ""]);
  });
});
