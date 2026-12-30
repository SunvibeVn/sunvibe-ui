import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SCRIPT_VERSION } from "../lib/paper-check-form";
import type { IntakeBlock, PaperCheckContext } from "../types";

vi.mock("../services/landlord-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/landlord-api")>()),
  getPaperCheckContext: vi.fn(),
  checkLandlordContact: vi.fn(),
}));

import { checkLandlordContact, getPaperCheckContext } from "../services/landlord-api";

import { answered, hidePage, KeptRoute, leaveOrReturn, press, refused, renderStep, type } from "./intake-page.test-support";
import { PaperCheckPanel } from "./paper-check-panel";

const block: IntakeBlock = { status: "OWNER_CONFIRMED", version: 4, gate: { ready: true }, ownerPath: "PAPER", paperOwner: { state: "RECHECK_REQUIRED" } };
const ACCEPTED: PaperCheckContext = {
  proofId: "PR1",
  version: 4,
  landlordVersion: 5,
  questionVersion: SCRIPT_VERSION,
  accepted: true,
  onCurrentIntake: true,
  gateReady: true,
  recheckDue: true,
  recheckOnly: false,
  stopped: false,
  documentType: "SALE_CONTRACT",
  documentDate: "2019-05-20",
  fileReference: "HS-2026-00012",
  storedName: "Trần Thị Bình",
  storedPhone: "+84905123456",
  storedPhoneNotAccepted: false,
  sameAsLeadPhone: false,
  pendingName: null,
  pendingPhone: "+84905000222",
  pendingPhoneNotAccepted: false,
  leadPhoneUsable: false,
  leadPhoneReason: "STAFF_PHONE",
  signals: { recorderRefusals: 2 },
  refusals: [],
  otherEvidence: [],
  phoneReleases: { newest: [], total: 0 },
  phoneRestorations: { newest: [], total: 0 },
  recheck: { mayRecheck: true, earliestContactAfter: "2026-12-28T02:00:00Z", leadPhoneUsable: true, leadPhoneReason: null, newPhoneSameAsLeadPhone: false, evidences: null },
};
const WAITS: PaperCheckContext = { ...ACCEPTED, proofId: "PR2", accepted: false, leadPhoneUsable: true, leadPhoneReason: null, phoneDiffers: false, countingRefusalUsed: false };
const NEXT: PaperCheckContext = { ...WAITS, landlordVersion: 6, recheckDue: false, recheck: null, storedPhone: "+84905000222", pendingPhone: null };
const TITLE = "Check the contact again";
const SAVE = "Save the check";
const NEW = "Use the new contact";
const OLD = "Keep the old contact";
const STAFF = "Staff sent this lead";
const reads = vi.mocked(getPaperCheckContext);
const checks = vi.mocked(checkLandlordContact);

const text = () => document.body.textContent ?? "";
const button = (name: string) => screen.queryByRole<HTMLButtonElement>("button", { name });
const form = () => within(screen.getByRole("form", { name: TITLE }));
const noForm = () => screen.queryByRole("form", { name: TITLE }) === null;
const field = (label: string) => form().getByLabelText<HTMLInputElement>(new RegExp(`^${label}`));
const box = (name: string | RegExp) => form().getByRole<HTMLInputElement>("checkbox", { name });
const choose = (name: string) => fireEvent.click(form().getByRole("radio", { name }));
const outcomes = () => [NEW, OLD, STAFF].filter((name) => form().queryByRole("radio", { name }) !== null);
const AFTERWARDS = /^The number in use afterwards/;

async function open(context: PaperCheckContext = ACCEPTED) {
  reads.mockResolvedValue(answered(context));
  const page = renderStep(
    <KeptRoute>
      <PaperCheckPanel />
    </KeptRoute>,
    { block, viewer: { assignee: false, manager: true, checker: true } },
  );
  await press("Read the evidence");
  await screen.findByRole("heading", { name: "The evidence" });
  return page;
}
function fill(outcome = NEW): void {
  choose(outcome);
  choose("By phone");
  type(field("Time of the call"), "2026-12-28T09:30");
  type(field("Who sent the lead"), "LANDLORD");
  for (const name of ["The lead's phone", AFTERWARDS, /^The name on the paper is/]) fireEvent.click(box(name));
  type(field("What you heard"), "Both numbers answered");
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T03:00:00Z") });
  reads.mockReset();
  checks.mockReset();
  return () => vi.useRealTimers();
});

describe("LandlordRecheckSection: where it stands (paper owner 4.6, PL-45)", () => {
  it("recheckSection_acceptedEvidence_hasTheFormWithoutTheOldHint", async () => {
    await open();
    expect(outcomes()).toEqual([NEW, OLD, STAFF]);
    expect(text()).not.toContain("It can only be cancelled.");
    expect(form().getByText("One finished check ends the pause of every property of this landlord. No result has to be restored for it.")).toBeTruthy();
    expect(form().getByText("If you reach nobody, record nothing: the contact goes on waiting.")).toBeTruthy();
  });

  it("recheckSection_evidenceWaits_sendsToTheAcceptedOne", async () => {
    await open({
      ...WAITS,
      otherEvidence: [
        { proofId: "PR9", accepted: true, onCurrentIntake: false, sameRecord: false },
        { proofId: "PR1", accepted: true, onCurrentIntake: false, sameRecord: true },
      ],
    });
    expect([screen.queryByText("The contact is checked with the evidence that was accepted.") !== null, noForm()]).toEqual([true, true]);
    reads.mockResolvedValue(answered(ACCEPTED));
    await press("Read the accepted evidence");
    expect(reads.mock.calls.at(-1)?.[2]).toBe("PR1");
    await waitFor(() => expect(outcomes()).toEqual([NEW, OLD, STAFF]));
  });

  it("recheckSection_noAcceptedEvidenceHere_hasNoForm", async () => {
    await open(WAITS);
    expect([screen.queryByText("This landlord's contact is checked on a lead where their evidence was accepted.") !== null, noForm()]).toEqual([true, true]);
    expect(button("Read the accepted evidence")).toBeNull();
  });

  it("recheckSection_acceptedEvidenceOfAnotherRecord_saysWhere", async () => {
    await open({ ...WAITS, otherEvidence: [{ proofId: "PR9", accepted: true, onCurrentIntake: false, sameRecord: false }] });
    expect(screen.getByText("This landlord's contact is checked on a lead where their evidence was accepted.")).toBeTruthy();
    expect([noForm(), button("Read the accepted evidence")]).toEqual([true, null]);
  });

  it("paperCheckPanel_recheckOnly_offersTheRecheckAlone", async () => {
    const nothing = { gateReady: null, stopped: null, countingRefusalUsed: null, boundByAnswer: null, recordInUse: null, nameDiffers: null, phoneDiffers: null, leadPhoneUsable: null, leadPhoneReason: null, typedName: null, typedPhone: null, signals: null, refusals: null, withdrawals: null, returnAfterWithdrawal: null } as const;
    await open({ ...ACCEPTED, ...nothing, recheckOnly: true, otherEvidence: [{ proofId: "PR2", accepted: false, onCurrentIntake: true, sameRecord: true }] });
    expect(screen.getByText("You recorded evidence on this lead, so you can check the landlord's contact here, not the evidence.")).toBeTruthy();
    expect(outcomes()).toEqual([NEW, OLD, STAFF]);
    for (const name of ["Accept the evidence", "Refuse the evidence", "Cancel the acceptance", "Read this evidence"]) expect([name, button(name)]).toEqual([name, null]);
    // A null about the evidence is no "none" and no "0".
    for (const words of ["Signals", "Typed by the Sale", "Earlier refusals", "Not kept", "Before you accept"]) expect([words, text().includes(words)]).toEqual([words, false]);
    expect(text()).toContain("+84905000222");
  });

  it("recheckSection_whoMayNot_readsWhoCan", async () => {
    await open({ ...ACCEPTED, recheck: { ...ACCEPTED.recheck, mayRecheck: false } });
    expect(screen.getByText("Somebody else has to check this: whoever changed the contact, or had a part in one of this landlord's leads, can't.")).toBeTruthy();
    expect(noForm()).toBe(true);
  });
});

describe("LandlordRecheckSection: what to know before a call (E-18, 7.2)", () => {
  it("recheckSection_nameWaits_listsEveryPaper", async () => {
    const paper = (fileReference: string) => ({ documentType: "SALE_CONTRACT", documentDate: "2019-05-20", fileReference }) as const;
    await open({ ...ACCEPTED, pendingName: "Trần T. Bình", recheck: { ...ACCEPTED.recheck, evidences: { newest: [paper("HS-2026-00012"), paper("HS-2026-00013")], total: 7 } } });
    const papers = within(screen.getByRole("list", { name: "Papers to compare the new name with" })).getAllByRole("listitem");
    expect(papers.map((item) => item.textContent)).toEqual(["Sale contract, 20/05/2019, HS-2026-00012", "Sale contract, 20/05/2019, HS-2026-00013"]);
    expect(screen.getByText("The newest 2 of 7.")).toBeTruthy();
    choose(NEW);
    expect(box("The name on the paper is Trần T. Bình")).toBeTruthy();
    choose(OLD);
    expect(box("The name on the paper is Trần Thị Bình")).toBeTruthy();
  });

  it("recheckSection_afterARelease_saysWhenAndWhy", async () => {
    const note = (basis: string) => ({ newest: [{ recordedAt: "2026-12-20T02:00:00Z", basis, ofThisLead: false }], total: 1 });
    await open({ ...ACCEPTED, storedPhone: null, phoneReleases: note("Somebody else answers"), phoneRestorations: note("Shown on the bill") });
    expect(screen.getByRole("list", { name: "When a number was given up" }).textContent).toBe("20/12/2026 09:00: Somebody else answers");
    expect(screen.getByRole("list", { name: "When a lead's phone was let count again" }).textContent).toBe("20/12/2026 09:00: Shown on the bill");
    expect(outcomes()).toEqual([NEW, STAFF]);
  });

  it("recheckSection_strangerOrUnknown_saysToTellAManager", async () => {
    await open();
    expect(form().getByText("A stranger answers, or the landlord knows nothing of 43space having their property? Record nothing here. Tell a manager.")).toBeTruthy();
  });

  it("recheckSection_newNumberOfStaff_saysSoBeforeTheCall", async () => {
    await open({ ...ACCEPTED, pendingPhoneNotAccepted: true });
    expect(form().getByText(/^The new number can't be used/)).toBeTruthy();
    expect([outcomes(), /staff'?s? (?:number|member|phone)/i.test(form().getByText(/^The new number can't be used/).textContent ?? "")]).toEqual([[OLD, STAFF], false]);
  });

  it("recheckSection_script_asksAboutTheChangeAfterItsTime", async () => {
    await open();
    choose(NEW);
    expect(screen.getByText("Only a call or a meeting after 28/12/2026 09:00 counts.")).toBeTruthy();
    const asked = within(screen.getByRole("list", { name: "Ask the landlord:" })).getAllByRole("listitem").map((item) => item.textContent);
    expect([asked.length, asked[0]]).toEqual([7, "Did you change your name or your phone number with us? Which number do we call you on from now on?"]);
    expect(screen.getAllByText(new RegExp(SCRIPT_VERSION)).length).toBe(1);
  });
});

describe("LandlordRecheckSection: saving (BR-29)", () => {
  it("recheckSection_finished_theEvidenceCanGoOn", async () => {
    checks.mockResolvedValue(answered({ state: "CHECKED" }));
    const { calls } = await open();
    expect(button(SAVE)?.disabled).toBe(true);
    expect(form().getByText("Still needed: what you found.")).toBeTruthy();
    fill();
    expect(box(AFTERWARDS).parentElement?.textContent).toBe("The number in use afterwards: +84905000222");
    reads.mockResolvedValue(answered(NEXT));
    await press(SAVE);
    expect(checks.mock.calls).toEqual([
      [
        "L1",
        {
          proofId: "PR1",
          landlordVersion: 5,
          outcome: "NEW_CONTACT",
          method: "CALL",
          contactedAt: "2026-12-28T02:30:00.000Z",
          numbersUsed: ["LEAD_PHONE", "LANDLORD_PHONE"],
          leadSentBy: "LANDLORD",
          nameMatchesPaper: true,
          questionVersion: SCRIPT_VERSION,
          basis: "Both numbers answered",
        },
      ],
    ]);
    await waitFor(() => expect(button("Accept the evidence")).toBeTruthy());
    expect([noForm(), calls.reload.mock.calls.length, calls.notify.mock.calls.at(-1)]).toEqual([true, 1, [{ key: "recheck.stored" }, "success"]]);
  });

  it("recheckSection_finishedByWhoChecksTheContactAlone_readsNothingMore", async () => {
    // The server answers them no longer: a refusal would stand below the success.
    checks.mockResolvedValue(answered({ state: "CHECKED" }));
    const { calls } = await open({ ...ACCEPTED, recheckOnly: true });
    fill();
    await press(SAVE);
    await waitFor(() => expect(text()).not.toContain("Bình"));
    expect([reads.mock.calls.length, calls.reload.mock.calls.length, screen.queryByRole("alert")]).toEqual([1, 1, null]);
  });

  it("recheckSection_otherOutcome_dropsTheNumberInUse", async () => {
    await open();
    fill();
    choose(OLD);
    expect([box("The lead's phone").checked, box(AFTERWARDS).checked, box(/^The name on the paper is/).checked]).toEqual([true, false, false]);
    expect(box(AFTERWARDS).parentElement?.textContent).toBe("The number in use afterwards: +84905123456");
    expect(form().getByText("Still needed: the number in use afterwards, the name on the paper.")).toBeTruthy();
  });

  it("recheckSection_staffSentTheLead_keepsWaiting", async () => {
    checks.mockResolvedValue(answered({ state: "RECHECK_REQUIRED" }));
    const { calls } = await open();
    choose(STAFF);
    expect(form().getByText("This only records that staff sent this lead: its phone does not count then. Nothing else changes, and the check goes on.")).toBeTruthy();
    expect([form().queryByLabelText(/^Time of the call/), screen.queryByRole("list", { name: "Ask the landlord:" })]).toEqual([null, null]);
    type(field("What you heard"), "The landlord named the colleague");
    await press(SAVE);
    expect(checks.mock.calls).toEqual([["L1", { proofId: "PR1", landlordVersion: 5, outcome: "STAFF_SENT_LEAD", basis: "The landlord named the colleague" }]]);
    await waitFor(() => expect(calls.notify).toHaveBeenLastCalledWith({ key: "recheck.staffStored" }, "success"));
    // Still to be checked, and nothing of the last entry is left to be sent twice.
    await waitFor(() => expect([outcomes(), button(SAVE)?.disabled, form().queryByLabelText(/^What you heard/)]).toEqual([[NEW, OLD, STAFF], true, null]));
  });

  it("recheckSection_contactChangedMeanwhile_dropsTheTicksAndKeepsTheText", async () => {
    checks.mockResolvedValue(refused(409, "CONCURRENT_MODIFICATION"));
    const { calls } = await open();
    fill();
    reads.mockResolvedValue(answered({ ...ACCEPTED, landlordVersion: 6, pendingPhone: "+84905000333" }));
    await press(SAVE);
    await waitFor(() => expect(calls.notify).toHaveBeenLastCalledWith({ key: "contact.failed.changed", correlationId: "c-1" }));
    expect([field("What you heard").value, field("Time of the call").value]).toEqual(["Both numbers answered", "2026-12-28T09:30"]);
    expect([box("The lead's phone").checked, box(AFTERWARDS).checked, box(AFTERWARDS).parentElement?.textContent]).toEqual([false, false, "The number in use afterwards: +84905000333"]);
  });

  it("recheckSection_refusals_haveTheirOwnWords", async () => {
    const rows: [string, string[], string][] = [
      ["LANDLORD_CONTACT_NOT_ACCEPTED", ["phone"], "recheck.failed.number"],
      ["OWNER_CHECK_NOT_ALLOWED", [], "recheck.notAllowed"],
      ["LANDLORD_RECHECK_STATE", [], "errors.recheck-state"],
    ];
    for (const [code, fields, key] of rows) {
      checks.mockResolvedValue(refused(code.endsWith("ALLOWED") ? 403 : code.endsWith("STATE") ? 409 : 400, code, ...fields));
      const { calls, unmount } = await open();
      fill();
      await press(SAVE);
      await waitFor(() => expect(calls.notify).toHaveBeenLastCalledWith({ key, correlationId: "c-1" }));
      unmount();
    }
    checks.mockResolvedValue(refused(409, "LANDLORD_NUMBER_TAKEN", "phone", "holder.USED"));
    await open();
    fill();
    await press(SAVE);
    expect((await form().findByRole("alert")).textContent).toContain("The new number is in use for somebody else now. Keep the old contact, or tell a manager.");
  });

  it("recheckSection_refusedAfterLeaving_readsAndSaysNothing", async () => {
    for (const [status, code] of [[409, "CONCURRENT_MODIFICATION"], [404, "NOT_FOUND"], [403, "OWNER_CHECK_NOT_ALLOWED"]] as const) {
      let answer: (result: ReturnType<typeof refused>) => void = () => undefined;
      checks.mockImplementation(() => new Promise((resolve) => void (answer = resolve)));
      const { calls, unmount } = await open();
      fill();
      await press(SAVE);
      hidePage();
      reads.mockClear();
      await act(async () => answer(refused(status, code)));
      expect([code, reads.mock.calls, calls.reload.mock.calls, calls.notify.mock.calls.filter(([said]) => said !== null)]).toEqual([code, [], [], []]);
      unmount();
    }
  });

  it("recheckSection_colleagueWasFaster_readsNoReasonOfTheirOwn", async () => {
    checks.mockResolvedValue(refused(409, "LANDLORD_RECHECK_STATE"));
    const { calls } = await open({ ...ACCEPTED, recheckOnly: true });
    fill();
    // Nothing waits any more, so the read is refused to whoever may check the contact alone.
    reads.mockResolvedValue(refused(403, "OWNER_CHECK_NOT_ALLOWED"));
    await press(SAVE);
    await waitFor(() => expect(calls.notify).toHaveBeenLastCalledWith({ key: "errors.recheck-state", correlationId: "c-1" }));
    expect([text().includes("Trần Thị Bình"), text().includes("You can't check this evidence")]).toEqual([false, false]);
  });

  it("recheckSection_timeRefusedAndNothingLeftToRead_saysThatNothingWasStored", async () => {
    checks.mockResolvedValue(refused(400, "PAPER_CHECK_INCOMPLETE", "contactedAt"));
    const { calls } = await open({ ...ACCEPTED, recheckOnly: true });
    fill();
    reads.mockResolvedValue(refused(403, "OWNER_CHECK_NOT_ALLOWED"));
    await press(SAVE);
    await waitFor(() => expect(calls.notify).toHaveBeenLastCalledWith({ key: "paperCheck.notStored", correlationId: "c-1" }));
    expect(screen.queryByRole("form")).toBeNull();

    // The evidence is still there: the field says it, and the page does not.
    reads.mockResolvedValue(answered(ACCEPTED));
    await press("Read the evidence");
    fill();
    calls.notify.mockClear();
    await press(SAVE);
    await waitFor(() => expect(form().getAllByText(/./).some((node) => node.getAttribute("aria-invalid") === "true") || field("Time of the call").getAttribute("aria-invalid") === "true").toBe(true));
    expect(calls.notify.mock.calls.filter(([said]) => said !== null)).toEqual([]);
  });

  it("recheckSection_timeRefused_standsAtItsField", async () => {
    await open();
    fill();
    type(field("Time of the call"), "2026-12-28T09:00");
    await press(SAVE);
    expect(form().getByText("The time has to be after 28/12/2026 09:00.")).toBeTruthy();
    expect(checks).not.toHaveBeenCalled();
  });

  it("recheckSection_leftThePage_forgetsEverything", async () => {
    for (const leave of [async () => hidePage(), async () => void ((await leaveOrReturn()), await leaveOrReturn())]) {
      const { unmount } = await open();
      fill();
      await act(leave);
      expect([noForm(), text().includes("905000222")]).toEqual([true, false]);
      await press("Read the evidence");
      choose(NEW);
      expect(field("What you heard").value).toBe("");
      unmount();
    }
  });
});
