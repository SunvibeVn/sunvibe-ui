import { act, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { IntakeBlock, IntakeLandlord } from "../types";

vi.mock("../services/landlord-api", () => ({ getLandlord: vi.fn() }));

import { getLandlord } from "../services/landlord-api";

import { answered, hidePage, KeptRoute, leaveOrReturn, MANAGER, press, refused, renderStep } from "./intake-page.test-support";
import { LandlordRecordSection } from "./landlord-record-section";

const block: IntakeBlock = { status: "AWAITING_OWNER", version: 5, ownerPath: "PAPER", paperOwner: { state: "CHECK_REQUIRED" } };
const RECORDED: IntakeLandlord = {
  state: "CHECK_REQUIRED",
  fullName: "Trần Thị Bình",
  phone: "+84905123456",
  documentType: "SALE_CONTRACT",
  documentDate: "2019-05-20",
  fileReference: "HS-2026-00012",
  managed: null,
};
const SHOW = "Show the landlord's details";
const facts = () => Object.fromEntries(screen.getAllByRole("term").map((term) => [term.textContent, term.nextElementSibling?.textContent]));

describe("LandlordRecordSection (paper owner 7.2, P7-D5)", () => {
  beforeEach(() => {
    vi.mocked(getLandlord).mockReset().mockResolvedValue(answered(RECORDED));
  });

  it("landlordRecordSection_opened_readsNothingByItself", async () => {
    const { read } = renderStep(<LandlordRecordSection />, { block });
    read({ block: { ...block, version: 6 } });
    await act(async () => undefined);
    expect(getLandlord).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: SHOW })).toBeTruthy();
    expect(screen.getByText("Each look is logged.")).toBeTruthy();
  });

  it("landlordRecordSection_press_showsWhatThisLeadRecorded", async () => {
    renderStep(<LandlordRecordSection />, { block });
    await press(SHOW);
    expect(await screen.findByText("Trần Thị Bình")).toBeTruthy();
    expect(facts()).toEqual({
      Name: "Trần Thị Bình",
      Phone: "+84905123456",
      Paper: "Sale contract",
      "Date on the paper": "20/05/2019",
      "File reference": "HS-2026-00012",
    });
    expect(vi.mocked(getLandlord).mock.calls).toEqual([["L1"]]);
    await waitFor(() => expect(document.activeElement?.textContent).toContain("Trần Thị Bình"));
  });

  it("landlordRecordSection_managed_showsTheRecord", async () => {
    const managed = { recordState: "STOPPED", recheckSince: "2026-12-20T02:00:00Z", pendingName: "Trần T. Bình", pendingPhone: "+84905000111" } as const;
    vi.mocked(getLandlord).mockResolvedValue(answered({ ...RECORDED, managed }));
    renderStep(<LandlordRecordSection />, { block, viewer: MANAGER });
    await press(SHOW);
    await screen.findByText("Trần Thị Bình");
    // These are the values of an acceptance, while the state on screen is that of newer evidence.
    expect(screen.getByText("From the accepted evidence of this lead.")).toBeTruthy();
    expect(screen.getByText("The state above is about other evidence.")).toBeTruthy();
    expect(facts()).toMatchObject({
      "Landlord's record": "Stopped",
      "To be checked again since": "20/12/2026 09:00",
      "Name waiting for a check": "Trần T. Bình",
      "Phone waiting for a check": "+84905000111",
    });
  });

  it("landlordRecordSection_managedWithoutAChange_readsAsToday", async () => {
    // What a change of the contact needs comes with the record; this section says nothing of it.
    const managed: NonNullable<IntakeLandlord["managed"]> = {
      recordState: "ACTIVE",
      recheckSince: null,
      pendingName: null,
      pendingPhone: null,
      proofId: "PR1",
      landlordVersion: 4,
      affectedProperties: 3,
      change: { checkersLeft: 2, leadNumbersLeft: 1 },
      release: { checkersLeft: 2, leadNumbersLeft: 0 },
      otherLandlords: [{ proofId: "PR0" }],
      stops: { newest: [], total: 0 },
      withdrawals: { newest: [], total: 0 },
    };
    vi.mocked(getLandlord).mockResolvedValue(answered({ ...RECORDED, state: "CHECKED", managed }));
    renderStep(<LandlordRecordSection />, { block: { ...block, paperOwner: { state: "CHECKED" } }, viewer: MANAGER });
    await press(SHOW);
    await screen.findByText("Trần Thị Bình");
    expect(facts()).toEqual({
      Name: "Trần Thị Bình",
      Phone: "+84905123456",
      Paper: "Sale contract",
      "Date on the paper": "20/05/2019",
      "File reference": "HS-2026-00012",
      "Landlord's record": "Active",
    });
    await waitFor(() => expect(document.activeElement?.textContent?.startsWith("From the accepted evidence of this lead.Name")).toBe(true));
    expect(screen.queryAllByRole("button")).toEqual([]);
  });

  it("landlordRecordSection_managedBesideNothingRecorded_saysThatItNoLongerCounts", async () => {
    // A new intake of the lead has no evidence yet, so there is no "other evidence" that the state could be about.
    vi.mocked(getLandlord).mockResolvedValue(answered({ ...RECORDED, state: "NONE", managed: { recordState: "ACTIVE" } }));
    renderStep(<LandlordRecordSection />, { block: { ...block, paperOwner: { state: "NONE" } }, viewer: MANAGER });
    await press(SHOW);
    expect(await screen.findByText("It doesn't count for the present intake.")).toBeTruthy();
    expect(screen.queryByText("The state above is about other evidence.")).toBeNull();
  });

  it("landlordRecordSection_managedOfTheStateOnScreen_namesNoOther", async () => {
    vi.mocked(getLandlord).mockResolvedValue(answered({ ...RECORDED, state: "CHECKED", managed: { recordState: "ACTIVE" } }));
    renderStep(<LandlordRecordSection />, { block: { ...block, paperOwner: { state: "CHECKED" } }, viewer: MANAGER });
    await press(SHOW);
    expect(await screen.findByText("From the accepted evidence of this lead.")).toBeTruthy();
    expect(screen.queryByText("The state above is about other evidence.")).toBeNull();
  });

  it("landlordRecordSection_stateThatDoesNotTell_saysMaybe", async () => {
    for (const state of ["WITHDRAWN", "CASE_ANSWERED"] as const) {
      vi.mocked(getLandlord).mockResolvedValue(answered({ ...RECORDED, state, managed: { recordState: "ACTIVE" } }));
      const { unmount } = renderStep(<LandlordRecordSection />, { block: { ...block, paperOwner: { state } }, viewer: MANAGER });
      await press(SHOW);
      expect(await screen.findByText("The state above may be about other evidence.")).toBeTruthy();
      expect(screen.queryByText("The state above is about other evidence.")).toBeNull();
      unmount();
    }
    // Only a manager reads the values of accepted evidence; a Sale reads what the state is about.
    vi.mocked(getLandlord).mockResolvedValue(answered({ ...RECORDED, state: "CASE_ANSWERED" }));
    renderStep(<LandlordRecordSection />, { block: { ...block, paperOwner: { state: "CASE_ANSWERED" } } });
    await press(SHOW);
    await screen.findByText("Trần Thị Bình");
    expect(screen.queryByText(/The state above/)).toBeNull();
  });

  it("landlordRecordSection_newStateOfTheSameVersion_hidesTheOldAnswer", async () => {
    const { read } = renderStep(<LandlordRecordSection />, { block });
    await press(SHOW);
    await screen.findByText("Trần Thị Bình");
    // A stop moves no version of the intake.
    read({ block: { ...block, paperOwner: { state: "STOPPED" } } });
    expect(screen.queryByText("Trần Thị Bình")).toBeNull();
    // Gone and not only covered: the first state again asks for a new look.
    read({ block });
    expect(screen.queryByText("Trần Thị Bình")).toBeNull();
    expect(screen.getByRole("button", { name: SHOW })).toBeTruthy();
  });

  it("landlordRecordSection_leftInsideTheApp_isForgotten", async () => {
    renderStep(<KeptRoute><LandlordRecordSection /></KeptRoute>, { block });
    await press(SHOW);
    await screen.findByText("Trần Thị Bình");
    await leaveOrReturn();
    await leaveOrReturn();
    expect(screen.queryByText("Trần Thị Bình")).toBeNull();
    expect(getLandlord).toHaveBeenCalledTimes(1);
  });

  it("landlordRecordSection_nothingKept_saysSo", async () => {
    vi.mocked(getLandlord).mockResolvedValue(answered({ state: "NONE", fullName: null, phone: null, managed: null }));
    renderStep(<LandlordRecordSection />, { block });
    await press(SHOW);
    expect(await screen.findByText("Nothing is kept for this evidence.")).toBeTruthy();
    expect(screen.queryAllByRole("term")).toEqual([]);
  });

  it("landlordRecordSection_newVersion_hidesTheOldAnswer", async () => {
    const { read } = renderStep(<LandlordRecordSection />, { block });
    await press(SHOW);
    await screen.findByText("Trần Thị Bình");
    read({ block: { ...block, version: 6 } });
    expect(screen.queryByText("Trần Thị Bình")).toBeNull();
    expect(screen.getByRole("button", { name: SHOW })).toBeTruthy();
    expect(getLandlord).toHaveBeenCalledTimes(1);
  });

  it("landlordRecordSection_answerAfterHiding_isDropped", async () => {
    let answer: (result: ApiResult<IntakeLandlord>) => void = () => undefined;
    vi.mocked(getLandlord).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    renderStep(<LandlordRecordSection />, { block });
    await press(SHOW);
    hidePage();
    await act(async () => answer(answered(RECORDED)));
    expect(screen.queryByText("Trần Thị Bình")).toBeNull();
    // The person who comes back can ask again.
    expect(screen.getByRole<HTMLButtonElement>("button", { name: SHOW }).disabled).toBe(false);
  });

  it("landlordRecordSection_shownThenHidden_isForgotten", async () => {
    renderStep(<LandlordRecordSection />, { block });
    await press(SHOW);
    await screen.findByText("Trần Thị Bình");
    hidePage();
    expect(screen.queryByText("Trần Thị Bình")).toBeNull();
  });

  it("landlordRecordSection_notFound_leavesThePage", async () => {
    vi.mocked(getLandlord).mockResolvedValue(refused(404, "OWNER_LEAD_NOT_FOUND"));
    const { calls } = renderStep(<LandlordRecordSection />, { block });
    await press(SHOW);
    await waitFor(() => expect(calls.leave).toHaveBeenCalledTimes(1));
  });

  it("landlordRecordSection_failedRead_offersAnother", async () => {
    vi.mocked(getLandlord).mockResolvedValueOnce(refused(500, "INTERNAL_ERROR"));
    renderStep(<LandlordRecordSection />, { block });
    await press(SHOW);
    expect((await screen.findByRole("alert")).textContent).toContain("Something went wrong. Please try again.");
    await press(SHOW);
    expect(await screen.findByText("Trần Thị Bình")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
