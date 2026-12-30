import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import { OLD_CONFIRMATIONS_VERSION } from "../lib/old-confirmations-form";
import { SCRIPT_VERSION } from "../lib/paper-check-form";
import type { AccountConfirmationAnswer, AccountConfirmations, IntakeBlock, PaperCheckContext } from "../types";

vi.mock("../services/landlord-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/landlord-api")>()),
  getPaperCheckContext: vi.fn(),
  answerOldConfirmations: vi.fn(),
  acceptPaper: vi.fn(),
  refusePaper: vi.fn(),
}));

import { acceptPaper, answerOldConfirmations, getPaperCheckContext, refusePaper } from "../services/landlord-api";

import { answered, hidePage, KeptRoute, leaveOrReturn, press, refused, renderStep, type } from "./intake-page.test-support";
import { PaperCheckPanel } from "./paper-check-panel";

const block: IntakeBlock = { status: "AWAITING_OWNER", version: 4, gate: { ready: true }, ownerPath: "PAPER", paperOwner: { state: "CHECK_REQUIRED" } };
const CAN_STOP: AccountConfirmations = {
  questionVersion: OLD_CONFIRMATIONS_VERSION,
  canStop: true,
  endable: true,
  managerChecked: false,
  callAfter: null,
  lastTriedInVain: null,
  answers: [],
  total: 0,
};
const WAITS: PaperCheckContext = {
  proofId: "PR1",
  version: 4,
  landlordVersion: 2,
  questionVersion: SCRIPT_VERSION,
  accepted: false,
  onCurrentIntake: true,
  gateReady: true,
  recheckDue: false,
  recheckOnly: false,
  stopped: false,
  countingRefusalUsed: false,
  storedPhoneNotAccepted: false,
  documentType: "SALE_CONTRACT",
  storedName: "Trần Thị Bình",
  storedPhone: "+84905123456",
  nameAfterCheck: "Trần Thị Bình",
  nameDiffers: false,
  phoneDiffers: false,
  sameAsLeadPhone: false,
  leadPhoneUsable: true,
  leadPhoneReason: null,
  signals: {},
  refusals: [],
};
const YES: AccountConfirmationAnswer = {
  answer: "AGREED",
  holds: true,
  recordedAt: "2026-12-28T03:00:00Z",
  recordedBy: "Phạm Thu Hà",
  confirmedBy: "SOMEBODY_ELSE",
  method: "CALL",
  contactedAt: "2026-12-28T02:30:00Z",
  numbersUsed: ["LEAD_PHONE", "ORIGINAL_DOCUMENT_PHONE"],
  leadSentBy: "LANDLORD",
  basis: "Her nephew pressed it in May",
};
const NO: AccountConfirmationAnswer = { ...YES, answer: "NOT_AGREED", holds: false, numbersUsed: ["LANDLORD_PHONE"], leadSentBy: "NOT_ASKED", basis: "Wants to keep it" };
const DOUBT: AccountConfirmationAnswer = {
  answer: "IN_DOUBT",
  holds: false,
  recordedAt: "2026-12-29T04:00:00Z",
  recordedBy: "Phạm Thu Hà",
  confirmedBy: "NOT_KNOWN",
  method: null,
  contactedAt: null,
  numbersUsed: [],
  leadSentBy: "STAFF",
  basis: "A stranger answered",
};
const HOLDS: AccountConfirmations = { ...CAN_STOP, canStop: false, endable: false, answers: [YES], total: 1 };

const TITLE = "Old confirmations on the website";
const FORM = "Store an answer";
const SAVE = "Save the answer";
const CHOICE = { yes: "The landlord agrees", no: "The landlord does not agree", doubt: "I have a doubt" };
const SAYS = {
  canStop: "An account confirmed this lead before the paper was recorded. It can still stop the home.",
  managerChecked: "A manager had checked an account on this lead. Meet the landlord: a call is not enough for a yes.",
  notEndable:
    "A yes can't be stored with this evidence: it is over, it is a letter of authority, newer evidence names another landlord, or an account's confirmation carries this lead now. Except in the last case, record the landlord's evidence again.",
  tryAgain:
    "Ask the landlord the questions again, and don't say that anybody tried. They agree again: store it, with a new call or meeting. They want to stop: record a withdrawal. What they say does not fit this time: after a call store a doubt. At a meeting you may store the yes all the same: write why.",
  quiet: "Don't tell anybody whether there is an account, whose it is, how many there are, or that anybody tried to stop.",
  oneDay: "Only a call or a meeting of the last 24 hours counts.",
  thisLead: "This is for this lead only. An account that confirmed another lead of this home can still stop it there.",
  stopStays: "A stop from before stays. If there was one after your last call, call again before you accept the evidence.",
  coOwnerWaits:
    "The account belongs to somebody who owns the home too, or somebody else answers: store a doubt first if an answer below still holds, then refuse the evidence.",
  coOwnerAccepted:
    "The account belongs to somebody who owns the home too, or somebody else answers: store a doubt. Then cancel the acceptance, unless a completed intake uses it.",
  falsePaper: "Do you refuse evidence because the paper itself is false? Store a doubt first.",
  doubt:
    "I have a doubt: something speaks against a yes. You need no call for this. Say what you learned, when, and what kind of person said it: a stranger, a co-owner, somebody who says they are the owner. No name, no phone, no identity number. The accounts can stop the home again.",
  held: "The landlord agreed: old confirmations no longer stop the home on this lead.",
};
const reads = vi.mocked(getPaperCheckContext);
const sends = vi.mocked(answerOldConfirmations);

const text = () => document.body.textContent ?? "";
const said = (words: string) => screen.queryByText(words) !== null;
const drawn = () => screen.queryByRole("heading", { name: TITLE }) !== null;
const form = () => within(screen.getByRole("form", { name: FORM }));
const field = (label: string) => form().getByLabelText<HTMLInputElement>(new RegExp(`^${label}`));
const choose = (name: string) => fireEvent.click(form().getByRole("radio", { name }));
const choices = () => Object.values(CHOICE).filter((name) => screen.queryByRole("radio", { name }) !== null);
const questions = () => screen.queryByRole("list", { name: "Ask the landlord about the website:" });
const answers = () => within(screen.getByRole("list", { name: "Answers so far" })).getAllByRole("listitem").map((item) => item.textContent ?? "");
const withConfirmations = (accountConfirmations: AccountConfirmations | null | undefined, change: Partial<PaperCheckContext> = {}): PaperCheckContext => ({
  ...WAITS,
  accountConfirmations,
  ...change,
});

async function open(context: PaperCheckContext) {
  reads.mockResolvedValue(answered(context));
  const page = renderStep(<KeptRoute><PaperCheckPanel /></KeptRoute>, { block, viewer: { assignee: false, manager: true, checker: true } });
  await press("Read the evidence");
  await screen.findByRole("heading", { name: "The evidence" });
  return page;
}
/** A whole yes, from a call on the number of the paper. */
function fillYes(): void {
  choose(CHOICE.yes);
  type(field("Whose account it was"), "LANDLORD");
  choose("By phone");
  type(field("Time of the call"), "2026-12-30T09:30");
  type(field("Who sent the lead"), "LANDLORD");
  fireEvent.click(form().getByRole("checkbox", { name: "A number I read on the original paper" }));
  type(field("What you heard"), "Pressed it herself in May");
}

/** Accepts the evidence with a whole call of its own. */
async function accept(): Promise<void> {
  const accepts = within(screen.getByRole("form", { name: "Accept" }));
  fireEvent.click(accepts.getByRole("radio", { name: "By phone" }));
  type(accepts.getByLabelText(/^Time of the call/), "2026-12-30T09:30");
  type(accepts.getByLabelText(/^Who sent the lead/), "LANDLORD");
  for (const box of accepts.getAllByRole<HTMLInputElement>("checkbox")) if (!box.checked && !box.disabled) fireEvent.click(box);
  type(accepts.getByLabelText(/^What you heard/), "Said the flat is hers");
  await press("Accept the evidence");
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T03:00:00Z") });
  reads.mockReset();
  sends.mockReset();
  return () => vi.useRealTimers();
});

describe("AccountConfirmationsSection: when it stands there (paper owner PL-49, 7.2)", () => {
  it("accountConfirmations_nothingToSay_drawsNothing", async () => {
    const rows: [string, PaperCheckContext][] = [
      ["no account ever confirmed", withConfirmations({ ...CAN_STOP, canStop: false, endable: false })],
      ["not told to this checker", withConfirmations(null)],
      ["the server of before", WAITS],
      ["the recheck alone", withConfirmations(null, { recheckOnly: true, signals: null, refusals: null })],
    ];
    for (const [name, context] of rows) {
      const { unmount } = await open(context);
      expect([name, drawn(), screen.queryByRole("form", { name: FORM }), /website|old confirmation/i.test(text())]).toEqual([name, false, null, false]);
      unmount();
    }
  });

  it("accountConfirmations_canStop_namesNobody", async () => {
    await open(withConfirmations(CAN_STOP));
    expect([drawn(), said(SAYS.canStop), said(SAYS.oneDay), choices()]).toEqual([true, true, true, Object.values(CHOICE)]);
    expect([said(SAYS.thisLead), said(SAYS.stopStays), said(SAYS.falsePaper), said(SAYS.managerChecked), said(SAYS.notEndable)]).toEqual([true, true, false, false, false]);
    expect(within(questions()!).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Did you ever confirm this property yourself on the 43space website? Did you ever withdraw there? About when?",
      "If you agree, confirmations made on the website before no longer stop the letting under this record. When you want to stop, you tell our staff, and we record it at once. Do you agree?",
    ]);
    expect(said(`Say this in Vietnamese, from the call script that managers hold. Version ${OLD_CONFIRMATIONS_VERSION}.`)).toBe(true);
    // The call script in Vietnamese stays with the managers.
    expect(text()).not.toMatch(/anh\/chị|xác nhận|trang web/i);
  });

  it("accountConfirmations_managerChecked_saidBeforeTheQuestions", async () => {
    await open(withConfirmations({ ...CAN_STOP, managerChecked: true }));
    const order = screen.getByText(SAYS.managerChecked).compareDocumentPosition(questions()!);
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fillYes();
    await press(SAVE);
    expect(form().getByText("A call is not enough for a yes here. Meet the landlord.")).toBeTruthy();
    expect(sends).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(form().getByRole("radio", { name: "By phone" })));
  });

  it("accountConfirmations_everySpokenAnswer_isToldToKeepQuiet", async () => {
    const rows: [string, AccountConfirmations][] = [
      ["a yes can be stored", CAN_STOP],
      ["no yes with this evidence", { ...CAN_STOP, endable: false }],
      ["a yes holds", HOLDS],
      ["tried since, with other questions", { ...HOLDS, lastTriedInVain: "2026-12-29T03:00:00Z", questionVersion: "old-confirmations-2027-02" }],
    ];
    for (const [name, confirmations] of rows) {
      const { unmount } = await open(withConfirmations(confirmations));
      expect([name, said(SAYS.quiet)]).toEqual([name, true]);
      unmount();
    }
  });

  it("accountConfirmations_managerCheckedNotTold_saysTheSame", async () => {
    await open(withConfirmations({ ...CAN_STOP, managerChecked: undefined }));
    expect(said(SAYS.managerChecked)).toBe(true);
  });

  it("accountConfirmations_managerChecked_aRefusedCallIsNoMeeting", async () => {
    await open(withConfirmations({ ...CAN_STOP, managerChecked: true }));
    fillYes();
    await press(SAVE);
    choose("In person, with the original paper");
    expect([field("Time of the").value, form().queryByText("A call is not enough for a yes here. Meet the landlord.")]).toEqual(["", null]);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: SAVE }).disabled).toBe(true);
  });

  it("accountConfirmations_callAfter_saidBeforeTheQuestions", async () => {
    await open(withConfirmations({ ...CAN_STOP, callAfter: "2026-12-30T02:40:10Z" }));
    const words = screen.getByText("For a yes only a call or a meeting after 30/12/2026 09:40 counts, and at most 24 hours ago.");
    expect(said(SAYS.oneDay)).toBe(false);
    expect(words.compareDocumentPosition(questions()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fillYes();
    await press(SAVE);
    expect(form().getByText("The time has to be after 30/12/2026 09:40.")).toBeTruthy();
    expect(sends).not.toHaveBeenCalled();
  });

  it("accountConfirmations_notEndable_leavesNoAndDoubt", async () => {
    await open(withConfirmations({ ...CAN_STOP, endable: false }));
    expect([said(SAYS.notEndable), choices()]).toEqual([true, [CHOICE.no, CHOICE.doubt]]);
    // The script asks for the yes only where one can be stored.
    expect(questions()).toBeNull();
  });

  it("accountConfirmations_otherQuestions_offersNoForm", async () => {
    await open(withConfirmations({ ...HOLDS, questionVersion: "old-confirmations-2027-02" }));
    expect([said(SAYS.held), screen.queryByRole("form", { name: FORM })]).toEqual([true, null]);
    expect(said("The questions have changed. Load this page again before you ask them. If this stays, the page is not updated yet.")).toBe(true);
  });
});

describe("AccountConfirmationsSection: the answers so far", () => {
  it("accountConfirmations_eachAnswer_readsItsState", async () => {
    const rest = { canStop: true, endable: false, total: 60, answers: [DOUBT, NO, { ...YES, holds: false }] };
    const { unmount } = await open(withConfirmations({ ...CAN_STOP, ...rest }));
    const [doubt, no, over] = answers();
    for (const part of ["A checker had a doubt.", "Recorded 29/12/2026 11:00 by Phạm Thu Hà.", "Whose account it was: Not known", "Who sent the lead: A staff member", "A stranger answered"]) expect(doubt).toContain(part);
    expect(doubt).not.toMatch(/phone|Time of|numbers/i);
    for (const part of ["The landlord did not agree.", "By phone, 28/12/2026 09:30", "the number in the landlord's record", "Who sent the lead: I did not ask", "Wants to keep it"]) expect(no).toContain(part);
    for (const part of ["This answer no longer holds.", "Whose account it was: Somebody else's", "the lead's phone, a number on the original paper", "Who sent the lead: The landlord", "Her nephew pressed it in May"]) expect(over).toContain(part);
    expect([over.includes(SAYS.held), said("The newest 3 of 60."), said(SAYS.falsePaper)]).toEqual([false, true, false]);
    unmount();

    await open(withConfirmations(HOLDS));
    expect(answers()[0]).toContain(SAYS.held);
    expect([said(SAYS.canStop), said(SAYS.notEndable), said(SAYS.thisLead), said(SAYS.falsePaper), choices()]).toEqual([false, false, true, true, [CHOICE.no, CHOICE.doubt]]);
  });

  it("accountConfirmations_answerWithoutAForm_isStillRead", async () => {
    await open(withConfirmations({ ...HOLDS, answers: [NO] }));
    expect([answers().length, screen.queryByRole("form", { name: FORM }), said(SAYS.thisLead), said(SAYS.stopStays)]).toEqual([1, null, false, false]);
  });

  it("accountConfirmations_lastTry_beforeAndAfterTheCall_saysWhatToDo", async () => {
    const after = "An account last tried to stop on 29/12/2026 10:00, after the last call.";
    const before = "An account last tried to stop on 28/12/2026 09:00, before the last call.";
    const rows: [string, AccountConfirmations, string, boolean][] = [
      ["after the call", { ...HOLDS, endable: true, lastTriedInVain: "2026-12-29T03:00:00Z" }, after, true],
      ["before the call", { ...HOLDS, lastTriedInVain: "2026-12-28T02:00:00Z" }, before, false],
      // A doubt is no call: the instruction must not go just before somebody calls again.
      ["a doubt since", { ...CAN_STOP, answers: [DOUBT, YES], total: 2, lastTriedInVain: "2026-12-29T03:00:00Z" }, after, true],
      ["a no since", { ...CAN_STOP, answers: [{ ...NO, contactedAt: "2026-12-29T05:00:00Z" }, YES], total: 2, lastTriedInVain: "2026-12-29T03:00:00Z" }, "An account last tried to stop on 29/12/2026 10:00, before the last call.", false],
      // The newest answer can rest on an older call than the one before it.
      ["an older call stored later", { ...CAN_STOP, answers: [NO, { ...YES, contactedAt: "2026-12-29T05:00:00Z" }], total: 2, lastTriedInVain: "2026-12-29T03:00:00Z" }, "An account last tried to stop on 29/12/2026 10:00, before the last call.", false],
    ];
    for (const [name, confirmations, words, instructed] of rows) {
      const { unmount } = await open(withConfirmations(confirmations));
      expect([name, said(words), said(SAYS.tryAgain)]).toEqual([name, true, instructed]);
      unmount();
    }
  });

  it("accountConfirmations_coOwnerOrStranger_saysWhatToDo", async () => {
    const first = await open(withConfirmations(CAN_STOP));
    expect([said(SAYS.coOwnerWaits), said(SAYS.coOwnerAccepted)]).toEqual([true, false]);
    first.unmount();
    await open(withConfirmations(CAN_STOP, { accepted: true }));
    expect([said(SAYS.coOwnerWaits), said(SAYS.coOwnerAccepted)]).toEqual([false, true]);
  });
});

describe("AccountConfirmationsSection: store an answer", () => {
  it("accountConfirmations_stored_readsTheContextAgain", async () => {
    const { calls } = await open(withConfirmations(CAN_STOP));
    fillYes();
    // What stands in the form of the acceptance has nothing to do with it.
    type(within(screen.getByRole("form", { name: "Accept" })).getByLabelText(/^What you heard/), "Said the flat is hers");
    sends.mockResolvedValue(answered(block));
    reads.mockResolvedValue(answered(withConfirmations(HOLDS)));
    await press(SAVE);
    await waitFor(() => expect(reads.mock.calls).toEqual([["L1"], ["L1"]]));
    expect(sends.mock.calls).toEqual([
      [
        "L1",
        {
          proofId: "PR1",
          answer: "AGREED",
          confirmedBy: "LANDLORD",
          method: "CALL",
          contactedAt: "2026-12-30T02:30:00.000Z",
          numbersUsed: ["ORIGINAL_DOCUMENT_PHONE"],
          leadSentBy: "LANDLORD",
          questionVersion: OLD_CONFIRMATIONS_VERSION,
          basis: "Pressed it herself in May",
        },
      ],
    ]);
    expect(calls.notify).toHaveBeenLastCalledWith({ key: "accountConfirmations.stored" }, "success");
    await waitFor(() => expect(said(SAYS.held)).toBe(true));
    choose(CHOICE.no);
    expect(field("What you heard").value).toBe("");
    expect(within(screen.getByRole("form", { name: "Accept" })).getByLabelText<HTMLInputElement>(/^What you heard/).value).toBe("Said the flat is hers");
  });

  it("accountConfirmations_doubt_asksForNoCall", async () => {
    await open(withConfirmations(HOLDS));
    choose(CHOICE.doubt);
    expect([said(SAYS.doubt), form().queryByRole("radio", { name: "By phone" }), form().queryByRole("checkbox")]).toEqual([true, null, null]);
    expect(within(field("Who sent the lead")).getAllByRole("option").map((option) => option.textContent)).toEqual(["Choose who", "A staff member", "I did not ask"]);
    expect(screen.getByText("Still needed: whose account it was, who sent the lead, what you heard.")).toBeTruthy();
    type(field("Whose account it was"), "NOT_KNOWN");
    type(field("Who sent the lead"), "NOT_ASKED");
    type(field("What you heard"), "A co-owner wrote on 29/12");
    sends.mockResolvedValue(answered(block));
    await press(SAVE);
    await waitFor(() => expect(sends).toHaveBeenCalledTimes(1));
    expect(Object.keys(sends.mock.calls[0][1]).sort()).toEqual(["answer", "basis", "confirmedBy", "leadSentBy", "proofId", "questionVersion"]);
  });

  it("accountConfirmations_no_takesAnyNumberAndNotAsked", async () => {
    await open(withConfirmations(CAN_STOP, { leadPhoneUsable: false, leadPhoneReason: "STAFF_PHONE" }));
    choose(CHOICE.no);
    choose("By phone");
    const lead = form().getByRole<HTMLInputElement>("checkbox", { name: "The lead's phone" });
    fireEvent.click(lead);
    expect([lead.disabled, lead.checked]).toEqual([false, true]);
    expect(within(field("Who sent the lead")).getByRole("option", { name: "I did not ask" })).toBeTruthy();
    // For a yes that phone does not count, and nobody can have left the sender out.
    choose(CHOICE.yes);
    expect([lead.disabled, lead.checked, within(field("Who sent the lead")).queryByRole("option", { name: "I did not ask" })]).toEqual([true, false, null]);
  });

  it("accountConfirmations_timeBeforeTheMethod_isNamedForBoth", async () => {
    await open(withConfirmations(CAN_STOP));
    choose(CHOICE.yes);
    const label = () => form().getByLabelText(/^Time of the/).closest("div")?.querySelector("label")?.textContent;
    expect(label()).toMatch(/^Time of the call or the meeting/);
    // The acceptance has the same fields.
    expect(within(screen.getByRole("form", { name: "Accept" })).getByLabelText(/^Time of the call or the meeting/)).toBeTruthy();
    choose("By phone");
    expect(label()).toMatch(/^Time of the call(?! or)/);
    choose("In person, with the original paper");
    expect(label()).toMatch(/^Time of the meeting/);
  });

  it("accountConfirmations_recordWithoutANumber_offersNone", async () => {
    await open(withConfirmations(CAN_STOP, { storedPhone: null }));
    choose(CHOICE.no);
    choose("By phone");
    expect(form().getAllByRole("checkbox").map((box) => box.closest("label")?.textContent)).toEqual(["The lead's phone", "A number I read on the original paper"]);
  });

  it("accountConfirmations_reason_asksForNoName", async () => {
    await open(withConfirmations(CAN_STOP));
    for (const answer of Object.values(CHOICE)) {
      choose(answer);
      expect(form().getByText("When you mention somebody, say what kind of person it was. No name, no phone, no identity number.")).toBeTruthy();
    }
  });

  it("accountConfirmations_acceptedMeanwhileByMe_keepsTheTypedAnswer", async () => {
    await open(withConfirmations(CAN_STOP));
    fillYes();
    vi.mocked(acceptPaper).mockResolvedValue(answered(block));
    await accept();
    await waitFor(() => expect(acceptPaper).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(drawn()).toBe(false));
    // The first acceptance marks the landlord's record as checked, so the numbers are asked for again.
    reads.mockResolvedValue(answered(withConfirmations(CAN_STOP, { accepted: true, landlordVersion: 3 })));
    await press("Read the evidence");
    await waitFor(() => expect(drawn()).toBe(true));
    expect([field("What you heard").value, field("Time of the call").value, field("Who sent the lead").value]).toEqual(["Pressed it herself in May", "2026-12-30T09:30", "LANDLORD"]);
    expect(screen.getByText("Still needed: a number that no staff member filled in.")).toBeTruthy();
  });

  it("accountConfirmations_afterADecision_theTypedAnswerDoesNotOutliveThePage", async () => {
    const readAgain = async () => {
      reads.mockResolvedValue(answered(withConfirmations(CAN_STOP, { accepted: true })));
      await press("Read the evidence");
      await waitFor(() => expect(drawn()).toBe(true));
    };
    const ways: [string, () => Promise<void>][] = [
      ["another site", async () => hidePage()],
      ["inside the app", async () => {
        await leaveOrReturn();
        await leaveOrReturn();
      }],
      ["nothing left to read", async () => {
        reads.mockResolvedValue(refused(409, "INTAKE_STATE"));
        await press("Read the evidence");
      }],
      ["no right any more", async () => {
        reads.mockResolvedValue(refused(403, "OWNER_CHECK_NOT_ALLOWED"));
        await press("Read the evidence");
      }],
    ];
    for (const [way, leave] of ways) {
      const { unmount } = await open(withConfirmations(CAN_STOP));
      fillYes();
      vi.mocked(acceptPaper).mockResolvedValue(answered(block));
      await accept();
      await waitFor(() => expect([way, drawn()]).toEqual([way, false]));
      await leave();
      await readAgain();
      expect([way, form().getByRole<HTMLInputElement>("radio", { name: CHOICE.yes }).checked]).toEqual([way, false]);
      choose(CHOICE.yes);
      expect([way, field("What you heard").value]).toEqual([way, ""]);
      unmount();
    }
    // Left while the command runs: its late answer brings nothing back.
    await open(withConfirmations(CAN_STOP));
    fillYes();
    let finish: (result: ApiResult<IntakeBlock>) => void = () => undefined;
    vi.mocked(acceptPaper).mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await accept();
    hidePage();
    await act(async () => finish(answered(block)));
    await readAgain();
    choose(CHOICE.yes);
    expect(field("What you heard").value).toBe("");
  });

  it("accountConfirmations_evidenceRefused_keepsNothing", async () => {
    // Nobody is ever shown refused evidence again, so what was typed beside it has no form left.
    await open(withConfirmations(CAN_STOP));
    fillYes();
    const refuses = within(screen.getByRole("form", { name: "Refuse" }));
    const reason = refuses.getAllByRole("combobox")[0] as HTMLSelectElement;
    type(reason, "OTHER_PERSON");
    for (const select of refuses.getAllByRole<HTMLSelectElement>("combobox").slice(1)) type(select, "LANDLORD");
    type(refuses.getAllByRole("textbox").at(-1)!, "Not the owner");
    vi.mocked(refusePaper).mockResolvedValue(answered(block));
    await press("Refuse the evidence");
    await waitFor(() => expect(refusePaper).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(drawn()).toBe(false));
    await press("Read the evidence");
    await waitFor(() => expect(drawn()).toBe(true));
    choose(CHOICE.yes);
    expect(field("What you heard").value).toBe("");
  });

  it("accountConfirmations_otherEvidenceAfterARefusal_startsAnew", async () => {
    const { calls } = await open(withConfirmations(CAN_STOP));
    fillYes();
    sends.mockResolvedValue(refused(400, "PAPER_CHECK_INCOMPLETE", "contactedAt"));
    reads.mockResolvedValue(answered(withConfirmations(CAN_STOP, { proofId: "PR2" })));
    await press(SAVE);
    await waitFor(() => expect(calls.notify.mock.lastCall?.[0]?.key).toBe("paperCheck.notStored"));
    expect(form().queryByRole("alert")).toBeNull();
    choose(CHOICE.yes);
    expect([field("What you heard").value, text().includes("The time has to be")]).toEqual(["", false]);
  });

  it("accountConfirmations_noConnection_isSaidOnce", async () => {
    const { calls } = await open(withConfirmations(CAN_STOP));
    fillYes();
    sends.mockResolvedValue({ ok: false, kind: "network" });
    reads.mockResolvedValue({ ok: false, kind: "network" });
    await press(SAVE);
    await waitFor(() => expect(calls.notify.mock.lastCall?.[0]?.key).toBe("accountConfirmations.failed.unsure"));
    await waitFor(() => expect(reads).toHaveBeenCalledTimes(2));
    expect(screen.queryAllByRole("alert")).toEqual([]);
  });

  it("accountConfirmations_refusedNumberOrMethod_readsWhyAgain", async () => {
    for (const name of ["numbersUsed", "method"]) {
      reads.mockClear();
      const { unmount } = await open(withConfirmations(CAN_STOP));
      fillYes();
      sends.mockResolvedValue(refused(400, "PAPER_CHECK_INCOMPLETE", name));
      await press(SAVE);
      await waitFor(() => expect([name, reads.mock.calls.length]).toEqual([name, 2]));
      unmount();
    }
  });

  it("accountConfirmations_leadPhoneNotKnown_saysSo", async () => {
    await open(withConfirmations(CAN_STOP, { leadPhoneUsable: false, leadPhoneReason: "NO_ANSWER" }));
    choose(CHOICE.yes);
    choose("By phone");
    type(field("Who sent the lead"), "LANDLORD");
    expect(form().getByText("Nothing is known about the lead's phone right now, so it does not count.")).toBeTruthy();
  });

  it("accountConfirmations_refusals_keepTheReason", async () => {
    const rows: [string, ApiResult<IntakeBlock>, string, number][] = [
      ["INTAKE_STATE", refused(409, "INTAKE_STATE"), "accountConfirmations.failed.state", 2],
      ["OWNER_PATH_CLOSED", refused(409, "OWNER_PATH_CLOSED"), "accountConfirmations.failed.path", 2],
      ["CONCURRENT_MODIFICATION", refused(409, "CONCURRENT_MODIFICATION"), "accountConfirmations.failed.changed", 2],
      ["lost", { ok: false, kind: "network" }, "accountConfirmations.failed.unsure", 2],
      ["not allowed", refused(403, "OWNER_CHECK_NOT_ALLOWED"), "accountConfirmations.failed.notAllowed", 2],
      ["part in the other side", refused(403, "CASE_NOT_ALLOWED"), "paperCheck.cancelNotAllowed", 2],
    ];
    for (const [name, answer, key, looks] of rows) {
      reads.mockClear();
      const { calls, unmount } = await open(withConfirmations(CAN_STOP));
      fillYes();
      sends.mockResolvedValue(answer);
      await press(SAVE);
      await waitFor(() => expect([name, calls.notify.mock.lastCall?.[0]?.key]).toEqual([name, key]));
      expect([name, reads.mock.calls.length, field("What you heard").value]).toEqual([name, looks, "Pressed it herself in May"]);
      unmount();
    }
  });

  it("accountConfirmations_refusedYesNotOfferedAnyMore_keepsTheReason", async () => {
    await open(withConfirmations(CAN_STOP));
    fillYes();
    sends.mockResolvedValue(refused(409, "INTAKE_STATE"));
    reads.mockResolvedValue(answered(withConfirmations({ ...CAN_STOP, endable: false })));
    await press(SAVE);
    await waitFor(() => expect(choices()).toEqual([CHOICE.no, CHOICE.doubt]));
    expect(screen.queryByRole<HTMLButtonElement>("button", { name: SAVE })?.disabled).toBe(true);
    choose(CHOICE.no);
    expect(field("What you heard").value).toBe("Pressed it herself in May");
  });

  it("accountConfirmations_fieldsRefused_eachHasItsWords", async () => {
    const callAfter = "2026-12-30T01:00:00Z";
    await open(withConfirmations({ ...CAN_STOP, callAfter }));
    fillYes();
    sends.mockResolvedValue(refused(400, "PAPER_CHECK_INCOMPLETE", "method", "contactedAt", "numbersUsed"));
    await press(SAVE);
    await waitFor(() => expect(form().queryByText("A call is not enough for a yes here. Meet the landlord.")).not.toBeNull());
    expect(form().getByText("The time has to be after 30/12/2026 08:00, at most 24 hours ago and not in the future.")).toBeTruthy();
    expect(form().getByText("A yes needs a number that no staff member filled in.")).toBeTruthy();
    expect(form().queryByRole("alert")).toBeNull();

    // `callAfter` is about a yes alone.
    choose(CHOICE.no);
    sends.mockResolvedValue(refused(400, "PAPER_CHECK_INCOMPLETE", "contactedAt"));
    await press(SAVE);
    await waitFor(() => expect(form().queryByText("The time has to be at most 24 hours ago and not in the future.")).not.toBeNull());

    sends.mockResolvedValue(refused(400, "VALIDATION_FAILED", "basis"));
    await press(SAVE);
    await waitFor(() => expect(form().queryByText("This can't be saved. Leave out phone and identity numbers.")).not.toBeNull());
  });

  it("accountConfirmations_refusedWords_goWithAnotherAnswer", async () => {
    await open(withConfirmations(CAN_STOP));
    fillYes();
    sends.mockResolvedValue(refused(400, "PAPER_CHECK_INCOMPLETE", "method"));
    await press(SAVE);
    await waitFor(() => expect(form().queryByText("A call is not enough for a yes here. Meet the landlord.")).not.toBeNull());
    choose(CHOICE.no);
    expect(form().queryByText("A call is not enough for a yes here. Meet the landlord.")).toBeNull();
  });

  it("accountConfirmations_nothingKnownOfTheLeadPhone_saysWhatServes", async () => {
    await open(withConfirmations(CAN_STOP));
    fillYes();
    sends.mockResolvedValue(refused(400, "PAPER_CHECK_INCOMPLETE"));
    await press(SAVE);
    expect((await form().findByRole("alert")).textContent).toContain(
      "Nothing is known about the lead's phone right now, so a yes can't rest on it. Use another number, meet the landlord, or try again later.",
    );
    expect(field("What you heard").value).toBe("Pressed it herself in May");
  });

  it("accountConfirmations_questionsChangedMeanwhile_readsAgain", async () => {
    await open(withConfirmations(CAN_STOP));
    fillYes();
    sends.mockResolvedValue(refused(400, "VALIDATION_FAILED", "questionVersion"));
    reads.mockResolvedValue(answered(withConfirmations({ ...CAN_STOP, questionVersion: "old-confirmations-2027-02" })));
    await press(SAVE);
    await waitFor(() => expect(said("The questions have changed. Load this page again before you ask them. If this stays, the page is not updated yet.")).toBe(true));
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it("accountConfirmations_evidenceGone_forgetsAndSaysSo", async () => {
    const { calls } = await open(withConfirmations(CAN_STOP));
    fillYes();
    sends.mockResolvedValue(refused(404, "OWNER_LEAD_NOT_FOUND"));
    await press(SAVE);
    await waitFor(() => expect(calls.notify.mock.lastCall?.[0]?.key).toBe("accountConfirmations.failed.gone"));
    expect([text().includes("Bình"), calls.reload.mock.calls.length, calls.leave.mock.calls.length, reads.mock.calls.length]).toEqual([false, 1, 0, 1]);
  });
});
