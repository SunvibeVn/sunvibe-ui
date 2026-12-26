import { configure, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { IntakeBlock } from "../types";

// Only the network and the router are fakes: a refusal of the completion shows above the steps, on the page.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: vi.fn() }),
}));

import { IntakePage } from "./intake-page";
import { type FakeApi, fakeApi, json, press, renderSignedIn, serve, signOut, titles } from "./intake-page.test-support";

// The whole page takes seconds to draw on a busy machine.
configure({ asyncUtilTimeout: 10_000 });

const READY: IntakeBlock = {
  status: "OWNER_CONFIRMED",
  version: 6,
  gate: { ready: true, reasons: [] },
  caseState: "NONE",
  ownerPath: "PAPER",
  paperOwner: { state: "CHECKED" },
  ownerState: "NONE",
  ownerCheck: "NONE",
  selection: { spaceIds: ["S1"] },
  source: { rentalScope: "PARTS", spaces: [{ spaceId: "S1", code: "P101" }] },
  target: { mode: "CREATE" },
  availability: [{ spaceId: "S1", state: "VACANT", contactedOn: "2026-12-26", note: "Said vacant" }],
  suspensions: [],
};
const PREVIEW = {
  previewHash: "hash",
  owner: null,
  landlord: { fullName: "Trần Thị Bình", documentType: "SALE_CONTRACT", documentDate: "2019-05-20", state: "CHECKED" },
  units: [],
};
const COMPLETE = "Complete the intake";

async function open(refusal: () => Response): Promise<FakeApi> {
  const api = fakeApi(READY);
  api.answers["GET /inventory-intake/preview"] = () => json(200, PREVIEW);
  api.answers["POST /inventory-intake/completion"] = refusal;
  serve(api);
  renderSignedIn(<IntakePage leadId="L1" />);
  await screen.findByRole("button", { name: COMPLETE });
  return api;
}
const previews = (api: FakeApi) => api.sent.filter(({ path }) => path.endsWith("/preview")).length;

afterEach(signOut);

describe("The completion of a landlord's paper", { timeout: 60_000 }, () => {
  it("previewStep_paperProofRefused_sendsToAManagerOrShowsTheNewState", async () => {
    // The evidence still reads as checked: only a manager can clear what stands in the way.
    const api = await open(() => json(409, { code: "OWNER_PROOF_REQUIRED" }));
    await press(COMPLETE);
    expect(await screen.findByText("A manager has to look at the landlord's record. Nothing you record here changes that.")).toBeTruthy();

    // It ended meanwhile: the page shows the new state and what to do.
    api.answers["POST /inventory-intake/completion"] = () => {
      api.block = { ...READY, version: 7, paperOwner: { state: "STOPPED" } };
      return json(409, { code: "OWNER_PROOF_REQUIRED" });
    };
    await press(COMPLETE);
    expect(await screen.findByText("The landlord's evidence no longer carries this intake. The page has been reloaded.")).toBeTruthy();
    expect(screen.getByText("The landlord stopped everything")).toBeTruthy();
    expect(titles()).toEqual(["Parts", "Landlord's paper"]);
  });

  it("previewStep_paperContactNotAccepted_saysThatNothingWasWritten", async () => {
    const api = await open(() => json(400, { code: "LANDLORD_CONTACT_NOT_ACCEPTED", errors: [{ field: "phone", message: "x" }] }));
    expect(previews(api)).toBe(1);
    await press(COMPLETE);
    const said = await screen.findAllByText("The landlord's number can't be used now, so nothing was written. A manager has to look at the landlord's record.");
    expect(said).toHaveLength(1);
    // Nothing of the refused preview can be completed any more.
    await waitFor(() => expect(previews(api)).toBe(2));
    await screen.findByRole("button", { name: COMPLETE });
  });
});
