import { act, configure, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// Only the network and the router are fakes: which panels the page keeps is what is under test.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: vi.fn() }),
}));

import { IntakePage } from "./intake-page";
import { fakeApi, type FakeApi, json, press, renderSignedIn, serve, signOut } from "./intake-page.test-support";

// The whole page takes seconds to draw on a busy machine.
configure({ asyncUtilTimeout: 10_000 });

const NONE = { newest: [], total: 0 };
const RECORD = {
  state: "CHECKED",
  fullName: "Trần Thị Bình",
  phone: "+84905123456",
  managed: {
    proofId: "PR1",
    landlordVersion: 4,
    affectedProperties: 1,
    change: { checkersLeft: 2, leadNumbersLeft: 1 },
    release: null,
    otherLandlords: [{ proofId: "PR0" }],
    stops: NONE,
    withdrawals: NONE,
  },
};
const EARLIER = { ...RECORD, fullName: "Lê Văn An", managed: { ...RECORD.managed, proofId: "PR0", otherLandlords: [{ proofId: "PR1" }] } };
const OFFER = { scopes: ["LANDLORD"], version: 5, landlord: { proofId: "PR1", landlordVersion: 4, affectedProperties: 1 }, withdrawals: NONE };
const READ = "Read the landlord's record";
const looks = (api: FakeApi) => api.sent.filter(({ path }) => path.endsWith("/landlord")).map(({ search }) => search);
const withdrawalReads = (api: FakeApi) => api.sent.filter(({ path }) => path.endsWith("/landlord-withdrawals")).map(({ search }) => search);
const which = () => screen.findByLabelText<HTMLSelectElement>("Which landlord");
const choose = async (value: string) => {
  const field = await which();
  await waitFor(() => expect(field.disabled).toBe(false));
  await act(async () => void fireEvent.change(field, { target: { value } }));
};

/** The server; it knows the earlier evidence while `earlier` is true. */
async function open(earlier: boolean) {
  const api = fakeApi(
    { status: "OWNER_CONFIRMED", version: 5, gate: { ready: true, reasons: [] }, ownerPath: "PAPER", paperOwner: { state: "CHECKED" }, readiness: { state: "NONE", reasons: [] } },
    { roles: ["SALES_MANAGER"], userId: "U-manager" },
  );
  const asked = (path: string) => api.sent.filter((call) => call.path.endsWith(path)).at(-1)?.search ?? "";
  api.answers = {
    "GET /landlord": () => (asked("/landlord") === "" ? json(200, RECORD) : earlier ? json(200, EARLIER) : json(404, { code: "NOT_FOUND" })),
    "GET /landlord-withdrawals": () => (asked("/landlord-withdrawals") === "" || earlier ? json(200, OFFER) : json(404, { code: "NOT_FOUND" })),
  };
  serve(api);
  renderSignedIn(<IntakePage leadId="L1" />);
  await screen.findByRole("button", { name: READ });
  await press(READ);
  await screen.findByRole("form", { name: "Change the name or the phone" });
  return api;
}

afterEach(signOut);

describe("IntakePage: the contact of an earlier landlord (PL-46)", () => {
  it("intakePage_earlierEvidenceGone_theWayBackShowsWhatItReads", async () => {
    const api = await open(false);
    await choose("PR0");
    expect(await screen.findByText("The evidence of this landlord record no longer stands. Choose the landlord of now.")).toBeTruthy();
    await choose("");
    // Each look is logged, so the one that was asked for is shown.
    await waitFor(() => expect(document.body.textContent).toContain("Trần Thị Bình"));
    expect([(await which()).value, looks(api)]).toEqual(["", ["", "?proofId=PR0", ""]]);
  });

  it("intakePage_leadHandedToTheManager_takesTheEarlierRecordAway", async () => {
    const api = await open(true);
    await choose("PR0");
    await waitFor(() => expect(document.body.textContent).toContain("Lê Văn An"));
    await waitFor(() => expect(document.body.textContent).toContain("the earlier landlord record that you opened above"));
    api.answers["GET /owner-leads/L1"] = () => json(200, { id: "L1", version: 2, assignedUserId: "U-manager", requestCode: "SV-E2EA-AA2N" });
    api.answers["GET /L1"] = api.answers["GET /owner-leads/L1"];
    // Whoever works the lead reads less than a manager does (PL-18).
    api.answers["PUT /landlord/contact"] = () => json(404, { code: "NOT_FOUND" });
    fireEvent.change(screen.getByLabelText(/^Phone/), { target: { value: "0905000222" } });
    await press("Save the new contact");
    await waitFor(() => expect(screen.queryByRole("button", { name: READ })).toBeNull());
    expect(document.body.textContent).not.toContain("Lê Văn An");
    // "Everything of this landlord" is the landlord of now again: nothing on the page speaks of the earlier one any more.
    await waitFor(() => expect(withdrawalReads(api).at(-1)).toBe(""));
    await waitFor(() => expect(document.body.textContent).toContain("The landlord withdraws"));
    expect(document.body.textContent).not.toContain("the earlier landlord record that you opened above");

    // Handed on to somebody else, found by a withdrawal that is refused: the choice of before does not come back with the panel.
    api.answers["GET /owner-leads/L1"] = () => json(200, { id: "L1", version: 3, assignedUserId: "U-sale", requestCode: "SV-E2EA-AA2N" });
    api.answers["GET /L1"] = api.answers["GET /owner-leads/L1"];
    api.answers["POST /landlord-withdrawals"] = () => json(409, { code: "CONCURRENT_MODIFICATION" });
    await press("Record that the landlord withdraws");
    fireEvent.change(screen.getByLabelText(/^How 43space was told/), { target: { value: "PHONE_CALL" } });
    fireEvent.change(screen.getByLabelText(/^Who said so/), { target: { value: "LANDLORD" } });
    await press("Stop 1 property");
    await screen.findByRole("button", { name: READ });
    await press(READ);
    await waitFor(() => expect(looks(api)).toHaveLength(3));
    expect(looks(api).at(-1)).toBe("");
  });
});
