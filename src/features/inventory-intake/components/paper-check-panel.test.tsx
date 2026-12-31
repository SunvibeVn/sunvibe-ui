import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { IntakeViewer } from "../lib/intake-viewer";
import { SCRIPT_VERSION } from "../lib/paper-check-form";
import type { IntakeBlock, PaperCheckContext } from "../types";

vi.mock("../services/landlord-api", () => ({
  getPaperCheckContext: vi.fn(),
  acceptPaper: vi.fn(),
  refusePaper: vi.fn(),
  cancelPaperAcceptance: vi.fn(),
  answerOldConfirmations: vi.fn(),
}));

import { acceptPaper, cancelPaperAcceptance, getPaperCheckContext, refusePaper } from "../services/landlord-api";

import { answered, hidePage, KeptRoute, leaveOrReturn, press, refused, renderStep, type } from "./intake-page.test-support";
import { PaperCheckPanel } from "./paper-check-panel";

const CHECKER: IntakeViewer = { assignee: false, manager: true, checker: true };
const block: IntakeBlock = { status: "AWAITING_OWNER", version: 4, gate: { ready: true }, ownerPath: "PAPER", paperOwner: { state: "CHECK_REQUIRED" } };
const CONTEXT: PaperCheckContext = {
  proofId: "PR1",
  version: 4,
  landlordVersion: 2,
  questionVersion: SCRIPT_VERSION,
  accepted: false,
  onCurrentIntake: true,
  gateReady: true,
  recheckDue: false,
  stopped: false,
  countingRefusalUsed: false,
  storedPhoneNotAccepted: false,
  documentType: "SALE_CONTRACT",
  documentDate: "2019-05-20",
  fileReference: "HS-2026-00012",
  recordedAt: "2026-12-25T02:00:00Z",
  typedName: "Trần Thị Bình",
  typedPhone: "+84905123456",
  storedName: "Trần T. Bình",
  storedPhone: "+84905123456",
  nameDiffers: true,
  phoneDiffers: false,
  pendingName: null,
  pendingPhone: null,
  nameAfterCheck: "Trần T. Bình",
  sameAsLeadPhone: false,
  leadPhoneUsable: true,
  leadPhoneReason: null,
  signals: { recorderRefusals: 2 },
  refusals: [],
};
const READ = "Read the evidence";
const ACCEPT = "Accept the evidence";
const REFUSE = "Refuse the evidence";
const TICKS = {
  lead: "The lead's phone",
  record: "The number in the landlord's record: +84905123456",
  original: "A number I read on the original paper",
  name: "The name on the paper is Trần T. Bình",
};

const box = (name: string) => screen.getByRole<HTMLInputElement>("checkbox", { name });
const button = (name: string) => screen.queryByRole<HTMLButtonElement>("button", { name });
const form = (name: string) => within(screen.getByRole("form", { name }));
const field = (formName: string, label: string) => form(formName).getByLabelText<HTMLInputElement>(new RegExp(`^${label}`));
const missing = () => screen.queryByText(/^Still needed/)?.textContent;
const kept = () => [field("Accept", "What you heard").value, field("Accept", "Time of the call").value, field("Accept", "Who sent the lead").value];

async function open(context: PaperCheckContext = CONTEXT, change: { block?: IntakeBlock; viewer?: IntakeViewer } = {}) {
  vi.mocked(getPaperCheckContext).mockResolvedValue(answered(context));
  const view = renderStep(<PaperCheckPanel />, { block, viewer: CHECKER, ...change });
  await press(READ);
  await screen.findByRole("heading", { name: "The evidence" });
  return view;
}
/** A whole call to a landlord who sent the lead. */
function fillCall(): void {
  fireEvent.click(screen.getByRole("radio", { name: "By phone" }));
  type(field("Accept", "Time of the call"), "2026-12-26T09:05");
  type(field("Accept", "Who sent the lead"), "LANDLORD");
  for (const name of [TICKS.lead, TICKS.record, TICKS.name]) fireEvent.click(box(name));
  type(field("Accept", "What you heard"), "Said the flat is hers");
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T03:00:00Z") });
  for (const call of [getPaperCheckContext, acceptPaper, refusePaper, cancelPaperAcceptance]) vi.mocked(call).mockReset();
  return () => vi.useRealTimers();
});

describe("PaperCheckPanel: who and when (paper owner 5.2, P7-D5, P7-D6)", () => {
  it("paperCheckPanel_saleLeaderAssigneeOrAccountRow_isNotThere", () => {
    const cases: [IntakeBlock, IntakeViewer][] = [
      [block, { assignee: false, manager: true, checker: false }],
      [block, { assignee: true, manager: true, checker: true }],
      [{ ...block, ownerPath: "ACCOUNT" }, CHECKER],
      [{ ...block, ownerPath: null }, CHECKER],
      [{ ...block, ownerPath: undefined }, CHECKER],
    ];
    for (const [row, viewer] of cases) {
      const { container, unmount } = renderStep(<PaperCheckPanel />, { block: row, viewer });
      expect(container.textContent).toBe("");
      unmount();
    }
  });

  it("paperCheckPanel_opened_readsNothingByItself", async () => {
    const { read } = renderStep(<PaperCheckPanel />, { block, viewer: CHECKER });
    read({ block: { ...block, version: 5 }, viewer: CHECKER });
    await act(async () => undefined);
    expect(getPaperCheckContext).not.toHaveBeenCalled();
    expect(screen.getByText("For a manager who had no part in this lead or its landlord. Each look is logged.")).toBeTruthy();
  });

  it("paperCheckPanel_notAllowed_saysWhyAndShowsNothing", async () => {
    vi.mocked(getPaperCheckContext).mockResolvedValue(refused(403, "OWNER_CHECK_NOT_ALLOWED"));
    renderStep(<PaperCheckPanel />, { block, viewer: CHECKER });
    await press(READ);
    expect((await screen.findByRole("alert")).textContent).toContain("You can't check this evidence");
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("paperCheckPanel_rightLost_takesTheEvidenceAway", async () => {
    for (const code of ["OWNER_CHECK_NOT_ALLOWED", "FORBIDDEN"]) {
      const { unmount } = await open();
      vi.mocked(getPaperCheckContext).mockResolvedValue(refused(403, code));
      await press("Read the evidence again");
      await screen.findByRole("alert");
      expect([code, document.body.textContent?.includes("Bình"), screen.queryByRole("form")]).toEqual([code, false, null]);
      unmount();
    }
  });

  it("paperCheckPanel_failedReadAgain_keepsTheEvidence", async () => {
    await open();
    vi.mocked(getPaperCheckContext).mockResolvedValue({ ok: false, kind: "network" });
    await press("Read the evidence again");
    expect((await screen.findByRole("alert")).textContent).toContain("Something went wrong");
    expect(document.body.textContent).toContain("Bình");
  });

  it("paperCheckPanel_nothingToCheck_saysSo", async () => {
    vi.mocked(getPaperCheckContext).mockResolvedValue(refused(409, "INTAKE_STATE"));
    renderStep(<PaperCheckPanel />, { block, viewer: CHECKER });
    const region = screen.queryByRole("status");
    await press(READ);
    // Said by the region that was there before: a screen reader hears only what changes in it.
    expect((await screen.findByText("There is no evidence to check on this lead.")).textContent).toBe(region?.textContent);
    expect([screen.queryByRole("alert"), screen.queryByRole("form")]).toEqual([null, null]);
  });
});

describe("PaperCheckPanel: what the checker reads (paper owner 7.2)", () => {
  it("paperCheckPanel_read_showsTypedBesideStoredSignalsAndRefusals", async () => {
    await open({
      ...CONTEXT,
      pendingPhone: "+84905000111",
      refusals: [
        { checkedAt: "2026-12-20T02:00:00Z", reason: "DOCUMENT_MISSING", leadSentBy: "STAFF", basis: "Folder was empty" },
        { checkedAt: "2026-11-02T02:00:00Z", reason: null, leadSentBy: null, basis: "Wrong account" },
      ],
    });
    const cells = screen.getAllByRole("row").map((row) => [...row.children].map((cell) => cell.textContent));
    expect(cells).toEqual([
      ["", "Typed by the Sale", "In the landlord's record"],
      ["NameDiffers", "Trần Thị Bình", "Trần T. Bình"],
      ["Phone", "+84905123456", "+84905123456"],
    ]);
    const text = document.body.textContent ?? "";
    for (const part of ["Sale contract", "20/05/2019", "HS-2026-00012", "25/12/2026 09:00", "+84905000111"]) expect(text).toContain(part);
    expect(screen.getByText("Refusals of what this Sale recorded").nextElementSibling?.textContent).toBe("2");
    const refusals = within(screen.getByRole("list", { name: "Earlier refusals on this lead" })).getAllByRole("listitem").map((item) => item.textContent);
    expect(refusals[0]).toContain("The paper is not in the file");
    expect(refusals[0]).toContain("A staff member");
    expect(refusals[0]).toContain("Folder was empty");
    expect(refusals[1]).toContain("Refusal of an account's confirmation");
    expect(vi.mocked(getPaperCheckContext).mock.calls).toEqual([["L1"]]);
  });

  it("paperCheckPanel_script_sixQuestionsAndItsVersion", async () => {
    await open();
    expect(within(screen.getByRole("list", { name: "Ask the landlord:" })).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "What is your full name?",
      "Is the number in our record yours?",
      "Are you the only person named on the paper now?",
      "Is it this property, and are these the parts we take?",
      "Do you agree that 43space keeps this record?",
      "Who sent us this property?",
    ]);
    expect(screen.getByText(`Say this in Vietnamese, from the call script that managers hold. Version ${SCRIPT_VERSION}.`)).toBeTruthy();
    // In a new tab: leaving this page forgets the evidence and all that was typed.
    const link = screen.getByRole("link", { name: "Open the lead for its phone (new tab)" });
    expect([link.getAttribute("href"), link.getAttribute("target")]).toEqual(["/workspace/owner-leads/L1", "_blank"]);
    expect(screen.getByText("Tell the landlord how to withdraw.")).toBeTruthy();
  });

  it("paperCheckPanel_obstacle_saysWhyAndHidesTheQuestions", async () => {
    for (const change of [{ stopped: true }, { storedPhoneNotAccepted: true }] as const) {
      const { unmount } = await open({ ...CONTEXT, ...change });
      expect(screen.getByText(/Don't call\. Refuse it with "Out of scope"/)).toBeTruthy();
      expect([screen.queryByRole("list", { name: "Ask the landlord:" }), button(ACCEPT)]).toEqual([null, null]);
      expect(button(REFUSE)).toBeTruthy();
      unmount();
    }
  });

  it("paperCheckPanel_otherScriptVersion_asksToReloadThePage", async () => {
    await open({ ...CONTEXT, questionVersion: "landlord-check-2027-03" });
    expect(screen.getByText("The questions have changed. Load this page again before you call. If this stays, the page is not updated yet: the evidence waits.")).toBeTruthy();
    expect(button(ACCEPT)).toBeNull();
  });
});

describe("PaperCheckPanel: accept (paper owner 4.4)", () => {
  it("paperCheckPanel_accept_staysOffUntilEveryPartIsGiven", async () => {
    await open();
    const seen: (string | undefined)[] = [missing()];
    const step = (change: () => void) => {
      change();
      seen.push(missing());
      expect(button(ACCEPT)?.disabled).toBe(missing() !== undefined);
    };
    expect(button(ACCEPT)?.disabled).toBe(true);
    const needed = document.getElementById(button(ACCEPT)?.getAttribute("aria-describedby") ?? "");
    expect([needed?.textContent, needed?.getAttribute("role")]).toEqual([missing(), "status"]);
    // Every part but the method's own fields is marked as needed.
    for (const words of ["How you spoke", "The name on the paper is Trần T. Bình"]) expect(screen.getByText(words).parentElement?.textContent).toContain("*");
    step(() => fireEvent.click(screen.getByRole("radio", { name: "By phone" })));
    step(() => type(field("Accept", "Time of the call"), "2026-12-26T09:05"));
    step(() => type(field("Accept", "Who sent the lead"), "LANDLORD"));
    step(() => fireEvent.click(box(TICKS.lead)));
    step(() => fireEvent.click(box(TICKS.record)));
    step(() => fireEvent.click(box(TICKS.name)));
    step(() => type(field("Accept", "What you heard"), "Said the flat is hers"));
    expect(seen).toEqual([
      "Still needed: how you spoke, the time, who sent the lead, the name on the paper, what you heard.",
      "Still needed: the time, who sent the lead, a number that no staff member filled in, the number in the landlord's record, the name on the paper, what you heard.",
      "Still needed: who sent the lead, a number that no staff member filled in, the number in the landlord's record, the name on the paper, what you heard.",
      "Still needed: a number that no staff member filled in, the number in the landlord's record, the name on the paper, what you heard.",
      "Still needed: the number in the landlord's record, the name on the paper, what you heard.",
      "Still needed: the name on the paper, what you heard.",
      "Still needed: what you heard.",
      undefined,
    ]);
    // A meeting asks for no number, and names its own time.
    fireEvent.click(box(TICKS.record));
    expect(missing()).toBe("Still needed: the number in the landlord's record.");
    fireEvent.click(screen.getByRole("radio", { name: "In person, with the original paper" }));
    expect([missing(), screen.queryByRole("checkbox", { name: TICKS.record }), field("Accept", "Time of the meeting").value]).toEqual([undefined, null, "2026-12-26T09:05"]);
  });

  it("paperCheckPanel_accept_sendsWhatWasStated", async () => {
    const after: IntakeBlock = { ...block, status: "OWNER_CONFIRMED", version: 5, paperOwner: { state: "CHECKED" } };
    vi.mocked(acceptPaper).mockResolvedValue(answered(after));
    const { calls } = await open();
    fillCall();
    await press(ACCEPT);
    await waitFor(() => expect(calls.apply).toHaveBeenCalledWith(after));
    expect(vi.mocked(acceptPaper).mock.calls).toEqual([
      [
        "L1",
        {
          proofId: "PR1",
          expectedVersion: 4,
          landlordVersion: 2,
          questionVersion: SCRIPT_VERSION,
          method: "CALL",
          contactedAt: "2026-12-26T02:05:00.000Z",
          leadSentBy: "LANDLORD",
          numbersUsed: ["LEAD_PHONE", "LANDLORD_PHONE"],
          nameMatchesPaper: true,
          basis: "Said the flat is hers",
        },
      ],
    ]);
    expect(calls.notify).toHaveBeenLastCalledWith({ key: "paperCheck.accepted" }, "success");
    // Nothing of the landlord stays behind a decision.
    expect(document.body.textContent).not.toContain("Bình");
    expect(button(READ)).toBeTruthy();
  });

  it("paperCheckPanel_noStop_asksNoQuestionAboutAdvertising", async () => {
    // Without the fields, and as the server sends them when nothing ever stopped.
    const nothingStopped: Partial<PaperCheckContext> = {
      earliestContactAfter: null,
      latestStopOnAnyHome: null,
      accountWithdrawnAt: null,
      withdrawals: { newest: [], total: 0 },
      landlordStoppedBefore: false,
      returnAfterWithdrawal: { ownHome: false, stoppedPropertyCodes: [] },
      otherEvidence: [],
    };
    for (const change of [{}, nothingStopped]) {
      vi.mocked(acceptPaper).mockReset().mockResolvedValue(answered({ ...block, version: 5, paperOwner: { state: "CHECKED" } }));
      const { unmount } = await open({ ...CONTEXT, ...change });
      expect(missing()).toBe("Still needed: how you spoke, the time, who sent the lead, the name on the paper, what you heard.");
      expect(within(screen.getByRole("list", { name: "Ask the landlord:" })).getAllByRole("listitem")).toHaveLength(6);
      expect([screen.getAllByRole("radio").length, form("Accept").getAllByRole("combobox").length]).toEqual([2, 1]);
      expect(document.body.textContent).not.toMatch(/advertis|stopped|counts there|\bwithdrew\b|other evidence/i);
      fillCall();
      expect(missing()).toBeUndefined();
      await press(ACCEPT);
      await waitFor(() => expect(acceptPaper).toHaveBeenCalledTimes(1));
      expect(Object.keys(vi.mocked(acceptPaper).mock.calls[0][1])).toEqual([
        "proofId",
        "expectedVersion",
        "landlordVersion",
        "questionVersion",
        "method",
        "contactedAt",
        "leadSentBy",
        "numbersUsed",
        "nameMatchesPaper",
        "basis",
      ]);
      unmount();
    }
  });

  it("paperCheckPanel_staffSentTheLead_leadPhoneCannotBeTicked", async () => {
    await open();
    fireEvent.click(screen.getByRole("radio", { name: "By phone" }));
    expect([box(TICKS.lead).disabled, screen.queryByText("The lead's phone counts only when the landlord sent the lead.") !== null]).toEqual([true, true]);
    type(field("Accept", "Who sent the lead"), "LANDLORD");
    fireEvent.click(box(TICKS.lead));
    expect([box(TICKS.lead).disabled, box(TICKS.lead).checked]).toEqual([false, true]);
    type(field("Accept", "Who sent the lead"), "STAFF");
    expect([box(TICKS.lead).disabled, box(TICKS.lead).checked]).toEqual([true, false]);
  });

  it("paperCheckPanel_leadPhoneNeverCounts_saysWhy", async () => {
    const reasons = {
      STAFF_PHONE: "The lead's phone belongs to staff, so it does not count.",
      STAFF_SENT_LEAD: "An earlier check heard that staff sent this lead, so its phone does not count.",
      DROPPED: "The lead's phone no longer belongs to this landlord, so it does not count.",
    } as const;
    for (const [leadPhoneReason, words] of Object.entries(reasons) as [keyof typeof reasons, string][]) {
      const { unmount } = await open({ ...CONTEXT, leadPhoneUsable: false, leadPhoneReason });
      fireEvent.click(screen.getByRole("radio", { name: "By phone" }));
      type(field("Accept", "Who sent the lead"), "LANDLORD");
      expect([box(TICKS.lead).disabled, screen.queryByText(words) !== null]).toEqual([true, true]);
      unmount();
    }
  });

  it("paperCheckPanel_oneNumberForBoth_oneCallIsEnough", async () => {
    await open({ ...CONTEXT, sameAsLeadPhone: true });
    fireEvent.click(screen.getByRole("radio", { name: "By phone" }));
    const oneCall = () => screen.queryByText("The lead's phone is the number in the landlord's record, so one call serves both.") !== null;
    // Only while the lead's phone counts.
    expect(oneCall()).toBe(false);
    type(field("Accept", "Who sent the lead"), "LANDLORD");
    expect(oneCall()).toBe(true);
    fireEvent.click(box(TICKS.lead));
    expect(missing()).toBe("Still needed: the time, the name on the paper, what you heard.");
  });

  it("paperCheckPanel_nameTick_saysWhatAWrongStoredNameMeans", async () => {
    const names: [Partial<PaperCheckContext>, string][] = [
      [
        { typedName: "Bình", storedName: "Trần T. Bình", nameDiffers: true, nameAfterCheck: "Trần T. Bình" },
        "Right person, but this name is wrong? Record nothing: the evidence waits until a manager has corrected the name in the landlord's record.",
      ],
      [
        { typedName: "Trần T. Bình", storedName: "Bình", nameDiffers: true, nameAfterCheck: "Trần T. Bình" },
        'Right person, but this name is wrong? Refuse the evidence with "The paper does not match".',
      ],
      [
        { typedName: "Trần T. Bình", storedName: "Bình", nameDiffers: true, nameAfterCheck: "Trần T. Bình", countingRefusalUsed: true },
        "Right person, but this name is wrong? Record nothing, and leave the refusal to another checker.",
      ],
      [
        { typedName: "Trần T. Bình", storedName: "Trần T. Bình", nameDiffers: false, nameAfterCheck: "Trần T. Bình" },
        "Right person, but this name is wrong? If the landlord had evidence accepted before, record nothing: the evidence waits until a manager has corrected the name. For a new landlord, refuse it.",
      ],
    ];
    for (const [change, words] of names) {
      const { unmount } = await open({ ...CONTEXT, ...change });
      expect(document.getElementById(box(TICKS.name).getAttribute("aria-describedby") ?? "")?.textContent).toBe(words);
      unmount();
    }
  });

  it("paperCheckPanel_timeInTheFuture_isRefusedAtItsField", async () => {
    await open();
    fillCall();
    type(field("Accept", "Time of the call"), "2026-12-26T10:30");
    await press(ACCEPT);
    expect(await screen.findByText("The time can't be in the future.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(field("Accept", "Time of the call")));
    expect(acceptPaper).not.toHaveBeenCalled();
    // The form action must not reset what stands on screen.
    expect([box(TICKS.lead).checked, box(TICKS.record).checked, box(TICKS.name).checked, field("Accept", "Who sent the lead").value]).toEqual([true, true, true, "LANDLORD"]);
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "By phone" }).checked).toBe(true);
  });

  it("paperCheckPanel_timeRefusedByTheServer_saysWhy", async () => {
    // The clock of this computer runs ahead of the server's; an unreadable time is another matter.
    for (const [code, words] of [["PAPER_CHECK_INCOMPLETE", "The time can't be in the future."], ["VALIDATION_ERROR", "Enter a date and a time."]]) {
      vi.mocked(acceptPaper).mockResolvedValue(refused(400, code, "contactedAt"));
      const { unmount } = await open();
      fillCall();
      await press(ACCEPT);
      expect(await screen.findByText(words)).toBeTruthy();
      unmount();
    }
  });

  it("paperCheckPanel_notes_areNotSentToASpellChecker", async () => {
    const { unmount } = await open();
    expect([field("Accept", "What you heard"), field("Refuse", "What you found")].map((note) => note.getAttribute("spellcheck"))).toEqual(["false", "false"]);
    unmount();
    await open({ ...CONTEXT, accepted: true });
    expect(field("Cancel the acceptance", "Why it was wrong").getAttribute("spellcheck")).toBe("false");
  });

  it("paperCheckPanel_basisRefusedByTheServer_standsAtItsField", async () => {
    vi.mocked(acceptPaper).mockResolvedValue(refused(400, "VALIDATION_ERROR", "basis"));
    const { calls } = await open();
    fillCall();
    await press(ACCEPT);
    expect(await screen.findByText("This can't be saved. Leave out phone and identity numbers.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(field("Accept", "What you heard")));
    expect(field("Accept", "What you heard").value).toBe("Said the flat is hers");
    expect(calls.reload).not.toHaveBeenCalled();
  });

  it("paperCheckPanel_numbersRefusedByTheServer_standAtTheirGroup", async () => {
    vi.mocked(acceptPaper).mockResolvedValue(refused(400, "PAPER_CHECK_INCOMPLETE", "numbersUsed"));
    await open();
    fillCall();
    await press(ACCEPT);
    expect(await screen.findByText("These numbers are not enough.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(box(TICKS.lead)));
  });

  it("paperCheckPanel_nothingKnownOfTheLeadPhone_saysToTryLater", async () => {
    vi.mocked(acceptPaper).mockResolvedValue(refused(400, "PAPER_CHECK_INCOMPLETE"));
    await open();
    fillCall();
    await press(ACCEPT);
    expect((await screen.findByRole("alert")).textContent).toContain("Nothing is known about the lead's phone right now");
    expect(field("Accept", "What you heard").value).toBe("Said the flat is hers");
  });
});

describe("PaperCheckPanel: after a withdrawal (BR-26 (e), PL-31)", () => {
  const ASK = "Do you still want this property advertised?";
  const WANTED = "Does the landlord still want this property advertised?";
  const WHICH = "Is this paper for one of these stopped properties?";
  const STOP = "2026-12-26T02:10:30Z";
  const own: Partial<PaperCheckContext> = { earliestContactAfter: STOP, returnAfterWithdrawal: { ownHome: true, stoppedPropertyCodes: [] } };
  const homes: Partial<PaperCheckContext> = { returnAfterWithdrawal: { ownHome: false, stoppedPropertyCodes: ["SV-1", "SV-2"] } };
  const completed: IntakeBlock = { ...block, status: "COMPLETED", result: { propertyCode: "SV-1" }, readiness: { state: "SUSPENDED" } };
  const accepted: ApiResult<IntakeBlock> = answered({ ...block, version: 5, paperOwner: { state: "CHECKED" } });
  const questions = () => within(screen.getByRole("list", { name: "Ask the landlord:" })).getAllByRole("listitem").map((item) => item.textContent);
  const wanted = (answer: "Yes" | "No") => within(screen.getByRole("group", { name: new RegExp(`^${WANTED.replace("?", "\\?")}`) })).getByRole<HTMLInputElement>("radio", { name: answer });
  const asked = () => screen.queryByRole("group", { name: new RegExp(`^${WANTED.replace("?", "\\?")}`) }) !== null;
  const which = () => screen.queryByLabelText<HTMLSelectElement>(new RegExp(`^${WHICH.replace("?", "\\?")}`));
  const sent = () => {
    const { stillWantsAdvertising, stoppedPropertyCode } = vi.mocked(acceptPaper).mock.calls[0][1];
    return [stillWantsAdvertising, stoppedPropertyCode];
  };

  it("paperCheckPanel_afterAWithdrawal_asksAboutThisHome", async () => {
    vi.mocked(acceptPaper).mockResolvedValue(accepted);
    await open({ ...CONTEXT, ...own }, { block: completed });
    const time = screen.getByText("Only a call or a meeting after 26/12/2026 09:10 counts.");
    expect(time.compareDocumentPosition(screen.getByRole("list", { name: "Ask the landlord:" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // It says when, and not why: it can be a correction as well as a stop.
    expect(time.closest('[role="status"]')?.textContent).toBe(time.textContent);
    expect([questions().length, questions().includes(ASK), which()]).toEqual([7, true, null]);
    fillCall();
    expect(missing()).toBe("Still needed: whether the landlord wants it advertised.");
    fireEvent.click(wanted("Yes"));
    expect(missing()).toBeUndefined();
    for (const [at, passes] of [["2026-12-26T09:05", false], ["2026-12-26T09:10", false], ["2026-12-26T09:11", true]] as const) {
      type(field("Accept", "Time of the call"), at);
      await press(ACCEPT);
      if (!passes) expect(await screen.findByText("The time has to be after 26/12/2026 09:10.")).toBeTruthy();
      await waitFor(() => expect([at, vi.mocked(acceptPaper).mock.calls.length]).toEqual([at, passes ? 1 : 0]));
    }
    expect(sent()).toEqual([true, undefined]);
  });

  it("paperCheckPanel_stoppedHomesOfTheRecord_asksWhichOneFirst", async () => {
    for (const [choice, codeSent] of [["SV-2", "SV-2"], ["None of them", undefined]] as const) {
      vi.mocked(acceptPaper).mockReset().mockResolvedValue(accepted);
      const { unmount } = await open({ ...CONTEXT, ...homes });
      fillCall();
      expect([missing(), asked()]).toEqual(["Still needed: which property the paper is for.", false]);
      const select = which()!;
      expect([...select.options].map((option) => option.textContent)).toEqual(["Choose one", "SV-1", "SV-2", "None of them"]);
      type(select, [...select.options].find((option) => option.textContent === choice)!.value);
      expect([choice, asked(), questions().includes(ASK)]).toEqual([choice, codeSent !== undefined, codeSent !== undefined]);
      if (codeSent !== undefined) fireEvent.click(wanted("No"));
      expect(missing()).toBeUndefined();
      await press(ACCEPT);
      await waitFor(() => expect(acceptPaper).toHaveBeenCalledTimes(1));
      expect(sent()).toEqual([codeSent === undefined ? undefined : false, codeSent]);
      unmount();
    }
  });

  it("paperCheckPanel_accountWithdrew_saysWhenAndSendsNoAnswer", async () => {
    vi.mocked(acceptPaper).mockResolvedValue(accepted);
    const { unmount } = await open({ ...CONTEXT, accountWithdrawnAt: "2026-12-20T02:00:00Z" });
    expect(screen.getByText("The owner's account withdrew on this lead: 20/12/2026 09:00.")).toBeTruthy();
    expect([questions().includes(ASK), asked()]).toEqual([true, false]);
    fillCall();
    expect(missing()).toBeUndefined();
    await press(ACCEPT);
    await waitFor(() => expect(acceptPaper).toHaveBeenCalledTimes(1));
    expect(sent()).toEqual([undefined, undefined]);
    unmount();
    // It stays in the context for good: with a result, the server says when the home is asked about.
    await open({ ...CONTEXT, accountWithdrawnAt: "2026-12-20T02:00:00Z" }, { block: completed });
    expect(questions().includes(ASK)).toBe(false);
  });

  it("paperCheckPanel_staffRecordedOnALeadWithoutAResult_asksWithoutAField", async () => {
    await open({
      ...CONTEXT,
      withdrawals: { total: 1, newest: [{ toldOn: "2026-12-19", channel: "IN_PERSON", informant: "OTHER_PERSON", recordedAt: "2026-12-20T02:00:00Z", recordedByName: "Test Sale" }] },
    });
    const list = within(screen.getByRole("list", { name: "Withdrawals of this property on this lead" })).getAllByRole("listitem");
    expect(list.map((row) => row.textContent)).toEqual(["Told on 19/12/2026 by somebody else. In person. Recorded 20/12/2026 09:00 by Test Sale."]);
    expect([questions().includes(ASK), asked(), which()]).toEqual([true, false, null]);
  });

  it("paperCheckPanel_landlordStoppedBefore_saysToAskWhatTheyWantNow", async () => {
    await open({ ...CONTEXT, landlordStoppedBefore: true });
    expect(screen.getByText("This landlord stopped everything before. Ask what they want now.")).toBeTruthy();
    // By itself it asks nothing that has to be answered.
    fillCall();
    expect([missing(), asked(), which()]).toEqual([undefined, false, null]);
  });

  it("paperCheckPanel_laterStopOnAnotherHome_namesTheTimeForALink", async () => {
    await open({ ...CONTEXT, earliestContactAfter: STOP, latestStopOnAnyHome: "2026-12-26T02:40:00Z" });
    expect(
      screen.getByText("Another property of this landlord was stopped. If this lead goes to that property, only a call after 26/12/2026 09:40 counts there."),
    ).toBeTruthy();
  });

  it("paperCheckPanel_stopRecordedAfterTheRead_namesBothCauses", async () => {
    vi.mocked(acceptPaper).mockResolvedValue(refused(400, "PAPER_CHECK_INCOMPLETE", "contactedAt"));
    await open();
    fillCall();
    vi.mocked(getPaperCheckContext).mockResolvedValue(answered({ ...CONTEXT, earliestContactAfter: STOP }));
    await press(ACCEPT);
    expect(await screen.findByText("The time has to be after 26/12/2026 09:10 and can't be in the future.")).toBeTruthy();
    expect(getPaperCheckContext).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Only a call or a meeting after 26/12/2026 09:10 counts.")).toBeTruthy();
    expect(kept()).toEqual(["Said the flat is hers", "2026-12-26T09:05", "LANDLORD"]);
  });

  it("paperCheckPanel_questionCameUpMeanwhile_isAskedBeforeTheWords", async () => {
    vi.mocked(acceptPaper).mockResolvedValueOnce(refused(400, "PAPER_CHECK_INCOMPLETE", "stillWantsAdvertising")).mockResolvedValue(accepted);
    await open(CONTEXT, { block: completed });
    fillCall();
    vi.mocked(getPaperCheckContext).mockResolvedValue(answered({ ...CONTEXT, returnAfterWithdrawal: { ownHome: true, stoppedPropertyCodes: [] } }));
    await press(ACCEPT);
    expect(await screen.findByText("This has to be asked now. Ask the landlord, then answer.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(wanted("Yes")));
    expect(screen.queryByText(/Check the marked parts/)).toBeNull();
    fireEvent.click(wanted("Yes"));
    await press(ACCEPT);
    await waitFor(() => expect(acceptPaper).toHaveBeenCalledTimes(2));
    expect(vi.mocked(acceptPaper).mock.calls[1][1]).toMatchObject({ stillWantsAdvertising: true });
  });

  it("paperCheckPanel_homeNoLongerStopped_dropsTheAnswerAndSaysSo", async () => {
    vi.mocked(acceptPaper).mockResolvedValueOnce(refused(400, "PAPER_CHECK_INCOMPLETE", "stoppedPropertyCode")).mockResolvedValue(accepted);
    await open({ ...CONTEXT, ...homes });
    fillCall();
    type(which()!, "SV-2");
    fireEvent.click(wanted("Yes"));
    // Another lead's check brought the home back.
    vi.mocked(getPaperCheckContext).mockResolvedValue(answered(CONTEXT));
    await press(ACCEPT);
    expect((await screen.findByRole("alert")).textContent).toContain("What is asked about stopped properties has changed. Check the form, then accept again.");
    expect([which(), asked(), missing()]).toEqual([null, false, undefined]);
    await press(ACCEPT);
    await waitFor(() => expect(acceptPaper).toHaveBeenCalledTimes(2));
    expect(vi.mocked(acceptPaper).mock.calls[1][1]).not.toHaveProperty("stoppedPropertyCode");
  });

  it("paperCheckPanel_agreementOpen_keepsEverythingTyped", async () => {
    vi.mocked(acceptPaper).mockResolvedValue(refused(409, "LANDLORD_AGREEMENT_OPEN"));
    const { calls } = await open({ ...CONTEXT, returnAfterWithdrawal: own.returnAfterWithdrawal }, { block: completed });
    fillCall();
    fireEvent.click(wanted("No"));
    await press(ACCEPT);
    expect((await screen.findByRole("alert")).textContent).toContain("A unit of this property still has an unfinished agreement. It has to end first. The evidence waits.");
    expect([...kept(), wanted("No").checked]).toEqual(["Said the flat is hers", "2026-12-26T09:05", "LANDLORD", true]);
    expect([calls.reload.mock.calls.length, vi.mocked(getPaperCheckContext).mock.calls.length]).toEqual([0, 1]);
  });

  it("paperCheckPanel_recheckDue_stillWaits", async () => {
    // This page shows no question of a recheck yet, so it accepts nothing while one is due (P8-D19).
    await open({ ...CONTEXT, ...own, recheckDue: true });
    expect(screen.getByText("The landlord's contact has to be checked again first. The evidence waits.")).toBeTruthy();
    expect([button(ACCEPT), screen.queryByRole("list", { name: "Ask the landlord:" })]).toEqual([null, null]);
  });

  it("paperCheckPanel_stoppedAfterTheEvidence_saysToRecordThePaperAgain", async () => {
    await open({ ...CONTEXT, stopped: true, landlordStoppedBefore: true, earliestContactAfter: STOP });
    expect(
      screen.getByText(
        'The landlord stopped everything after this evidence was recorded, so nobody can accept it. Don\'t call. Refuse it with "Out of scope"; if the landlord comes back, the Sale records the paper again.',
      ),
    ).toBeTruthy();
    // "Don't call" stands alone: no time to call after, and no question.
    expect([screen.queryByText(/^Only a call/), screen.queryByText(/^This landlord stopped everything before/), button(ACCEPT)]).toEqual([null, null, null]);
  });

  it("paperCheckPanel_partInEitherSide_forgetsAndSaysWho", async () => {
    const WHO = "A decided case names this intake. Somebody who had no part in either side has to do this.";
    const notAllowed = refused(403, "CASE_NOT_ALLOWED");
    const message = { key: "paperCheck.cancelNotAllowed", correlationId: "c-1" };
    expect(en.InventoryIntake.paperCheck.cancelNotAllowed).toBe(WHO);

    // At the read.
    vi.mocked(getPaperCheckContext).mockResolvedValue(notAllowed);
    const first = renderStep(<PaperCheckPanel />, { block, viewer: CHECKER });
    await press(READ);
    expect((await screen.findByRole("alert")).textContent).toContain(WHO);
    expect(screen.queryByRole("form")).toBeNull();
    first.unmount();

    // At an acceptance, whose next read is refused as well.
    vi.mocked(acceptPaper).mockResolvedValue(notAllowed);
    const second = await open();
    fillCall();
    vi.mocked(getPaperCheckContext).mockResolvedValue(notAllowed);
    await press(ACCEPT);
    await waitFor(() => expect(second.calls.notify).toHaveBeenLastCalledWith(message));
    expect([document.body.textContent?.includes("Bình"), screen.queryByRole("form")]).toEqual([false, null]);
    second.unmount();

    // A cancellation asks about more pairs than the read does (PL-17), so the read alone says what stays.
    vi.mocked(cancelPaperAcceptance).mockResolvedValue(notAllowed);
    for (const [answer, stays] of [[notAllowed, false], [answered({ ...CONTEXT, accepted: true }), true]] as const) {
      const { calls, unmount } = await open({ ...CONTEXT, accepted: true });
      type(field("Cancel the acceptance", "Why it was wrong"), "Tied to the brother");
      vi.mocked(getPaperCheckContext).mockResolvedValue(answer);
      await press("Cancel the acceptance");
      await waitFor(() => expect(calls.notify).toHaveBeenLastCalledWith(message));
      expect([stays, document.body.textContent?.includes("Bình"), screen.queryByRole("form") !== null]).toEqual([stays, stays, stays]);
      unmount();
    }
  });
});

describe("PaperCheckPanel: a conflict (paper owner PU-8, P7-D10)", () => {
  async function conflict(next: PaperCheckContext) {
    vi.mocked(acceptPaper).mockResolvedValue(refused(409, "CONCURRENT_MODIFICATION"));
    const view = await open();
    fillCall();
    vi.mocked(getPaperCheckContext).mockResolvedValue(answered(next));
    await press(ACCEPT);
    await waitFor(() => expect(getPaperCheckContext).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(view.calls.notify).toHaveBeenLastCalledWith({ key: "errors.stale", correlationId: "c-1" }));
    expect(view.calls.reload).toHaveBeenCalledTimes(1);
    return view;
  }
  it("paperCheckPanel_conflict_keepsTheTextAndTheTicksOfTheSameEvidence", async () => {
    await conflict({ ...CONTEXT, version: 5 });
    expect(kept()).toEqual(["Said the flat is hers", "2026-12-26T09:05", "LANDLORD"]);
    expect([TICKS.lead, TICKS.record, TICKS.name].map((name) => box(name).checked)).toEqual([true, true, true]);
    await press(ACCEPT);
    await waitFor(() => expect(acceptPaper).toHaveBeenCalledTimes(2));
    expect(vi.mocked(acceptPaper).mock.calls[1][1].expectedVersion).toBe(5);
  });

  it("paperCheckPanel_obstacleAfterA409_keepsTheNote", async () => {
    // The page now asks for a refusal: what was heard is offered there, and it comes back with the acceptance.
    await conflict({ ...CONTEXT, version: 5, phoneDiffers: true });
    expect(screen.queryByRole("form", { name: "Accept" })).toBeNull();
    expect(field("Refuse", "What you found").value).toBe("Said the flat is hers");
    vi.mocked(getPaperCheckContext).mockResolvedValue(answered({ ...CONTEXT, version: 5 }));
    await press("Read the evidence again");
    await screen.findByRole("form", { name: "Accept" });
    expect(kept()).toEqual(["Said the flat is hers", "2026-12-26T09:05", "LANDLORD"]);
    expect([TICKS.lead, TICKS.record, TICKS.name].map((name) => box(name).checked)).toEqual([true, true, true]);
  });

  it("paperCheckPanel_recordChangedBehindAnObstacle_dropsTheTicks", async () => {
    await conflict({ ...CONTEXT, version: 5, landlordVersion: 3, recheckDue: true });
    vi.mocked(getPaperCheckContext).mockResolvedValue(answered({ ...CONTEXT, version: 5, landlordVersion: 3 }));
    await press("Read the evidence again");
    await screen.findByRole("form", { name: "Accept" });
    expect(box(TICKS.name).checked).toBe(false);
  });

  it("paperCheckPanel_sameRefusalOfTheCommandAndTheRead_isSaidOnce", async () => {
    vi.mocked(acceptPaper).mockResolvedValue(refused(403, "OWNER_CHECK_NOT_ALLOWED"));
    const { calls } = await open();
    fillCall();
    vi.mocked(getPaperCheckContext).mockResolvedValue(refused(403, "OWNER_CHECK_NOT_ALLOWED"));
    await press(ACCEPT);
    await waitFor(() => expect(calls.notify).toHaveBeenLastCalledWith({ key: "errors.check-not-allowed-paper", correlationId: "c-1" }));
    // The page says it above the steps.
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.body.textContent).not.toContain("Bình");
  });

  it("paperCheckPanel_refusedAfterLeaving_readsAndSaysNothing", async () => {
    for (const [status, code] of [[403, "OWNER_CHECK_NOT_ALLOWED"], [409, "CONCURRENT_MODIFICATION"]] as const) {
      let answer: (result: ApiResult<IntakeBlock>) => void = () => undefined;
      vi.mocked(acceptPaper).mockImplementation(() => new Promise((resolve) => void (answer = resolve)));
      const { calls, unmount } = await open();
      fillCall();
      await press(ACCEPT);
      hidePage();
      vi.mocked(getPaperCheckContext).mockClear();
      await act(async () => answer(refused(status, code)));
      expect([code, vi.mocked(getPaperCheckContext).mock.calls]).toEqual([code, []]);
      expect([code, calls.reload.mock.calls, calls.notify.mock.calls.filter(([said]) => said !== null)]).toEqual([code, [], []]);
      unmount();
    }
  });

  it("paperCheckPanel_newReadAfterA409_dropsWhatIsNotAboutIt", async () => {
    // A call and a note about other evidence are not claimed for this one; a change of the record alone leaves them.
    const cases: [Partial<PaperCheckContext>, string[]][] = [
      [{ proofId: "PR2" }, ["", "", ""]],
      [{ landlordVersion: 3 }, ["Said the flat is hers", "2026-12-26T09:05", "LANDLORD"]],
    ];
    for (const [change, stays] of cases) {
      vi.mocked(getPaperCheckContext).mockReset();
      const { unmount } = await conflict({ ...CONTEXT, version: 5, ...change });
      // With the method gone the call's fields go too, so it is chosen again to look at them.
      if (stays[1] === "") {
        expect(screen.getByRole<HTMLInputElement>("radio", { name: "By phone" }).checked).toBe(false);
        fireEvent.click(screen.getByRole("radio", { name: "By phone" }));
      }
      expect(kept()).toEqual(stays);
      expect([TICKS.lead, TICKS.record, TICKS.name].map((name) => box(name).checked)).toEqual([false, false, false]);
      expect(button(ACCEPT)?.disabled).toBe(true);
      unmount();
    }
  });
});

describe("PaperCheckPanel: evidence that an answer bound (PL-40)", () => {
  const BOUND: PaperCheckContext = { ...CONTEXT, boundByAnswer: true, phoneDiffers: true, typedPhone: "+84905000111" };
  const SAYS = /^A manager's answer in a duplicate case tied this evidence to the landlord's record\./;

  it("paperCheckPanel_boundEvidence_saysWhichNumberCounts", async () => {
    vi.mocked(acceptPaper).mockResolvedValue(answered({ ...block, version: 5, paperOwner: { state: "CHECKED" } }));
    await open(BOUND);
    const said = screen.getByText(SAYS);
    expect(said.compareDocumentPosition(screen.getByRole("list", { name: "Ask the landlord:" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect([...(field("Refuse", "Reason") as unknown as HTMLSelectElement).options].map((option) => option.textContent)).not.toContain("The number changed since");
    // The tick names the number of the record, not the one that was typed.
    fillCall();
    await press(ACCEPT);
    await waitFor(() => expect(acceptPaper).toHaveBeenCalledTimes(1));
    expect(vi.mocked(acceptPaper).mock.calls[0][1]).toMatchObject({ proofId: "PR1", numbersUsed: ["LEAD_PHONE", "LANDLORD_PHONE"] });
  });

  it("paperCheckPanel_boundEvidenceLostItsPhone_saysThatItWaits", async () => {
    vi.mocked(acceptPaper).mockResolvedValue(refused(409, "LANDLORD_PHONE_DIFFERS"));
    const { calls, unmount } = await open(BOUND);
    fillCall();
    vi.mocked(getPaperCheckContext).mockResolvedValue(answered({ ...BOUND, landlordVersion: 3, storedPhone: null }));
    await press(ACCEPT);
    await waitFor(() => expect(calls.notify).toHaveBeenLastCalledWith({ key: "errors.recheck-pending", correlationId: "c-1" }));
    expect(screen.getByText("The landlord's contact has to be checked again first. The evidence waits.")).toBeTruthy();
    expect([button(ACCEPT), screen.queryByText(/Refuse it with/)]).toEqual([null, null]);
    unmount();

    // Corrected meanwhile: no answer binds the evidence any more, so the words and the reason of today are the right ones.
    vi.mocked(getPaperCheckContext).mockReset();
    const second = await open(BOUND);
    fillCall();
    vi.mocked(getPaperCheckContext).mockResolvedValue(answered({ ...BOUND, boundByAnswer: false }));
    await press(ACCEPT);
    await waitFor(() => expect(second.calls.notify).toHaveBeenLastCalledWith({ key: "errors.phone-differs", correlationId: "c-1" }));
  });
});

describe("PaperCheckPanel: refuse and cancel (paper owner 4.4)", () => {
  const options = () => [...(field("Refuse", "Reason") as unknown as HTMLSelectElement).options].map((option) => option.textContent);

  it("paperCheckPanel_refuse_sendsReasonSenderAndBasis", async () => {
    const after: IntakeBlock = { ...block, status: "DRAFT", version: 5, paperOwner: { state: "REFUSED", refusalReason: "OTHER_PERSON" } };
    vi.mocked(refusePaper).mockResolvedValue(answered(after));
    const { calls } = await open();
    expect(screen.getByText("If you did not reach the landlord, record nothing: the evidence keeps waiting.")).toBeTruthy();
    expect(options()).toEqual(["Choose a reason", "The paper does not match", "The landlord says it is not right", "This is another person", "Another reason", "The paper is not in the file", "Out of scope"]);
    type(field("Refuse", "Reason"), "OTHER_PERSON");
    type(field("Refuse", "Who sent the lead"), "NOT_ASKED");
    type(field("Refuse", "What you found"), "Another woman answered");
    await press(REFUSE);
    await waitFor(() => expect(calls.apply).toHaveBeenCalledWith(after));
    expect(vi.mocked(refusePaper).mock.calls).toEqual([
      ["L1", { proofId: "PR1", expectedVersion: 4, reason: "OTHER_PERSON", leadSentBy: "NOT_ASKED", basis: "Another woman answered" }],
    ]);
    expect(calls.notify).toHaveBeenLastCalledWith({ key: "paperCheck.refused" }, "success");
  });

  it("paperCheckPanel_refuseWithoutParts_namesEachAndSendsNothing", async () => {
    await open();
    await press(REFUSE);
    await waitFor(() => expect(document.activeElement).toBe(field("Refuse", "Reason")));
    expect(["Reason", "Who sent the lead", "What you found"].map((label) => field("Refuse", label).getAttribute("aria-invalid"))).toEqual(["true", "true", "true"]);
    expect(refusePaper).not.toHaveBeenCalled();
  });

  it("paperCheckPanel_refusalUsed_saysSoAndLeavesThreeReasons", async () => {
    await open({ ...CONTEXT, countingRefusalUsed: true, phoneDiffers: true });
    expect(screen.getByText(/^You have used your refusal on this lead\./)).toBeTruthy();
    expect(options()).toEqual(["Choose a reason", "The paper is not in the file", "Out of scope", "The number changed since"]);
  });

  it("paperCheckPanel_reasonNoLongerFits_saysSoAtItsField", async () => {
    vi.mocked(refusePaper).mockResolvedValue(refused(400, "PAPER_CHECK_INCOMPLETE", "reason"));
    await open({ ...CONTEXT, phoneDiffers: true });
    type(field("Refuse", "Reason"), "PHONE_OUTDATED");
    type(field("Refuse", "Who sent the lead"), "NOT_ASKED");
    type(field("Refuse", "What you found"), "New number");
    await press(REFUSE);
    expect(await screen.findByText("This reason no longer fits. Read the evidence again.")).toBeTruthy();
  });

  it("paperCheckPanel_accepted_canOnlyBeCancelled", async () => {
    const after: IntakeBlock = { ...block, status: "DRAFT", version: 6, paperOwner: { state: "NONE" } };
    vi.mocked(cancelPaperAcceptance).mockResolvedValue(answered(after));
    const { calls } = await open({ ...CONTEXT, accepted: true }, { block: { ...block, status: "OWNER_CONFIRMED", paperOwner: { state: "CHECKED" } } });
    expect(screen.getByText("This evidence is accepted. It can only be cancelled.")).toBeTruthy();
    expect([button(ACCEPT), button(REFUSE), screen.queryByRole("list", { name: "Ask the landlord:" })]).toEqual([null, null, null]);
    type(field("Cancel the acceptance", "Why it was wrong"), "Tied to the brother");
    await press("Cancel the acceptance");
    await waitFor(() => expect(calls.apply).toHaveBeenCalledWith(after));
    expect(vi.mocked(cancelPaperAcceptance).mock.calls).toEqual([["L1", { proofId: "PR1", expectedVersion: 4, landlordVersion: 2, basis: "Tied to the brother" }]]);
    expect(calls.notify).toHaveBeenLastCalledWith({ key: "paperCheck.cancelled" }, "success");
  });

  it("paperCheckPanel_cancelRefusedForGood_isNotOfferedAgain", async () => {
    // The evidence of a finished result, beside a new intake: the context can't tell, only the server's refusal does.
    vi.mocked(cancelPaperAcceptance).mockResolvedValue(refused(409, "INTAKE_STATE"));
    const { calls } = await open({ ...CONTEXT, accepted: true, onCurrentIntake: false }, { block: { ...block, status: "DRAFT", paperOwner: { state: "NONE" } } });
    type(field("Cancel the acceptance", "Why it was wrong"), "Tied to the brother");
    await press("Cancel the acceptance");
    expect(await screen.findByText("This evidence is accepted on a completed intake, so it can't be cancelled.")).toBeTruthy();
    expect(screen.queryByRole("form")).toBeNull();
    expect(calls.reload).toHaveBeenCalledTimes(1);
  });

  it("paperCheckPanel_acceptedEvidenceOfACompletedIntake_hasNoCancel", async () => {
    await open({ ...CONTEXT, accepted: true }, { block: { ...block, status: "COMPLETED", paperOwner: { state: "CHECKED" } } });
    expect(screen.getByText("This evidence is accepted on a completed intake, so it can't be cancelled.")).toBeTruthy();
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("paperCheckPanel_earlierIntake_canBeRefusedBehindAClosedGate", async () => {
    await open({ ...CONTEXT, onCurrentIntake: false, gateReady: false }, { block: { ...block, gate: { ready: false }, status: null, paperOwner: { state: "NONE" } } });
    expect(screen.getByText("This evidence belongs to an earlier intake of the lead, so it can't be accepted.")).toBeTruthy();
    expect([button(ACCEPT), button(REFUSE)?.disabled]).toEqual([null, false]);
  });
});

describe("PaperCheckPanel: other evidence of the lead (gaps of P7)", () => {
  const OTHERS: PaperCheckContext = {
    ...CONTEXT,
    otherEvidence: [
      { proofId: "PR0", accepted: true, onCurrentIntake: false },
      { proofId: "PR2", accepted: false, onCurrentIntake: true },
    ],
  };
  const DEAD: PaperCheckContext = {
    ...CONTEXT,
    proofId: "PR0",
    version: 9,
    landlordVersion: 5,
    accepted: true,
    onCurrentIntake: false,
    typedName: "Lê Văn Cường",
    otherEvidence: [{ proofId: "PR1", accepted: false, onCurrentIntake: true }],
  };
  const items = () => within(screen.getByRole("list", { name: "Other evidence of this lead" })).getAllByRole("listitem");
  const words = () => items().map((item) => item.querySelector("span")?.textContent);
  const reads = () => vi.mocked(getPaperCheckContext).mock.calls;
  /** Reads the evidence at this place of the list, with this answer. */
  async function readOther(index: number, answer: ApiResult<PaperCheckContext>): Promise<void> {
    vi.mocked(getPaperCheckContext).mockResolvedValueOnce(answer);
    await act(async () => void fireEvent.click(within(items()[index]).getByRole("button", { name: "Read this evidence" })));
  }

  it("paperCheckPanel_serverPicksOtherEvidenceAfterARefusal_theFormStartsAnew", async () => {
    const { calls } = await open();
    fillCall();
    vi.mocked(acceptPaper).mockResolvedValue(refused(400, "PAPER_CHECK_INCOMPLETE", "contactedAt"));
    vi.mocked(getPaperCheckContext).mockResolvedValue(answered({ ...CONTEXT, proofId: "PR2" }));
    await press(ACCEPT);
    await waitFor(() => expect(calls.notify.mock.lastCall?.[0]?.key).toBe("paperCheck.notStored"));
    expect([screen.queryByRole("alert"), document.querySelector('[aria-invalid="true"]'), ...kept()]).toEqual([null, null, "", "", ""]);
  });

  it("paperCheckPanel_otherEvidence_readsItByAPress", async () => {
    const { unmount } = await open(OTHERS);
    expect(words()).toEqual(["Accepted, of an earlier intake", "Waiting for a check, of this intake"]);
    // Two equal buttons: each is told apart by the words beside it.
    expect(within(items()[0]).getByRole("button").getAttribute("aria-describedby")).toBe(items()[0].querySelector("span")?.id);
    // Each look is logged, so nothing is read by itself.
    expect(reads()).toEqual([["L1"]]);
    fillCall();
    await readOther(1, answered({ ...CONTEXT, proofId: "PR2", typedName: "Lê Văn Cường" }));
    expect(reads()).toEqual([["L1"], ["L1", undefined, "PR2"]]);
    expect(screen.getByText("Lê Văn Cường")).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.textContent).toContain("The evidence"));
    // A note about the first one does not stand beside the second: it can be another landlord's.
    fireEvent.click(screen.getByRole("radio", { name: "By phone" }));
    expect(kept()).toEqual(["", "", ""]);
    unmount();
    await open();
    expect(screen.queryByText("Other evidence of this lead")).toBeNull();
  });

  it("paperCheckPanel_deadAcceptance_isCancelledByItsOwnId", async () => {
    vi.mocked(cancelPaperAcceptance).mockResolvedValueOnce(refused(409, "CONCURRENT_MODIFICATION")).mockResolvedValue(answered(block));
    const { calls } = await open(OTHERS);
    await readOther(0, answered(DEAD));
    expect(screen.queryByRole("form", { name: "Accept" })).toBeNull();
    type(field("Cancel the acceptance", "Why it was wrong"), "Tied to the brother");
    // A conflict reads the one on screen again, not the one that waits.
    vi.mocked(getPaperCheckContext).mockResolvedValue(answered({ ...DEAD, version: 10 }));
    await press("Cancel the acceptance");
    await waitFor(() => expect(reads()).toEqual([["L1"], ["L1", undefined, "PR0"], ["L1", undefined, "PR0"]]));
    expect(field("Cancel the acceptance", "Why it was wrong").value).toBe("Tied to the brother");
    await press("Cancel the acceptance");
    await waitFor(() => expect(calls.notify).toHaveBeenLastCalledWith({ key: "paperCheck.cancelled" }, "success"));
    expect(vi.mocked(cancelPaperAcceptance).mock.calls[1]).toEqual(["L1", { proofId: "PR0", expectedVersion: 10, landlordVersion: 5, basis: "Tied to the brother" }]);
    // The next press is about what the lead has now.
    await press(READ);
    expect(reads().at(-1)).toEqual(["L1"]);
  });

  it("paperCheckPanel_cancellationNote_staysWithItsEvidence", async () => {
    await open({ ...DEAD, proofId: "PR3", otherEvidence: [{ proofId: "PR0", accepted: true, onCurrentIntake: false }] });
    type(field("Cancel the acceptance", "Why it was wrong"), "Tied to the brother");
    await readOther(0, answered(DEAD));
    expect(field("Cancel the acceptance", "Why it was wrong").value).toBe("");
  });

  it("paperCheckPanel_anotherAcceptanceAfterAConflict_dropsTheNoteAboutTheFirst", async () => {
    // It would end the acceptance of somebody else for a reason that is not about them.
    vi.mocked(cancelPaperAcceptance).mockResolvedValue(refused(409, "CONCURRENT_MODIFICATION"));
    await open({ ...CONTEXT, accepted: true });
    type(field("Cancel the acceptance", "Why it was wrong"), "Tied to the brother");
    vi.mocked(getPaperCheckContext).mockResolvedValue(answered({ ...CONTEXT, proofId: "PR7", accepted: true }));
    await press("Cancel the acceptance");
    await waitFor(() => expect(reads()).toHaveLength(2));
    await waitFor(() => expect(field("Cancel the acceptance", "Why it was wrong").value).toBe(""));
  });

  it("paperCheckPanel_otherEvidenceGone_staysAndSaysSo", async () => {
    const gone = refused(404, "OWNER_LEAD_NOT_FOUND");
    const stale = { key: "errors.stale", correlationId: "c-1" };

    // At its read: the evidence on screen stays with what was typed, and what is gone is not offered again. What the server
    // picks can be another landlord's, so nothing is read that nobody asked for (P7-D5).
    const first = await open(OTHERS);
    await waitFor(() => expect(document.activeElement?.textContent).toContain("The evidence"));
    fillCall();
    field("Accept", "What you heard").focus();
    await readOther(1, gone);
    await waitFor(() => expect(first.calls.notify).toHaveBeenLastCalledWith(stale));
    expect([first.calls.reload.mock.calls.length, first.calls.leave.mock.calls.length, reads().length]).toEqual([1, 0, 2]);
    expect([words(), field("Accept", "What you heard").value]).toEqual([["Accepted, of an earlier intake"], "Said the flat is hers"]);
    // The message above the steps has the focus, not the evidence as after a read that brought some.
    await waitFor(() => expect(document.activeElement).toBe(field("Accept", "What you heard")));
    first.unmount();

    // At another read of the one on screen, and at a command about it: nothing of it stays.
    vi.mocked(cancelPaperAcceptance).mockResolvedValue(gone);
    for (const way of ["Read the evidence again", "Cancel the acceptance"]) {
      vi.mocked(getPaperCheckContext).mockReset();
      const second = await open(OTHERS);
      await readOther(0, answered(DEAD));
      type(field("Cancel the acceptance", "Why it was wrong"), "Tied to the brother");
      vi.mocked(getPaperCheckContext).mockResolvedValue(gone);
      await press(way);
      await waitFor(() => expect(second.calls.notify).toHaveBeenLastCalledWith(stale));
      expect([way, second.calls.reload.mock.calls.length, second.calls.leave.mock.calls.length]).toEqual([way, 1, 0]);
      expect([way, reads().length]).toEqual([way, way === "Cancel the acceptance" ? 2 : 3]);
      expect([way, document.body.textContent?.includes("Cường"), screen.queryByRole("form")]).toEqual([way, false, null]);
      vi.mocked(getPaperCheckContext).mockResolvedValue(answered(CONTEXT));
      await press(READ);
      expect([way, reads().at(-1)]).toEqual([way, ["L1"]]);
      second.unmount();
    }

    // The lead is gone too: the read of the block leaves the page.
    const third = await open(OTHERS);
    third.calls.reload.mockImplementation(async () => hidePage());
    const before = reads().length;
    await readOther(1, gone);
    expect([reads().length, document.body.textContent?.includes("Bình")]).toEqual([before + 1, false]);
    third.unmount();

    // Evidence that nobody chose: a 404 is the lead's, as before.
    const fourth = await open(OTHERS);
    vi.mocked(getPaperCheckContext).mockResolvedValue(gone);
    await press("Read the evidence again");
    await waitFor(() => expect(fourth.calls.leave).toHaveBeenCalledTimes(1));
    expect(fourth.calls.reload).not.toHaveBeenCalled();
  });
});

describe("PaperCheckPanel: what stays in memory (plan Global Constraints)", () => {
  it("paperCheckPanel_leftOrHidden_forgetsEverything", async () => {
    await open();
    fillCall();
    hidePage();
    expect(document.body.textContent).not.toContain("Bình");
    expect([screen.queryByRole("form"), button(READ)?.disabled]).toEqual([null, false]);
    await press(READ);
    await screen.findByRole("heading", { name: "The evidence" });
    expect(field("Accept", "What you heard").value).toBe("");
  });

  it("paperCheckPanel_answerAfterHiding_isDropped", async () => {
    let answer: (result: ApiResult<PaperCheckContext>) => void = () => undefined;
    vi.mocked(getPaperCheckContext).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    renderStep(<PaperCheckPanel />, { block, viewer: CHECKER });
    await press(READ);
    hidePage();
    await act(async () => answer(answered(CONTEXT)));
    expect(document.body.textContent).not.toContain("Bình");
    expect(button(READ)?.disabled).toBe(false);
  });

  it("paperCheckPanel_commandRefusedAfterLeaving_readsNothing", async () => {
    const answers: [string, ApiResult<IntakeBlock>][] = [["conflict", refused(409, "CONCURRENT_MODIFICATION")], ["lost", { ok: false, kind: "network" }]];
    const leave: [string, (unmount: () => void) => void][] = [["hidden", () => hidePage()], ["gone", (unmount) => unmount()]];
    for (const [answerName, result] of answers) {
      for (const [leaveName, go] of leave) {
        vi.mocked(getPaperCheckContext).mockClear();
        let answer: (result: ApiResult<IntakeBlock>) => void = () => undefined;
        vi.mocked(acceptPaper).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
        const { unmount } = await open();
        fillCall();
        await press(ACCEPT);
        go(unmount);
        await act(async () => answer(result));
        // Nobody pressed "Read the evidence" again, and each look is logged.
        const seen = [vi.mocked(getPaperCheckContext).mock.calls.length, document.body.textContent?.includes("Bình")];
        expect([answerName, leaveName, ...seen]).toEqual([answerName, leaveName, 1, false]);
        unmount();
      }
    }
  });

  it("paperCheckPanel_everyWayOut_leavesNothingTyped", async () => {
    // What was written about one landlord must not stand beside the evidence of the next.
    const ways: [string, ApiResult<IntakeBlock>, ApiResult<PaperCheckContext>][] = [
      ["accepted", answered(block), answered(CONTEXT)],
      ["nothing to check", refused(409, "INTAKE_STATE"), refused(409, "INTAKE_STATE")],
      ["not allowed", refused(403, "OWNER_CHECK_NOT_ALLOWED"), refused(403, "OWNER_CHECK_NOT_ALLOWED")],
      ["role lost", refused(403, "FORBIDDEN"), refused(403, "FORBIDDEN")],
      ["not allowed, and no answer to the read", refused(403, "OWNER_CHECK_NOT_ALLOWED"), { ok: false, kind: "network" }],
    ];
    for (const [way, answer, reread] of ways) {
      const { calls, unmount } = await open();
      fillCall();
      type(field("Refuse", "What you found"), "Another woman answered");
      vi.mocked(acceptPaper).mockResolvedValue(answer);
      vi.mocked(getPaperCheckContext).mockResolvedValue(reread);
      await press(ACCEPT);
      await waitFor(() => expect([way, calls.notify.mock.lastCall?.[0] !== null]).toEqual([way, true]));
      expect([way, screen.queryByRole("form"), document.body.textContent?.includes("Bình")]).toEqual([way, null, false]);

      vi.mocked(getPaperCheckContext).mockResolvedValue(answered({ ...CONTEXT, proofId: "PR2" }));
      await press(READ);
      await screen.findByRole("form", { name: "Accept" });
      fireEvent.click(screen.getByRole("radio", { name: "By phone" }));
      expect([way, ...kept(), field("Refuse", "What you found").value]).toEqual([way, "", "", "", ""]);
      unmount();
    }
  });

  it("paperCheckPanel_leftDuringTheReload_readsNothing", async () => {
    vi.mocked(acceptPaper).mockResolvedValue(refused(409, "CONCURRENT_MODIFICATION"));
    const { calls } = await open();
    calls.reload.mockImplementation(async () => hidePage());
    fillCall();
    await press(ACCEPT);
    await waitFor(() => expect(calls.reload).toHaveBeenCalledTimes(1));
    expect(getPaperCheckContext).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain("Bình");
  });

  it("paperCheckPanel_leftInsideTheApp_forgetsEverything", async () => {
    vi.mocked(getPaperCheckContext).mockResolvedValue(answered(CONTEXT));
    renderStep(<KeptRoute><PaperCheckPanel /></KeptRoute>, { block, viewer: CHECKER });
    await press(READ);
    await screen.findByRole("heading", { name: "The evidence" });
    fillCall();
    await leaveOrReturn();
    await leaveOrReturn();
    expect(document.body.textContent).not.toContain("Bình");
    await press(READ);
    await screen.findByRole("heading", { name: "The evidence" });
    fireEvent.click(screen.getByRole("radio", { name: "By phone" }));
    expect(kept()).toEqual(["", "", ""]);
  });

  it("paperCheckPanel_leftThePage_forgetsTheAnswer", async () => {
    const accountConfirmations = { questionVersion: "old-confirmations-2027-01", canStop: true, endable: true, managerChecked: false, answers: [], total: 0 };
    vi.mocked(getPaperCheckContext).mockResolvedValue(answered({ ...CONTEXT, accountConfirmations }));
    renderStep(<KeptRoute><PaperCheckPanel /></KeptRoute>, { block, viewer: CHECKER });
    const doubt = () => screen.getByRole<HTMLInputElement>("radio", { name: "I have a doubt" });
    const ways: [string, () => Promise<void>][] = [
      ["another site", async () => hidePage()],
      ["inside the app", async () => {
        await leaveOrReturn();
        await leaveOrReturn();
      }],
    ];
    await press(READ);
    for (const [way, leave] of ways) {
      await screen.findByRole("form", { name: "Store an answer" });
      fireEvent.click(doubt());
      type(field("Store an answer", "What you heard"), "A stranger answered");
      await leave();
      expect([way, screen.queryByRole("form"), document.body.textContent?.includes("website")]).toEqual([way, null, false]);
      await press(READ);
      await screen.findByRole("form", { name: "Store an answer" });
      expect([way, doubt().checked]).toEqual([way, false]);
      fireEvent.click(doubt());
      expect([way, field("Store an answer", "What you heard").value]).toEqual([way, ""]);
    }
  });

  it("paperCheckPanel_read_takesTheFocusToTheEvidence", async () => {
    await open();
    await waitFor(() => expect(document.activeElement?.textContent).toContain("The evidence"));
  });
});
