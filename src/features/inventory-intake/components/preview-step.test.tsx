import { act, configure, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as intakeApi from "../services/intake-api";
import type { IntakeBlock, IntakePreview } from "../types";

// Only the network and the router are fakes: a refusal of the completion shows above the steps, on the page.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: vi.fn() }),
}));

import { IntakePage } from "./intake-page";
import { answered, type FakeApi, fakeApi, hidePage, json, press, refused, renderSignedIn, renderStep, serve, showPage, signOut, titles } from "./intake-page.test-support";
import { PreviewStep } from "./preview-step";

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

afterEach(async () => {
  vi.restoreAllMocks();
  await signOut();
});

describe("The preview of a page that was left (plan Global Constraints)", () => {
  const NAME = "Trần Thị Bình";
  const onPaper = PREVIEW as IntakePreview;
  const paperPreview = answered(onPaper);

  it("previewStep_paperPageLeft_forgetsTheLandlordAndReadsAgainOnReturn", async () => {
    const getPreview = vi.spyOn(intakeApi, "getIntakePreview").mockResolvedValue(paperPreview);
    renderStep(<PreviewStep />, { block: READY });
    expect(await screen.findByText(NAME)).toBeTruthy();
    hidePage();
    expect(screen.queryByText(NAME)).toBeNull();
    await act(async () => undefined);
    expect(getPreview).toHaveBeenCalledTimes(1);
    showPage();
    expect(await screen.findByText(NAME)).toBeTruthy();
    expect(getPreview).toHaveBeenCalledTimes(2);
  });

  it("previewStep_paperAnswerAfterLeaving_isDropped", async () => {
    let answer: (result: typeof paperPreview) => void = () => undefined;
    vi.spyOn(intakeApi, "getIntakePreview").mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    renderStep(<PreviewStep />, { block: READY });
    hidePage();
    await act(async () => answer(paperPreview));
    expect(screen.queryByText(NAME)).toBeNull();
  });

  it("previewStep_leftWhileCompleting_sendsOnceAndReadsAgain", async () => {
    const getPreview = vi.spyOn(intakeApi, "getIntakePreview").mockResolvedValue(paperPreview);
    let answer: (result: ReturnType<typeof refused>) => void = () => undefined;
    const complete = vi.spyOn(intakeApi, "completeIntake").mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    renderStep(<PreviewStep />, { block: READY });
    await screen.findByRole("button", { name: COMPLETE });
    await press(COMPLETE);
    hidePage();
    showPage();
    await act(async () => answer(refused(409, "CONCURRENT_MODIFICATION")));
    const button = await screen.findByRole<HTMLButtonElement>("button", { name: COMPLETE });
    await waitFor(() => expect(button.disabled).toBe(false));
    expect(screen.getByText(NAME)).toBeTruthy();
    expect([complete.mock.calls.length, getPreview.mock.calls.length]).toEqual([1, 3]);
  });

  it("previewStep_accountPageLeft_staysAsToday", async () => {
    const owner = { state: "CONFIRMED", check: "DONE", accountAddressMasked: "o***@example.com" } as const;
    const getPreview = vi.spyOn(intakeApi, "getIntakePreview").mockResolvedValue(answered({ ...onPaper, owner, landlord: null }));
    for (const ownerPath of ["ACCOUNT", null, undefined] as const) {
      getPreview.mockClear();
      const { unmount } = renderStep(<PreviewStep />, { block: { ...READY, ownerPath, paperOwner: null } });
      expect(await screen.findByText("o***@example.com")).toBeTruthy();
      hidePage();
      showPage();
      await act(async () => undefined);
      expect([screen.queryByText("o***@example.com") !== null, getPreview.mock.calls.length]).toEqual([true, 1]);
      unmount();
    }
  });
});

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
