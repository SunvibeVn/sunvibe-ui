import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { IntakeBlock, IntakeLandlord } from "../types";

vi.mock("../services/landlord-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/landlord-api")>()),
  getLandlord: vi.fn(),
  changeLandlordContact: vi.fn(),
  releaseLandlordPhone: vi.fn(),
}));

import { changeLandlordContact, getLandlord, releaseLandlordPhone } from "../services/landlord-api";

import { answered, hidePage, KeptRoute, leaveOrReturn, press, refused, renderStep, type } from "./intake-page.test-support";
import { LandlordContactPanel } from "./landlord-contact-panel";

const NONE = { newest: [], total: 0 };
const MANAGED: NonNullable<IntakeLandlord["managed"]> = {
  proofId: "PR1",
  landlordVersion: 4,
  recordState: "ACTIVE",
  affectedProperties: 3,
  change: { checkersLeft: 2, leadNumbersLeft: 1 },
  release: { checkersLeft: 1, leadNumbersLeft: 4 },
  otherLandlords: [],
  stops: NONE,
  withdrawals: NONE,
};
const RECORD: IntakeLandlord = { state: "CHECKED", fullName: "Trần Thị Bình", phone: "+84905123456", documentType: "SALE_CONTRACT", managed: MANAGED };
const managed = (change: Partial<typeof MANAGED>, rest: Partial<IntakeLandlord> = {}): IntakeLandlord => ({ ...RECORD, ...rest, managed: { ...MANAGED, ...change } });

const block: IntakeBlock = { status: "OWNER_CONFIRMED", version: 5, ownerPath: "PAPER", paperOwner: { state: "CHECKED" } };
const CHECKER = { assignee: false, manager: true, checker: true };
const READ = "Read the landlord's record";
const SAVE = "Save the new contact";
const RELEASE = "Release the number";
const reads = vi.mocked(getLandlord);
const changes = vi.mocked(changeLandlordContact);
const releases = vi.mocked(releaseLandlordPhone);

function Around() {
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <KeptRoute>
      <LandlordContactPanel chosen={chosen} onChoose={setChosen} />
      <output>{chosen ?? "now"}</output>
    </KeptRoute>
  );
}
const show = () => renderStep(<Around />, { block, viewer: CHECKER });
async function open(landlord: IntakeLandlord = RECORD) {
  reads.mockResolvedValue(answered(landlord));
  const page = show();
  await press(READ);
  await screen.findByRole("button", { name: READ_AGAIN });
  return page;
}
const READ_AGAIN = "Read the record again";
const name = () => screen.getByLabelText<HTMLInputElement>(/^Name/);
const phone = () => screen.getByLabelText<HTMLInputElement>(/^Phone/);
const why = () => screen.getByLabelText<HTMLTextAreaElement>(/^Why/);
const form = (title: string) => within(screen.getByRole("form", { name: title }));
const change = () => form("Change the name or the phone");
const release = () => form("The number is not theirs any more");
const text = () => document.body.textContent ?? "";
const button = (label: string) => screen.getByRole<HTMLButtonElement>("button", { name: label });
const facts = () => Object.fromEntries(screen.getAllByRole("term").map((term) => [term.textContent, term.nextElementSibling?.textContent]));
const TICK = "Nobody can check this by phone now. Save it anyway.";

beforeEach(() => {
  for (const call of [reads, changes, releases]) call.mockReset();
});

describe("LandlordContactPanel: reading the record (US-10, P8-D20)", () => {
  it("contactPanel_opened_readsNothingByItself", async () => {
    show();
    await act(async () => undefined);
    expect(reads).not.toHaveBeenCalled();
    expect(text()).toContain("Each look is logged.");
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("contactPanel_recorderOfTheEvidence_readsWhoCan", async () => {
    reads.mockResolvedValue(answered({ ...RECORD, managed: null }));
    show();
    await press(READ);
    expect(await screen.findByText("You recorded this landlord's evidence, so you can't change the contact here. Another manager can.")).toBeTruthy();
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("contactPanel_stops_showWhoToldAndWhoRecorded", async () => {
    const stop = { toldOn: "2026-12-20", channel: "PHONE_CALL", informant: "OTHER_PERSON", recordedAt: "2026-12-21T02:00:00Z", recordedByName: "Anh Quản Lý" } as const;
    await open(managed({ recordState: "STOPPED", stops: { newest: [stop], total: 1 } }));
    const stops = screen.getByRole("list", { name: "Stops of everything by this landlord" });
    expect(stops.textContent).toBe("Told on 20/12/2026 by somebody else. Phone call. Recorded 21/12/2026 09:00 by Anh Quản Lý.");
    expect(facts()["Landlord's record"]).toBe("Stopped");
  });

  it("contactPanel_oneRecord_asksNoWhich", async () => {
    await open();
    expect(screen.queryByLabelText("Which landlord")).toBeNull();
  });

  it("contactPanel_readFails_saysSoAndCanBeReadAgain", async () => {
    reads.mockResolvedValue(refused(500, "INTERNAL_ERROR"));
    show();
    await press(READ);
    expect((await screen.findByRole("alert")).textContent).toContain("Something went wrong. Please try again.");
    reads.mockResolvedValue(answered(RECORD));
    await press(READ);
    await waitFor(() => expect(name().value).toBe("Trần Thị Bình"));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("LandlordContactPanel: a new contact (BR-29, E-18, E-29)", () => {
  it("contactPanel_beforeSaving_saysWhatPausesAndWhoCanCheck", async () => {
    const rows: [number, string][] = [
      [3, "3 properties pause until somebody else has checked this."],
      [1, "1 property pauses until somebody else has checked this."],
      [0, "No property pauses. Evidence that waits goes on after somebody else has checked this."],
    ];
    for (const [affectedProperties, words] of rows) {
      const { unmount } = await open(managed({ affectedProperties }));
      expect(change().getByText(words)).toBeTruthy();
      expect(change().getByText("2 people can still check this.")).toBeTruthy();
      expect(change().getByText("1 lead still has a number that counts.")).toBeTruthy();
      expect(screen.queryByRole("checkbox")).toBeNull();
      unmount();
    }
  });

  it("contactPanel_nobodyLeft_needsTheTick", async () => {
    changes.mockResolvedValue(answered(RECORD));
    const rows: [number, number, string, string][] = [
      [2, 0, TICK, "No lead has a number left that counts."],
      [0, 1, "Nobody is left to check this now. Save it anyway.", "Nobody is left who can check this."],
    ];
    for (const [checkersLeft, leadNumbersLeft, words, count] of rows) {
      changes.mockClear();
      const { unmount } = await open(managed({ change: { checkersLeft, leadNumbersLeft } }));
      expect(change().getByText(count)).toBeTruthy();
      type(phone(), "0905000222");
      expect(button(SAVE).disabled).toBe(true);
      fireEvent.click(change().getByRole("checkbox", { name: words }));
      await press(SAVE);
      expect(changes.mock.calls).toEqual([["L1", { proofId: "PR1", landlordVersion: 4, affectedProperties: 3, fullName: null, phone: "0905000222", deadEndConfirmed: true }]]);
      unmount();
    }
  });

  it("contactPanel_numbersMoved_showsThemAndDropsTheTick", async () => {
    for (const code of ["AFFECTED_PROPERTIES_CHANGED", "LANDLORD_DEAD_END", "CONCURRENT_MODIFICATION"]) {
      reads.mockReset();
      changes.mockReset().mockResolvedValue(refused(409, code));
      const { unmount } = await open(managed({ change: { checkersLeft: 2, leadNumbersLeft: 0 } }));
      type(phone(), "0905000222");
      fireEvent.click(change().getByRole("checkbox"));
      reads.mockResolvedValue(answered(managed({ landlordVersion: 9, affectedProperties: 5, change: { checkersLeft: 0, leadNumbersLeft: 0 } })));
      await press(SAVE);
      expect(await change().findByText("5 properties pause until somebody else has checked this.")).toBeTruthy();
      expect(change().getByRole("alert").textContent).toContain("so nothing was stored");
      expect([code, phone().value, change().getByRole<HTMLInputElement>("checkbox").checked, button(SAVE).disabled]).toEqual([code, "0905000222", false, true]);
      fireEvent.click(change().getByRole("checkbox"));
      await press(SAVE);
      expect(changes.mock.calls.at(-1)?.[1]).toMatchObject({ landlordVersion: 9, affectedProperties: 5, deadEndConfirmed: true });
      unmount();
    }
  });

  it("contactPanel_numberTaken_namesTheWayOut", async () => {
    await open();
    type(phone(), "0905000222");
    const rows: [string[], string][] = [
      [["phone", "holder.USED"], "Another landlord's record has this number. A manager has to release it there first."],
      [["phone", "holder.UNUSED"], "Evidence that waits has this number. A checker has to refuse that evidence first."],
      [["phone"], "This number was taken at the same moment."],
    ];
    for (const [fields, words] of rows) {
      changes.mockResolvedValue(refused(409, "LANDLORD_NUMBER_TAKEN", ...fields));
      await press(SAVE);
      await waitFor(() => expect(change().getByRole("alert").textContent).toContain(words));
      expect([phone().value, screen.queryAllByRole("link"), reads.mock.calls.length]).toEqual(["0905000222", [], 1]);
    }
  });

  it("contactPanel_numberNotAccepted_isSaidAtTheField", async () => {
    await open();
    changes.mockResolvedValue(refused(400, "LANDLORD_CONTACT_NOT_ACCEPTED", "phone"));
    type(phone(), "0905000222");
    await press(SAVE);
    await waitFor(() => expect(document.activeElement).toBe(phone()));
    expect(change().getByText("This number can't be recorded as a landlord's.")).toBeTruthy();
    expect(change().queryByText(/staff/)).toBeNull();
  });

  it("contactPanel_nothingDiffers_sendsNothing", async () => {
    await open();
    type(phone(), "0905 123 456");
    await press(SAVE);
    expect((await change().findByRole("alert")).textContent).toContain("This is what the record has already.");
    expect(changes).not.toHaveBeenCalled();
  });

  it("contactPanel_otherEvidenceMeanwhile_dropsWhatWasTyped", async () => {
    const other = managed({ proofId: "PR2", landlordVersion: 1 }, { fullName: "Lê Văn An", phone: "+84905777888" });
    // Once behind a refused change, once behind a press on the read.
    for (const send of [true, false]) {
      const { calls, unmount } = await open();
      type(phone(), "0905000222");
      type(why(), "Somebody else answers");
      changes.mockReset().mockResolvedValue(refused(409, "CONCURRENT_MODIFICATION"));
      reads.mockResolvedValue(answered(other));
      await press(send ? SAVE : READ_AGAIN);
      await waitFor(() => expect(name().value).toBe("Lê Văn An"));
      expect([phone().value, why().value]).toEqual(["+84905777888", ""]);
      expect(text()).toContain("This lead now stands on other evidence, maybe of another landlord, so what you typed is gone.");
      // Neither the form nor the page asks to save the other landlord's record with it.
      const said = calls.notify.mock.calls.flatMap(([message]) => (message === null ? [] : [message.key]));
      expect([text().includes("then save again"), said]).toEqual([false, send ? ["contact.failed.notStored"] : []]);
      await waitFor(() => expect(document.activeElement?.textContent).toContain("Lê Văn An"));
      await press(SAVE);
      expect(changes).toHaveBeenCalledTimes(send ? 1 : 0);
      // Once the record on screen is changed, nothing speaks of the text that went.
      type(phone(), "0905000333");
      changes.mockResolvedValue(answered(other));
      await press(SAVE);
      await waitFor(() => expect(text()).toContain("The change is stored."));
      expect(text()).not.toContain("so what you typed is gone.");
      unmount();
    }
  });

  it("contactPanel_refusedBesideOtherEvidence_pointsAtNothingOnScreen", async () => {
    const rows: [ApiResult<never>, string][] = [
      [refused(409, "AFFECTED_PROPERTIES_CHANGED"), "contact.failed.notStored"],
      [refused(409, "LANDLORD_DEAD_END"), "contact.failed.notStored"],
      [{ ok: false, kind: "network" }, "contact.failed.unsureOther"],
    ];
    for (const [refusal, key] of rows) {
      const { calls, unmount } = await open();
      type(phone(), "0905000222");
      changes.mockResolvedValue(refusal);
      reads.mockResolvedValue(answered(managed({ proofId: "PR2" }, { fullName: "Lê Văn An" })));
      await press(SAVE);
      await waitFor(() => expect(name().value).toBe("Lê Văn An"));
      const said = calls.notify.mock.calls.flatMap(([message]) => (message === null ? [] : [message.key]));
      expect([refusal, said]).toEqual([refusal, [key]]);
      unmount();
    }
  });

  it("contactPanel_savedWhileOtherEvidenceIsRead_saysWhyTheTextWent", async () => {
    await open();
    type(phone(), "0905000222");
    let answer: (result: ApiResult<IntakeLandlord>) => void = () => undefined;
    const other = answered(managed({ proofId: "PR2" }, { fullName: "Lê Văn An" }));
    reads.mockImplementationOnce(() => new Promise((resolve) => void (answer = resolve))).mockResolvedValue(other);
    await press(READ_AGAIN);
    let refuse: (result: ApiResult<IntakeLandlord>) => void = () => undefined;
    changes.mockImplementation(() => new Promise((resolve) => void (refuse = resolve)));
    await press(SAVE);
    await act(async () => answer(other));
    await act(async () => refuse(refused(409, "CONCURRENT_MODIFICATION")));
    await waitFor(() => expect(reads).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(text()).toContain("so what you typed is gone."));
  });

  it("contactPanel_earlierEvidenceBackAgain_keepsNothingTypedBesideTheOther", async () => {
    await open();
    type(phone(), "0905000222");
    let answer: (result: ApiResult<IntakeLandlord>) => void = () => undefined;
    reads.mockImplementationOnce(() => new Promise((resolve) => void (answer = resolve))).mockResolvedValue(answered(RECORD));
    await press(READ_AGAIN);
    let refuse: (result: ApiResult<IntakeLandlord>) => void = () => undefined;
    changes.mockImplementation(() => new Promise((resolve) => void (refuse = resolve)));
    await press(SAVE);
    await act(async () => answer(answered(managed({ proofId: "PR2" }, { fullName: "Lê Văn An", phone: "+84905777888" }))));
    type(phone(), "0905000999");
    await act(async () => refuse(refused(409, "CONCURRENT_MODIFICATION")));
    await waitFor(() => expect(name().value).toBe("Trần Thị Bình"));
    expect(phone().value).toBe("+84905123456");
  });

  it("contactPanel_saved_showsWhatWaits", async () => {
    const { calls } = await open();
    changes.mockResolvedValue(answered(managed({ landlordVersion: 5, pendingPhone: "+84905000222", recheckSince: "2026-12-28T02:00:00Z" }, { state: "RECHECK_REQUIRED" })));
    type(phone(), "0905000222");
    await press(SAVE);
    expect(await screen.findByText("The change is stored. Somebody else has to check the contact now.")).toBeTruthy();
    expect(facts()).toMatchObject({ Phone: "+84905123456", "Phone waiting for a check": "+84905000222", "To be checked again since": "28/12/2026 09:00" });
    expect([phone().value, calls.reload.mock.calls.length, reads.mock.calls.length]).toEqual(["+84905000222", 1, 1]);
    // The next change is one of the record as it is now.
    type(name(), "Trần Bình");
    await press(SAVE);
    expect(changes.mock.calls.at(-1)?.[1]).toMatchObject({ landlordVersion: 5, fullName: "Trần Bình", phone: null });
  });

  it("contactPanel_overTheLimit_saysToWaitAndKeepsTheText", async () => {
    await open();
    changes.mockResolvedValue(refused(429, "LANDLORD_EVIDENCE_LIMIT"));
    type(name(), "Trần Bình");
    await press(SAVE);
    expect((await change().findByRole("alert")).textContent).toContain("Too many contact changes in a short time. Wait, then try again.");
    expect([name().value, reads.mock.calls.length]).toEqual(["Trần Bình", 1]);
  });

  it("contactPanel_lostReply_readsAgainAndClaimsNothing", async () => {
    await open();
    changes.mockResolvedValue({ ok: false, kind: "network" });
    type(phone(), "0905000222");
    await press(SAVE);
    expect((await change().findByRole("alert")).textContent).toContain("It is not certain that this was stored.");
    expect([phone().value, reads.mock.calls.length]).toEqual(["0905000222", 2]);
  });

  it("contactPanel_recordNoLongerReadable_isSaidByThePage", async () => {
    const { calls } = await open();
    changes.mockResolvedValue(refused(409, "CONCURRENT_MODIFICATION"));
    reads.mockResolvedValue(answered({ ...RECORD, managed: null }));
    type(phone(), "0905000222");
    await press(SAVE);
    await waitFor(() => expect(calls.notify).toHaveBeenLastCalledWith({ key: "contact.failed.notStored", correlationId: "c-1" }));
    expect(calls.reload).toHaveBeenCalledTimes(1);
  });

  it("contactPanel_rightTakenAway_keepsNothingOfTheRecord", async () => {
    for (const label of [READ_AGAIN, SAVE]) {
      const { calls, unmount } = await open(managed({ otherLandlords: [{ proofId: "PR0" }] }));
      type(phone(), "0905000222");
      changes.mockResolvedValue(refused(403, "FORBIDDEN"));
      reads.mockResolvedValue(refused(403, "FORBIDDEN"));
      await press(label);
      await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
      expect([label, text().includes("Trần Thị Bình"), text().includes("905123456"), screen.queryByRole("combobox")]).toEqual([label, false, false, null]);
      // The page says it, once: its read can take this panel away.
      expect([calls.notify.mock.calls.at(-1)?.[0], screen.queryByRole("alert")]).toEqual([{ key: "errors.forbidden", correlationId: "c-1" }, null]);
      expect(calls.reload).toHaveBeenCalledTimes(1);
      unmount();
    }
  });

  it("contactPanel_rightTakenAwayFromAnEarlierRecord_dropsTheChoiceToo", async () => {
    const { calls } = await open(managed({ otherLandlords: [{ proofId: "PR0" }] }));
    reads.mockResolvedValue(refused(403, "FORBIDDEN"));
    await act(async () => void fireEvent.change(screen.getByLabelText("Which landlord"), { target: { value: "PR0" } }));
    await waitFor(() => expect(calls.notify).toHaveBeenLastCalledWith({ key: "errors.forbidden", correlationId: "c-1" }));
    // Without the choices nothing would say whom the next look is about.
    expect([screen.queryByRole("combobox"), document.querySelector("output")?.textContent]).toEqual([null, "now"]);
  });

  it("contactPanel_newLook_takesTheOldRefusalAway", async () => {
    const { calls } = await open();
    type(phone(), "0905000222");
    changes.mockResolvedValue(refused(404, "NOT_FOUND"));
    await press(SAVE);
    await waitFor(() => expect(calls.notify).toHaveBeenLastCalledWith({ key: "contact.failed.gone" }));
    await press(READ);
    expect(calls.notify).toHaveBeenLastCalledWith(null);
  });

  it("contactPanel_onlyReadingIsLeft_stillHearsOfTheRefusal", async () => {
    const { calls } = await open();
    type(phone(), "0905000222");
    changes.mockResolvedValue(refused(403, "FORBIDDEN"));
    reads.mockResolvedValue(answered(managed({ change: null, release: null })));
    await press(SAVE);
    await waitFor(() => expect(calls.notify).toHaveBeenLastCalledWith({ key: "errors.forbidden", correlationId: "c-1" }));
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("contactPanel_evidenceGone_forgetsTheRecordAndReadsThePage", async () => {
    const { calls } = await open();
    changes.mockResolvedValue(refused(404, "NOT_FOUND"));
    type(phone(), "0905000222");
    await press(SAVE);
    // The page says it: its read can take this panel away.
    await waitFor(() => expect(calls.notify).toHaveBeenLastCalledWith({ key: "contact.failed.gone" }));
    expect([text().includes("Trần Thị Bình"), screen.queryByRole("form"), calls.reload.mock.calls.length]).toEqual([false, null, 1]);
  });
});

describe("LandlordContactPanel: a number that is not theirs any more (E-18, E-31)", () => {
  it("contactPanel_release_showsItsOwnTwoNumbers", async () => {
    await open(managed({ release: { checkersLeft: 1, leadNumbersLeft: 0 } }));
    expect(release().getByText("1 person can still check this.")).toBeTruthy();
    expect(release().getByRole("checkbox", { name: TICK })).toBeTruthy();
    // A tick on one of the two says nothing about the other.
    expect(change().queryByRole("checkbox")).toBeNull();
    expect(button(RELEASE).disabled).toBe(true);
  });

  it("contactPanel_release_saysThatTheNumberIsNotKept", async () => {
    await open();
    expect(release().getByText(/43space does not keep it/)).toBeTruthy();
    await press(RELEASE);
    expect(release().getByText("This is required.")).toBeTruthy();
    type(why(), "Now 0905123456 is a shop");
    await press(RELEASE);
    expect(release().getByText("Remove the phone number.")).toBeTruthy();
    expect(releases).not.toHaveBeenCalled();
    type(why(), "Somebody else answers");
    releases.mockResolvedValue(answered(managed({ landlordVersion: 5, release: null }, { phone: null })));
    await press(RELEASE);
    expect(releases.mock.calls).toEqual([["L1", { proofId: "PR1", landlordVersion: 4, basis: "Somebody else answers", affectedProperties: 3, deadEndConfirmed: false }]]);
    expect(await screen.findByText("The number is released. Somebody else has to check the contact now.")).toBeTruthy();
    expect([text().includes("905123456"), screen.queryByRole("button", { name: RELEASE }), phone().value]).toEqual([false, null, ""]);
  });
});

describe("LandlordContactPanel: what it keeps (BR-14, PU-9)", () => {
  it("contactPanel_leftThePage_forgetsEverything", async () => {
    for (const leave of [async () => hidePage(), async () => void ((await leaveOrReturn()), await leaveOrReturn())]) {
      reads.mockReset();
      const { unmount } = await open();
      type(phone(), "0905000222");
      type(why(), "Somebody else answers");
      await leave();
      expect([text().includes("Trần Thị Bình"), screen.queryByRole("form"), button(READ).disabled]).toEqual([false, null, false]);
      await press(READ);
      expect([phone().value, why().value]).toEqual(["+84905123456", ""]);
      unmount();
    }
  });

  it("contactPanel_answerAfterHiding_isDropped", async () => {
    let answer: (result: ApiResult<IntakeLandlord>) => void = () => undefined;
    const hold = () => new Promise<ApiResult<IntakeLandlord>>((resolve) => void (answer = resolve));
    reads.mockImplementation(hold);
    const { calls } = show();
    await press(READ);
    hidePage();
    await act(async () => answer(answered(RECORD)));
    expect(text()).not.toContain("Trần Thị Bình");

    reads.mockReset().mockResolvedValue(answered(RECORD));
    await press(READ);
    changes.mockImplementation(hold);
    type(phone(), "0905000222");
    await press(SAVE);
    hidePage();
    await act(async () => answer(answered(managed({ pendingPhone: "+84905000222" }))));
    expect([text().includes("905000222"), screen.queryByRole("form"), calls.reload.mock.calls]).toEqual([false, null, []]);
  });

  it("contactPanel_nameAndPhone_areInNoAddressAndNoStorage", async () => {
    await open();
    type(name(), "Trần Bình");
    type(phone(), "0905000222");
    changes.mockResolvedValue(answered(RECORD));
    await press(SAVE);
    const kept = JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, window.location.href]);
    for (const secret of ["Bình", "905000222", "905123456"]) expect(kept).not.toContain(secret);
    for (const field of [name(), phone(), why()]) expect(field.getAttribute("autocomplete")).toBe("off");
  });
});

describe("LandlordContactPanel: two landlords on one lead (PL-46)", () => {
  const NOW = managed({ otherLandlords: [{ proofId: "PR0" }, { proofId: "PR9" }] });
  const EARLIER = managed({ proofId: "PR0", landlordVersion: 11, affectedProperties: 1, otherLandlords: [{ proofId: "PR1" }] }, { fullName: "Lê Văn An", phone: "+84905777888" });
  const which = () => screen.getByLabelText<HTMLSelectElement>("Which landlord");
  const choose = (value: string) => act(async () => void fireEvent.change(which(), { target: { value } }));
  const chosen = () => document.querySelector("output")?.textContent;

  it("contactPanel_twoRecords_choosesWhich", async () => {
    await open(NOW);
    const CHOICES = ["The landlord of now", "An earlier landlord record of this lead (1)", "An earlier landlord record of this lead (2)"];
    const options = () => [...which().options].map((option) => option.textContent);
    expect([options(), chosen()]).toEqual([CHOICES, "now"]);

    reads.mockResolvedValue(answered(EARLIER));
    await choose("PR0");
    await waitFor(() => expect(name().value).toBe("Lê Văn An"));
    expect(reads.mock.calls.map(([, , proofId]) => proofId)).toEqual([undefined, "PR0"]);
    // The choices are those of the landlord of now, not of the record on screen.
    expect([options(), chosen(), which().value]).toEqual([CHOICES, "PR0", "PR0"]);

    type(phone(), "0905000222");
    changes.mockResolvedValue(refused(409, "CONCURRENT_MODIFICATION"));
    await press(SAVE);
    expect(changes.mock.calls[0]?.[1]).toMatchObject({ proofId: "PR0", landlordVersion: 11, affectedProperties: 1 });
    await waitFor(() => expect(reads.mock.calls.at(-1)?.[2]).toBe("PR0"));

    reads.mockResolvedValue(answered(NOW));
    await choose("");
    await waitFor(() => expect(name().value).toBe("Trần Thị Bình"));
    expect([chosen(), reads.mock.calls.at(-1)?.[2]]).toEqual(["now", undefined]);
  });

  it("contactPanel_otherRecord_dropsWhatWasTyped", async () => {
    await open(managed({ otherLandlords: [{ proofId: "PR0" }], change: { checkersLeft: 2, leadNumbersLeft: 0 } }));
    expect([...which().options].map((option) => option.textContent)).toEqual(["The landlord of now", "An earlier landlord record of this lead"]);
    type(phone(), "0905000222");
    type(why(), "Somebody else answers");
    fireEvent.click(change().getByRole("checkbox"));
    let answer: (result: ApiResult<IntakeLandlord>) => void = () => undefined;
    reads.mockImplementation(() => new Promise((resolve) => void (answer = resolve)));
    await choose("PR0");
    // Nothing of the one landlord stands under the choice of the other.
    expect([text().includes("Trần Thị Bình"), screen.queryByRole("form")]).toEqual([false, null]);
    await act(async () => answer(answered(managed({ proofId: "PR0", change: { checkersLeft: 2, leadNumbersLeft: 0 } }, { fullName: "Lê Văn An", phone: "+84905777888" }))));
    expect([name().value, phone().value, why().value, change().getByRole<HTMLInputElement>("checkbox").checked]).toEqual(["Lê Văn An", "+84905777888", "", false]);
  });

  it("contactPanel_earlierRecordGone_saysSoAndOffersTheWayBack", async () => {
    const { calls } = await open(NOW);
    // The server knows no such evidence any more, or no such lead: the page is read again to find out which.
    reads.mockResolvedValue(refused(404, "NOT_FOUND"));
    await choose("PR0");
    expect(calls.reload).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("The evidence of this landlord record no longer stands. Choose the landlord of now.")).toBeTruthy();
    expect([which().value, text().includes("Trần Thị Bình"), screen.queryByRole("form")]).toEqual(["PR0", false, null]);
  });
});
