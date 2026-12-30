import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { IntakeBlock, IntakeLandlord } from "../types";

vi.mock("../services/landlord-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/landlord-api")>()),
  getLandlord: vi.fn(),
  correctLandlordEvidence: vi.fn(),
}));

import { correctLandlordEvidence, getLandlord } from "../services/landlord-api";

import { answered, hidePage, press, refused, renderStep, type } from "./intake-page.test-support";
import { LandlordContactPanel } from "./landlord-contact-panel";

const NONE = { newest: [], total: 0 };
const RECORD: IntakeLandlord = {
  state: "CHECKED",
  fullName: "Trần Thị Bình",
  phone: "+84905123456",
  documentType: "SALE_CONTRACT",
  documentDate: "2019-05-20",
  fileReference: "HS-2026-00012",
  managed: {
    proofId: "PR1",
    landlordVersion: 4,
    recordState: "ACTIVE",
    affectedProperties: 3,
    change: { checkersLeft: 2, leadNumbersLeft: 1 },
    release: { checkersLeft: 2, leadNumbersLeft: 1 },
    otherLandlords: [{ proofId: "PR0" }],
    stops: NONE,
    withdrawals: NONE,
  },
};
const OPEN_ROW: IntakeBlock = { status: "OWNER_CONFIRMED", version: 7, gate: { ready: true }, ownerPath: "PAPER", paperOwner: { state: "CHECKED" } };
const RESULT: IntakeBlock = { ...OPEN_ROW, status: "COMPLETED", readiness: { state: "USABLE", reasons: [] } };
const CHECKER = { assignee: false, manager: true, checker: true };
const TITLE = "Correct the evidence";
const SUBMIT = "Save the corrected evidence";
const reads = vi.mocked(getLandlord);
const corrections = vi.mocked(correctLandlordEvidence);

const form = () => within(screen.getByRole("form", { name: TITLE }));
const field = (label: string) => form().getByLabelText<HTMLInputElement | HTMLSelectElement>(new RegExp(`^${label}`));
const text = () => document.body.textContent ?? "";

async function open(block: IntakeBlock = OPEN_ROW, landlord: IntakeLandlord = RECORD, chosen: string | null = null) {
  reads.mockResolvedValue(answered(landlord));
  const page = renderStep(<LandlordContactPanel chosen={chosen} onChoose={vi.fn()} />, { block, viewer: CHECKER });
  await press("Read the landlord's record");
  await screen.findByRole("form", { name: "Change the name or the phone" });
  return page;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T03:00:00Z") });
  reads.mockReset();
  corrections.mockReset();
  return () => vi.useRealTimers();
});

describe("LandlordCorrectionForm (US-10, BR-29, PL-5, PL-14)", () => {
  it("correctionForm_beforeSaving_saysWhatStops", async () => {
    const OTHERS = "The landlord's other properties go on.";
    const rows: [IntakeBlock, string][] = [
      [OPEN_ROW, "The evidence stops now, and target and availability are cleared. Somebody else checks the new evidence."],
      [RESULT, "The evidence and the result stop now, and the results of other leads on this property, if there are any. Somebody else checks the new evidence, then the Sale restores this result."],
    ];
    for (const [block, words] of rows) {
      const { unmount } = await open(block);
      expect(form().getByText(`${words} ${OTHERS}`)).toBeTruthy();
      expect(form().getByText("The number stays. A new number is a change of the contact.")).toBeTruthy();
      expect(form().queryByLabelText(/phone/i)).toBeNull();
      expect([field("Landlord's name").value, field("Kind of paper").value, field("Date on the paper").value, field("File reference").value]).toEqual([
        "Trần Thị Bình",
        "SALE_CONTRACT",
        "2019-05-20",
        "HS-2026-00012",
      ]);
      unmount();
    }
  });

  it("correctionForm_saved_theBlockFollows", async () => {
    const answer: IntakeBlock = { ...OPEN_ROW, status: "AWAITING_OWNER", version: 8, paperOwner: { state: "CHECK_REQUIRED" } };
    corrections.mockResolvedValue(answered(answer));
    const { calls } = await open();
    type(field("Landlord's name"), "Trần T. Bình");
    await press(SUBMIT);
    expect(corrections.mock.calls).toEqual([
      ["L1", { proofId: "PR1", landlordVersion: 4, expectedVersion: 7, fullName: "Trần T. Bình", documentType: "SALE_CONTRACT", documentDate: "2019-05-20", fileReference: "HS-2026-00012" }],
    ]);
    await waitFor(() => expect(calls.apply).toHaveBeenCalledWith(answer));
    expect(calls.notify).toHaveBeenLastCalledWith({ key: "correction.stored" }, "success");
    // What was read is about the evidence that ended.
    expect([text().includes("Trần T"), screen.queryByRole("form")]).toEqual([false, null]);
  });

  it("correctionForm_nothingDiffers_sendsNothing", async () => {
    await open();
    await press(SUBMIT);
    expect((await form().findByRole("alert")).textContent).toContain("This is what the record has already.");
    expect(corrections).not.toHaveBeenCalled();
  });

  it("correctionForm_problems_standAtTheirFields", async () => {
    await open();
    type(field("File reference"), "HS-1");
    await press(SUBMIT);
    await waitFor(() => expect(document.activeElement).toBe(field("File reference")));
    expect(form().getByText("Use the form HS-2026-00012.")).toBeTruthy();
    type(field("File reference"), "HS-2026-00013");
    corrections.mockResolvedValue(refused(400, "VALIDATION_FAILED", "documentDate"));
    await press(SUBMIT);
    await waitFor(() => expect(document.activeElement).toBe(field("Date on the paper")));
    expect(field("File reference").value).toBe("HS-2026-00013");
  });

  it("correctionForm_noPhoneInTheRecord_saysThatTheContactComesFirst", async () => {
    await open(OPEN_ROW, { ...RECORD, phone: null, managed: { ...RECORD.managed, release: null } });
    expect(screen.getByText("The landlord has no number now, so nobody could check a correction. Enter a number first, and have it checked.")).toBeTruthy();
    expect(screen.queryByRole("form", { name: TITLE })).toBeNull();
  });

  it("correctionForm_onlyForLiveAcceptedEvidence", async () => {
    const BEHIND = "This evidence belongs to the completed result. It can be corrected when the newer selection is completed.";
    const waiting = await open({ ...OPEN_ROW, status: "AWAITING_OWNER", paperOwner: { state: "CHECK_REQUIRED" } });
    expect([screen.queryByRole("form", { name: TITLE }), text().includes(BEHIND)]).toEqual([null, false]);
    waiting.unmount();
    await open({ ...OPEN_ROW, status: "DRAFT", paperOwner: { state: "NONE" }, earlierResult: { propertyCode: "TD1" }, readiness: { state: "USABLE", reasons: [] } });
    expect([screen.queryByRole("form", { name: TITLE }), text().includes(BEHIND)]).toEqual([null, true]);
  });

  it("correctionForm_earlierRecord_isNotOffered", async () => {
    await open(OPEN_ROW, { ...RECORD, managed: { ...RECORD.managed, proofId: "PR0" } }, "PR0");
    expect(screen.queryByRole("form", { name: TITLE })).toBeNull();
    expect(text()).not.toContain("corrected");
  });

  it("correctionForm_movedMeanwhile_readsAgainAndKeepsTheText", async () => {
    const { calls } = await open();
    corrections.mockResolvedValue(refused(409, "CONCURRENT_MODIFICATION"));
    reads.mockResolvedValue(answered({ ...RECORD, managed: { ...RECORD.managed, landlordVersion: 9 } }));
    type(field("Landlord's name"), "Trần T. Bình");
    await press(SUBMIT);
    await waitFor(() => expect(reads).toHaveBeenCalledTimes(2));
    expect(calls.reload).toHaveBeenCalledTimes(1);
    expect(calls.notify.mock.calls.at(-1)?.[0]).toMatchObject({ key: "contact.failed.changed" });
    expect(field("Landlord's name").value).toBe("Trần T. Bình");
    await press(SUBMIT);
    expect(corrections.mock.calls.at(-1)?.[1]).toMatchObject({ landlordVersion: 9 });
  });

  it("correctionForm_otherEvidenceMeanwhile_dropsWhatWasTyped", async () => {
    const { calls } = await open();
    corrections.mockResolvedValue(refused(409, "CONCURRENT_MODIFICATION"));
    reads.mockResolvedValue(answered({ ...RECORD, fullName: "Lê Văn An", fileReference: "HS-2026-00077", managed: { ...RECORD.managed, proofId: "PR2" } }));
    type(field("Landlord's name"), "Trần T. Bình");
    type(field("File reference"), "HS-2026-00013");
    await press(SUBMIT);
    await waitFor(() => expect(field("Landlord's name").value).toBe("Lê Văn An"));
    expect(field("File reference").value).toBe("HS-2026-00077");
    expect(text()).toContain("so what you typed is gone.");
    expect(calls.notify.mock.calls.at(-1)?.[0]).toMatchObject({ key: "contact.failed.notStored" });
    await press(SUBMIT);
    expect(corrections).toHaveBeenCalledTimes(1);
  });

  it("correctionForm_refusedAfterLeaving_readsAndSaysNothing", async () => {
    const { calls } = await open();
    let answer: (result: ReturnType<typeof refused>) => void = () => undefined;
    corrections.mockImplementation(() => new Promise((resolve) => void (answer = resolve)));
    type(field("Landlord's name"), "Trần T. Bình");
    await press(SUBMIT);
    hidePage();
    await act(async () => answer(refused(409, "CONCURRENT_MODIFICATION")));
    expect([reads.mock.calls.length, calls.reload.mock.calls, calls.notify.mock.calls.filter(([said]) => said !== null)]).toEqual([1, [], []]);
  });

  it("correctionForm_numberGoneMeanwhile_namesTheWay", async () => {
    const { calls } = await open();
    corrections.mockResolvedValue(refused(409, "LANDLORD_RECHECK_PENDING"));
    type(field("Landlord's name"), "Trần T. Bình");
    await press(SUBMIT);
    await waitFor(() => expect(calls.notify.mock.calls.at(-1)?.[0]).toMatchObject({ key: "correction.noPhone" }));
  });

  it("correctionForm_numberGoneBesideOtherEvidence_saysNothingOfTheOther", async () => {
    const { calls } = await open();
    corrections.mockResolvedValue(refused(409, "LANDLORD_RECHECK_PENDING"));
    reads.mockResolvedValue(answered({ ...RECORD, fullName: "Lê Văn An", managed: { ...RECORD.managed, proofId: "PR2" } }));
    type(field("Landlord's name"), "Trần T. Bình");
    await press(SUBMIT);
    await waitFor(() => expect(calls.notify.mock.calls.at(-1)?.[0]).toMatchObject({ key: "contact.failed.notStored" }));
  });

  it("correctionForm_lostReply_isNotCertain", async () => {
    const { calls } = await open();
    corrections.mockResolvedValue({ ok: false, kind: "network" });
    type(field("Landlord's name"), "Trần T. Bình");
    await act(async () => void fireEvent.submit(screen.getByRole("form", { name: TITLE })));
    await waitFor(() => expect(calls.notify.mock.calls.at(-1)?.[0]).toMatchObject({ key: "contact.failed.unsure" }));
  });
});
