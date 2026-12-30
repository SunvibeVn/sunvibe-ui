import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import { todayInVietnam } from "@/lib/format/vietnam-time";

import type { WithdrawalEnd } from "../lib/landlord-withdrawal-model";
import type { LandlordStopEntry, LandlordWithdrawalResult, LandlordWithdrawals } from "../types";

vi.mock("../services/landlord-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/landlord-api")>()),
  getLandlordWithdrawals: vi.fn(),
  recordLandlordWithdrawal: vi.fn(),
}));

import { getLandlordWithdrawals, recordLandlordWithdrawal } from "../services/landlord-api";

import { answered, hidePage, inWorkspace, KeptRoute, leaveOrReturn, press, refused, type } from "./intake-page.test-support";
import { LandlordWithdrawalPanel } from "./landlord-withdrawal-panel";
import { useLandlordWithdrawals } from "./use-landlord-withdrawals";

const OPEN = "Record that the landlord withdraws";
const THIS = "Withdraw this property";
const LAST = "The withdrawal is recorded.";
const SALE: LandlordWithdrawals = { scopes: ["PROPERTY"], version: 5, landlord: null, withdrawals: null };
const NONE = { newest: [], total: 0 };
const MANAGER: LandlordWithdrawals = {
  scopes: ["PROPERTY", "LANDLORD"],
  version: 5,
  landlord: { affectedProperties: 3, landlordVersion: 7, proofId: "PR1" },
  withdrawals: NONE,
};
const STOPPED: LandlordWithdrawalResult = { workStopped: true, resultStopped: false, propertyStoppedForOtherLeads: false, properties: 0 };

const reload = vi.fn();
const reads = vi.mocked(getLandlordWithdrawals);
const records = vi.mocked(recordLandlordWithdrawal);

/** What the page around gives when it shows the lead itself. */
const around: { onLeadGone?(withdrawal?: WithdrawalEnd): void; chosen?: string } = {};
function Around() {
  const withdrawals = useLandlordWithdrawals("L1", true, null, around.chosen);
  return <LandlordWithdrawalPanel leadId="L1" withdrawals={withdrawals} reload={reload} onLeadGone={around.onLeadGone} earlierRecord={around.chosen !== undefined} />;
}
const show = (view: LandlordWithdrawals | ApiResult<never>, ...later: (LandlordWithdrawals | ApiResult<never>)[]) => {
  const answers = [view, ...later].map((item) => ("ok" in item ? item : answered(item)));
  for (const answer of answers.slice(0, -1)) reads.mockResolvedValueOnce(answer);
  reads.mockResolvedValue(answers[answers.length - 1]);
  return render(
    inWorkspace(
      <KeptRoute>
        <Around />
      </KeptRoute>,
    ),
  );
};
const text = () => document.body.textContent ?? "";
const day = () => screen.getByLabelText<HTMLInputElement>(/^Day 43space was told/);
const channel = () => screen.getByLabelText<HTMLSelectElement>(/^How 43space was told/);
const informant = () => screen.getByLabelText<HTMLSelectElement>(/^Who said so/);
const has = (name: string | RegExp) => screen.queryByRole("button", { name }) !== null;
const radio = (name: string) => screen.getByRole<HTMLInputElement>("radio", { name });
async function open() {
  await screen.findByRole("button", { name: OPEN });
  await press(OPEN);
}
function fill() {
  type(day(), "2026-12-01");
  type(channel(), "MESSAGE");
  type(informant(), "OTHER_PERSON");
}
const typed = () => [day().value, channel().value, informant().value];
const FILLED = ["2026-12-01", "MESSAGE", "OTHER_PERSON"];

beforeEach(() => {
  reads.mockReset();
  records.mockReset();
  reload.mockReset();
  delete around.onLeadGone;
  delete around.chosen;
  Element.prototype.scrollIntoView = () => undefined;
});

describe("LandlordWithdrawalPanel: what is offered (PU-5, BR-30)", () => {
  it("withdrawalPanel_nothingOffered_isNotThere", async () => {
    const nothing: (LandlordWithdrawals | ApiResult<never>)[] = [
      { scopes: [] },
      {} as LandlordWithdrawals,
      refused(409, "NOTHING_TO_WITHDRAW"),
      refused(404, "NOT_FOUND"),
      refused(403, "INTAKE_NOT_ASSIGNEE"),
      { ok: false, kind: "signed-out" },
      { ok: false, kind: "unavailable" },
    ];
    for (const answer of nothing) {
      reads.mockReset();
      const { unmount } = show(answer);
      await waitFor(() => expect(reads).toHaveBeenCalledTimes(1));
      await leaveOrReturn();
      await leaveOrReturn();
      expect([answer, text()]).toEqual([answer, "Leave or return"]);
      unmount();
    }
  });

  it("withdrawalPanel_sale_canStopOnlyThisProperty", async () => {
    show(SALE);
    await open();
    expect(screen.queryAllByRole("radio")).toEqual([]);
    expect(has(THIS)).toBe(true);
    expect(text()).toContain("Does the landlord stop everything? Record this property now and tell a manager.");
    expect(text()).not.toContain("Record it from a lead where");
    // The day of today is there already, in Vietnam.
    expect(typed()).toEqual([todayInVietnam(), "", ""]);
  });

  it("withdrawalPanel_managerWithoutAcceptedEvidence_readsWhereToStopEverything", async () => {
    show({ scopes: ["PROPERTY"], version: 5, landlord: null, withdrawals: NONE });
    await open();
    expect(screen.queryAllByRole("radio")).toEqual([]);
    expect(text()).toContain(
      "Does the landlord stop everything? Record it from a lead where their evidence was accepted; if there is none, on each of their leads.",
    );
    expect(text()).not.toContain("tell a manager");
  });

  it("withdrawalPanel_manager_seesTheNumberInTheButton", async () => {
    const rows: [number, string][] = [
      [3, "Stop 3 properties"],
      [1, "Stop 1 property"],
      [0, "Stop everything of this landlord"],
    ];
    for (const [homes, button] of rows) {
      reads.mockReset();
      const { unmount } = show({ ...MANAGER, landlord: { affectedProperties: homes, landlordVersion: 7, proofId: "PR1" } });
      await open();
      // This property is chosen until somebody says more.
      expect([homes, radio("This property").checked, has(THIS), has(button)]).toEqual([homes, true, true, false]);
      expect(text()).toContain("If an account had confirmed this property, 43space tells that account once.");
      fireEvent.click(radio("Everything of this landlord"));
      expect([homes, has(THIS), has(button)]).toEqual([homes, false, true]);
      // A stop of everything ends the evidence of the record; no account is told.
      expect(text()).not.toContain("tells that account once");
      expect(text()).not.toContain("Does the landlord stop everything?");
      unmount();
    }
  });

  it("withdrawalPanel_form_asksAboutOtherNumbersAndNamesTheAgreement", async () => {
    show(MANAGER);
    await open();
    const save = screen.getByRole("button", { name: THIS });
    for (const sentence of [
      "Ask whether the landlord has another phone number or another property with 43space: one person can have two records.",
      "Does the landlord only want the advertising to stop? End the agreement instead, and record nothing here.",
      "This takes effect at once. Nobody can edit or remove it.",
    ]) {
      expect([sentence, screen.getByText(sentence).compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING]).toEqual([
        sentence,
        Node.DOCUMENT_POSITION_FOLLOWING,
      ]);
    }
    expect(screen.queryAllByRole("textbox")).toEqual([]);
    // Opened by a press: the first field takes the focus of the button that is gone.
    await waitFor(() => expect(document.activeElement).toBe(radio("This property")));
  });

  it("withdrawalPanel_manager_readsWhoToldAndWhoRecorded", async () => {
    const entry = (change: Partial<LandlordStopEntry>): LandlordStopEntry => ({
      toldOn: "2026-12-26",
      channel: "PHONE_CALL",
      informant: "LANDLORD",
      recordedAt: "2026-12-27T02:05:00Z",
      recordedByName: "Test Manager",
      ...change,
    });
    const newest = [entry({}), entry({ channel: "EMAIL", informant: "OTHER_PERSON", recordedByName: null }), ...Array.from({ length: 5 }, () => entry({ toldOn: "2026-12-01" }))];
    const first = show({ ...MANAGER, withdrawals: { newest, total: 12 } });
    const list = await screen.findByRole("list", { name: "Withdrawals of this property on this lead" });
    const rows = within(list).getAllByRole("listitem").map((row) => row.textContent);
    expect(rows).toHaveLength(5);
    expect(rows[0]).toBe("Told on 26/12/2026 by the landlord. Phone call. Recorded 27/12/2026 09:05 by Test Manager.");
    expect(rows[1]).toBe("Told on 26/12/2026 by somebody else. Email. Recorded 27/12/2026 09:05.");
    expect(text()).toContain("The newest 5 of 12.");
    // It must not look as if a stop of everything had not been stored.
    expect(text()).toContain("A stop of everything is not in this list.");
    first.unmount();

    reads.mockReset();
    show(SALE);
    await open();
    expect(text()).not.toMatch(/Withdrawals of this property|Told on|not in this list/);
  });

  it("withdrawalPanel_failedRead_offersAnother", async () => {
    show(refused(500, "INTERNAL_ERROR"), SALE);
    expect((await screen.findByRole("alert")).textContent).toBe("Whether a withdrawal can be recorded could not be read.Support code: c-1");
    expect(has(OPEN)).toBe(false);
    await press("Try again");
    expect(await screen.findByRole("button", { name: OPEN })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("LandlordWithdrawalPanel: recording (BR-30, 4.7)", () => {
  it("withdrawalPanel_saved_saysWhatStoppedAndReadsTheBlock", async () => {
    records.mockResolvedValue(answered(STOPPED));
    show(SALE);
    await open();
    await press(THIS);
    // Nothing chosen yet: each part says so, and nothing is sent.
    expect(records).not.toHaveBeenCalled();
    expect(screen.getAllByText("This is required.")).toHaveLength(2);
    fill();
    await press(THIS);
    expect(records.mock.calls).toEqual([
      ["L1", { scope: "PROPERTY", toldOn: "2026-12-01", channel: "MESSAGE", informant: "OTHER_PERSON", expectedVersion: 5 }],
    ]);
    const said = await screen.findByText(LAST);
    expect(said.closest('[role="status"]')?.textContent).toBe(`${LAST}The open work on this lead has stopped.`);
    // The form is gone: what became of it is read out.
    await waitFor(() => expect(document.activeElement).toBe(said.closest('[role="status"]')?.parentElement));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reads).toHaveBeenCalledTimes(2);
    // Closed again; what was said goes when another one is begun, and nothing of the last one is kept.
    expect(has(THIS)).toBe(false);
    await press(OPEN);
    expect(screen.queryByText(LAST)).toBeNull();
    expect(typed()).toEqual([todayInVietnam(), "", ""]);
  });

  it("withdrawalPanel_numberOfHomesChanged_showsTheNewOneAndKeepsWhatWasChosen", async () => {
    records.mockResolvedValueOnce(refused(409, "AFFECTED_PROPERTIES_CHANGED")).mockResolvedValue(answered({ ...STOPPED, properties: 4 }));
    show(MANAGER, { ...MANAGER, landlord: { affectedProperties: 4, landlordVersion: 7, proofId: "PR1" } });
    await open();
    fireEvent.click(radio("Everything of this landlord"));
    fill();
    await press("Stop 3 properties");
    expect((await screen.findByRole("alert")).textContent).toContain(
      "The number of this landlord's properties has changed, so nothing was stored. Check the new number, then send it again.",
    );
    expect([typed(), radio("Everything of this landlord").checked]).toEqual([FILLED, true]);
    await press("Stop 4 properties");
    expect(records.mock.calls.map(([, body]) => body.affectedProperties)).toEqual([3, 4]);
    expect(await screen.findByText("4 properties of this landlord are stopped, for other leads too, if there are any.")).toBeTruthy();
  });

  it("withdrawalPanel_conflict_readsAgainAndKeepsWhatWasChosen", async () => {
    records.mockResolvedValueOnce(refused(409, "CONCURRENT_MODIFICATION")).mockResolvedValue(answered(STOPPED));
    show(SALE, { ...SALE, version: 6 });
    await open();
    fill();
    await press(THIS);
    expect((await screen.findByRole("alert")).textContent).toContain("Something changed on this lead, so nothing was stored. Check the form, then send it again.");
    expect(typed()).toEqual(FILLED);
    expect(reload).toHaveBeenCalledTimes(1);
    await press(THIS);
    expect(records.mock.calls.map(([, body]) => body.expectedVersion)).toEqual([5, 6]);
    expect(await screen.findByText(LAST)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("withdrawalPanel_dayRefused_staysAtItsField", async () => {
    records.mockResolvedValue(refused(400, "VALIDATION_FAILED", "toldOn"));
    show(SALE);
    await open();
    fill();
    await press(THIS);
    // The computer's clock may run ahead of the server's.
    expect(await screen.findByText("This day can't be saved. Check it.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(day()));
    expect([typed(), reads.mock.calls.length, reload.mock.calls.length]).toEqual([FILLED, 1, 0]);
  });

  it("withdrawalPanel_lostReply_saysSoAndCanBeSentAgain", async () => {
    for (const lost of [{ ok: false, kind: "network" } as const, refused(503, "CHANGE_IN_PROGRESS")]) {
      reads.mockReset();
      records.mockReset();
      records.mockResolvedValueOnce(lost).mockResolvedValue(answered(STOPPED));
      // The first one was stored after all: the version has moved.
      const { unmount } = show(SALE, { ...SALE, version: 6 });
      await open();
      fill();
      await press(THIS);
      expect((await screen.findByRole("alert")).textContent).toContain("It is not certain that this was stored. You can send it again: a second one does no harm.");
      await press(THIS);
      expect(records.mock.calls.map(([, body]) => body.expectedVersion)).toEqual([5, 6]);
      expect(await screen.findByText(LAST)).toBeTruthy();
      unmount();
    }
  });

  it("withdrawalPanel_leadGoneAfterThePageWasLeft_stillTellsThePageAround", async () => {
    // What was typed for the lead is dropped there, as after every other command (SV-158, SV-491).
    const onLeadGone = vi.fn();
    around.onLeadGone = onLeadGone;
    let answer: (result: ApiResult<never>) => void = () => undefined;
    records.mockReturnValue(new Promise((resolve) => void (answer = resolve)));
    show(SALE);
    await open();
    fill();
    await press(THIS);
    await leaveOrReturn();
    await act(async () => answer(refused(404, "NOT_FOUND")));
    expect([onLeadGone.mock.calls, reads.mock.calls.length]).toEqual([[["notStored"]], 1]);
  });

  it("withdrawalPanel_evidenceGoneMeanwhile_readsTheOfferAgain", async () => {
    records.mockResolvedValue(refused(404, "NOT_FOUND"));
    show(MANAGER, { ...MANAGER, scopes: ["PROPERTY"], landlord: null });
    await open();
    fireEvent.click(radio("Everything of this landlord"));
    fill();
    await press("Stop 3 properties");
    expect((await screen.findByRole("alert")).textContent).toContain("That can't be stopped from this lead any more, so nothing was stored.");
    // A narrower stop is another choice, and nobody can take it back: the person makes it, not the page.
    const all = radio("Everything of this landlord");
    expect([typed(), all.checked, all.disabled, has(THIS)]).toEqual([FILLED, true, true, false]);
    const off = screen.getByRole<HTMLButtonElement>("button", { name: "Stop everything of this landlord" });
    const why = "Everything of this landlord can't be stopped from this lead any more. Choose again.";
    expect([off.disabled, document.getElementById(off.getAttribute("aria-describedby") ?? "")?.textContent]).toEqual([true, why]);
    fireEvent.click(radio("This property"));
    expect([typed(), radio("This property").checked, screen.queryByText(why)]).toEqual([FILLED, true, null]);
    records.mockResolvedValue(answered(STOPPED));
    await press(THIS);
    expect(records.mock.calls.map(([, body]) => body.scope)).toEqual(["LANDLORD", "PROPERTY"]);
  });

  it("withdrawalPanel_everythingOfAnotherLandlord_isChosenAgainFirst", async () => {
    // Evidence of another landlord was accepted on this lead while the form was open.
    records.mockResolvedValueOnce(refused(409, "CONCURRENT_MODIFICATION")).mockResolvedValue(answered({ ...STOPPED, properties: 5 }));
    show(MANAGER, { ...MANAGER, version: 6, landlord: { affectedProperties: 5, landlordVersion: 2, proofId: "PR9" } });
    await open();
    fireEvent.click(radio("Everything of this landlord"));
    fill();
    await press("Stop 3 properties");
    await screen.findByRole("alert");
    const why = "The accepted evidence of this lead has changed and may name another landlord. Choose again.";
    const off = screen.getByRole<HTMLButtonElement>("button", { name: "Stop everything of this landlord" });
    expect([off.disabled, document.getElementById(off.getAttribute("aria-describedby") ?? "")?.textContent]).toEqual([true, why]);
    expect([typed(), radio("This property").checked, radio("Everything of this landlord").checked]).toEqual([FILLED, false, false]);
    fireEvent.click(radio("Everything of this landlord"));
    expect(screen.queryByText(why)).toBeNull();
    await press("Stop 5 properties");
    expect(records.mock.calls.map(([, body]) => [body.proofId, body.affectedProperties])).toEqual([["PR1", 3], ["PR9", 5]]);
  });

  it("withdrawalPanel_chosenRecord_stopsThatLandlord", async () => {
    around.chosen = "PR0";
    records.mockResolvedValue(answered({ ...STOPPED, properties: 5 }));
    show({ ...MANAGER, landlord: { affectedProperties: 5, landlordVersion: 11, proofId: "PR0" } });
    await open();
    expect(reads.mock.calls.map(([, , proofId]) => proofId)).toEqual(["PR0"]);
    expect(text()).toContain("Everything of this landlord means the earlier landlord record that you opened above.");
    fill();
    // This property stays the home of this lead, whichever record was opened.
    expect([radio("This property").checked, has(THIS)]).toEqual([true, true]);
    fireEvent.click(radio("Everything of this landlord"));
    await press("Stop 5 properties");
    expect(records.mock.calls.map(([, body]) => [body.scope, body.proofId, body.landlordVersion, body.affectedProperties])).toEqual([["LANDLORD", "PR0", 11, 5]]);
  });

  it("withdrawalPanel_chosenRecordGone_isNoLeadThatIsGone", async () => {
    // "Not found" of a read that names evidence can speak of that evidence alone.
    around.chosen = "PR0";
    const onLeadGone = vi.fn();
    around.onLeadGone = onLeadGone;
    records.mockResolvedValue(refused(409, "CONCURRENT_MODIFICATION"));
    show(MANAGER, refused(404, "NOT_FOUND"));
    await open();
    fill();
    await press(THIS);
    await screen.findByRole("alert");
    expect(onLeadGone).not.toHaveBeenCalled();
  });

  it("withdrawalPanel_noRightAnyMore_saysSoAndOffersNothing", async () => {
    records.mockResolvedValue(refused(403, "INTAKE_NOT_ASSIGNEE"));
    show(SALE, refused(403, "INTAKE_NOT_ASSIGNEE"));
    await open();
    fill();
    await press(THIS);
    expect((await screen.findByRole("alert")).textContent).toContain("You can't record this on this lead any more, so nothing was stored.");
    expect([has(THIS), has(OPEN)]).toEqual([false, false]);
  });

  it("withdrawalPanel_leftThePage_forgetsWhatWasTyped", async () => {
    show(SALE);
    await open();
    fill();
    hidePage();
    expect([has(OPEN), has(THIS)]).toEqual([true, false]);
    await press(OPEN);
    expect(typed()).toEqual([todayInVietnam(), "", ""]);
    fill();
    await leaveOrReturn();
    await leaveOrReturn();
    await open();
    expect(typed()).toEqual([todayInVietnam(), "", ""]);
  });

  it("withdrawalPanel_answerAfterThePageWasLeft_showsNothing", async () => {
    for (const result of [refused(409, "CONCURRENT_MODIFICATION"), answered(STOPPED)]) {
      reads.mockReset();
      let answer: (result: ApiResult<LandlordWithdrawalResult>) => void = () => undefined;
      records.mockReturnValue(new Promise((resolve) => void (answer = resolve)));
      const { unmount } = show(SALE);
      await open();
      fill();
      await press(THIS);
      hidePage();
      await act(async () => answer(result));
      await waitFor(() => expect(has(OPEN)).toBe(true));
      // Each look at a lead is logged, and nobody is there to ask for one.
      expect([reads.mock.calls.length, reload.mock.calls.length]).toEqual([1, 0]);
      await leaveOrReturn();
      await leaveOrReturn();
      await screen.findByRole("button", { name: OPEN });
      expect([screen.queryByRole("alert"), screen.queryByText(LAST)]).toEqual([null, null]);
      unmount();
    }
  });

  it("withdrawalPanel_leftThePage_forgetsWhatWasSaid", async () => {
    for (const leave of [async () => hidePage(), async () => (await leaveOrReturn(), await leaveOrReturn())]) {
      reads.mockReset();
      records.mockResolvedValue(answered(STOPPED));
      const { unmount } = show(SALE);
      await open();
      fill();
      await press(THIS);
      expect(await screen.findByText(LAST)).toBeTruthy();
      await leave();
      await screen.findByRole("button", { name: OPEN });
      expect(screen.queryByText(LAST)).toBeNull();
      unmount();
    }
  });
});
