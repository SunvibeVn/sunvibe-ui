import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { IntakeBlock, PaperOwnerState } from "../types";

vi.mock("../services/landlord-api", () => ({ putLandlordEvidence: vi.fn(), getLandlord: vi.fn() }));

import { getLandlord, putLandlordEvidence } from "../services/landlord-api";

import { answered, KeptRoute, leaveOrReturn, press, refused, renderStep, type } from "./intake-page.test-support";
import { LandlordStep } from "./landlord-step";

const paper = (state: PaperOwnerState, change: Partial<IntakeBlock> = {}): IntakeBlock => ({
  status: "DRAFT",
  version: 4,
  gate: { ready: true, reasons: [] },
  ownerPath: "PAPER",
  paperOwner: { state },
  ownerState: "NONE",
  ownerCheck: "NONE",
  selection: { spaceIds: ["S1"] },
  ...change,
});
const AGAIN = "Record it again";
const SUBMIT = "Record the evidence";
const phone = () => screen.getByLabelText<HTMLInputElement>(/^Landlord's phone/);
const has = (name: string) => screen.queryByRole("button", { name }) !== null;
const fill = () => {
  type(screen.getByLabelText(/^Landlord's name/), "Trần Thị Bình");
  type(phone(), "0905123456");
  type(screen.getByLabelText(/^Kind of paper/), "SALE_CONTRACT");
  type(screen.getByLabelText(/^Date on the paper/), "2019-05-20");
  type(screen.getByLabelText(/^File reference/), "HS-2026-00012");
};

describe("LandlordStep (paper owner PU-1, PU-2)", () => {
  beforeEach(() => {
    vi.mocked(putLandlordEvidence).mockReset();
    vi.mocked(getLandlord).mockReset();
  });

  it("landlordStep_everyState_showsTheFormAsDecided", () => {
    const wanted: Record<PaperOwnerState, "form" | "again" | "nothing"> = {
      NONE: "form",
      REFUSED: "form",
      CHECK_REQUIRED: "again",
      CHECKED: "nothing",
      WITHDRAWN: "form",
      STOPPED: "form",
      RECHECK_REQUIRED: "nothing",
      PROPERTY_PAUSED: "form",
      CASE_ANSWERED: "form",
    };
    for (const state of Object.keys(wanted) as PaperOwnerState[]) {
      const { unmount } = renderStep(<LandlordStep mode="act" />, { block: paper(state) });
      const shown = has(SUBMIT) ? "form" : has(AGAIN) ? "again" : "nothing";
      expect([state, shown, has("Show the landlord's details")]).toEqual([state, wanted[state], state !== "NONE"]);
      unmount();
    }
  });

  it("landlordStep_checkedButTakesEvidence_showsTheForm", () => {
    for (const [word, form] of [[true, true], [false, false]] as const) {
      const { unmount } = renderStep(<LandlordStep mode="act" />, { block: paper("CHECKED", { status: "OWNER_CONFIRMED", takesEvidence: word }) });
      expect([word, has(SUBMIT), has(AGAIN), screen.queryByText("Record the evidence again.") !== null]).toEqual([word, form, false, form]);
      unmount();
    }
  });

  it("landlordStep_serverTakesNoEvidence_saysSoInPlaceOfTheForm", () => {
    const closed = "Evidence on paper can't be recorded here now. Ask a manager.";
    // Said only where the state asks the Sale to record: waiting or checked evidence needs nothing from them.
    for (const [state, said] of [["NONE", true], ["REFUSED", true], ["STOPPED", true], ["CHECK_REQUIRED", false], ["CHECKED", false], ["RECHECK_REQUIRED", false]] as const) {
      const { unmount } = renderStep(<LandlordStep mode="act" />, { block: paper(state, { takesEvidence: false }) });
      expect([state, has(SUBMIT), has(AGAIN), screen.queryByText(closed) !== null]).toEqual([state, false, false, said]);
      unmount();
    }
  });

  it("landlordStep_refused_saysWhyAndWhatToDo", () => {
    const paperOwner = { state: "REFUSED", refusalReason: "DOCUMENT_MISSING", documentType: "TITLE_CERTIFICATE", documentDate: "2019-05-20" } as const;
    renderStep(<LandlordStep mode="act" />, { block: paper("REFUSED", { paperOwner }) });
    const step = screen.getByRole("region", { name: "Landlord's paper" });
    for (const text of ["Evidence refused", "The paper was not in the company file.", "Put the paper into the company file, then record the evidence again.", "Ownership certificate", "20/05/2019"]) {
      expect(step.textContent).toContain(text);
    }
  });

  it("landlordStep_waitingEvidence_saysNothingAboutTheLandlord", () => {
    // The same words for a landlord who is new, known, stopped or being checked again (US-11 AC-4): the block alone is read.
    const { container } = renderStep(<LandlordStep mode="act" />, { block: paper("CHECK_REQUIRED", { status: "AWAITING_OWNER" }) });
    expect(container.textContent).toBe(
      "Landlord's paper" +
        "Waiting for the check" +
        "A manager reads the paper and calls the landlord. Search, target and completion open after that." +
        "Show the landlord's details" +
        "Each look is logged." +
        AGAIN,
    );
    expect(getLandlord).not.toHaveBeenCalled();
  });

  it("landlordStep_recordAgain_opensTheForm", async () => {
    renderStep(<LandlordStep mode="act" />, { block: paper("CHECK_REQUIRED") });
    await press(AGAIN);
    expect([has(SUBMIT), has(AGAIN)]).toEqual([true, false]);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(/^Landlord's name/)));
  });

  it("landlordStep_conflict_keepsTheTextOnTheNewBlock", async () => {
    vi.mocked(putLandlordEvidence).mockResolvedValueOnce(refused(409, "CONCURRENT_MODIFICATION")).mockResolvedValueOnce(answered(paper("CHECK_REQUIRED", { version: 10 })));
    const { calls, read } = renderStep(<LandlordStep mode="act" />, { block: paper("NONE") });
    const waiting = paper("CHECK_REQUIRED", { version: 9 });
    calls.reload.mockImplementation(async () => read({ block: waiting }));
    fill();
    await press(SUBMIT);
    await waitFor(() => expect(calls.notify).toHaveBeenLastCalledWith({ key: "errors.stale", correlationId: "c-1" }));
    expect(phone().value).toBe("0905123456");

    await press(SUBMIT);
    await waitFor(() => expect(putLandlordEvidence).toHaveBeenCalledTimes(2));
    expect(vi.mocked(putLandlordEvidence).mock.calls.map(([, body]) => body.expectedVersion)).toEqual([4, 9]);
    // Recorded: the form closes and nothing typed is left behind it.
    await waitFor(() => expect(has(AGAIN)).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: AGAIN }));
    expect(phone().value).toBe("");
  });

  it("landlordStep_lostAnswer_readsAgainAndKeepsTheText", async () => {
    const lost: ApiResult<never> = { ok: false, kind: "network" };
    vi.mocked(putLandlordEvidence).mockResolvedValue(lost);
    const { calls, read } = renderStep(<LandlordStep mode="act" />, { block: paper("NONE") });
    calls.reload.mockImplementation(async () => read({ block: paper("CHECK_REQUIRED", { version: 5 }) }));
    fill();
    await press(SUBMIT);
    await waitFor(() => expect(calls.reload).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Waiting for the check")).toBeTruthy();
    expect(phone().value).toBe("0905123456");
  });

  it("landlordStep_textClearedAfterAConflict_keepsTheForm", () => {
    const { read } = renderStep(<LandlordStep mode="act" />, { block: paper("NONE") });
    type(phone(), "0905123456");
    read({ block: paper("CHECK_REQUIRED", { version: 9 }) });
    type(phone(), "");
    expect([has(SUBMIT), has(AGAIN)]).toEqual([true, false]);
  });

  it("landlordStep_leftInsideTheApp_forgetsWhatWasTyped", async () => {
    renderStep(<KeptRoute><LandlordStep mode="act" /></KeptRoute>, { block: paper("NONE") });
    fill();
    await leaveOrReturn();
    await leaveOrReturn();
    expect([screen.getByLabelText<HTMLInputElement>(/^Landlord's name/).value, phone().value]).toEqual(["", ""]);
  });

  it("landlordStep_readMode_hasNoForm", () => {
    for (const state of ["NONE", "CHECK_REQUIRED", "STOPPED"] as const) {
      const { unmount } = renderStep(<LandlordStep mode="read" />, { block: paper(state) });
      expect([state, has(SUBMIT), has(AGAIN), screen.queryAllByRole("textbox")]).toEqual([state, false, false, []]);
      unmount();
    }
  });
});
