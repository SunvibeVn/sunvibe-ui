import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Activity, startTransition } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { BrokerageEligibility, BrokerageEligibilityUnit } from "../types";

// Edges only: the router the draft dialog moves with, the eligibility read and the create call.
const { router } = vi.hoisted(() => ({ router: { push: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("../services/eligibility-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/eligibility-api")>()),
  getEligibility: vi.fn(),
}));
vi.mock("../services/agreement-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/agreement-api")>()),
  createAgreement: vi.fn(),
}));

import { createAgreement } from "../services/agreement-api";
import { getEligibility } from "../services/eligibility-api";

import { EligibilitySection } from "./eligibility-section";

// jsdom has the dialog element but not its methods (see bulk-assign-dialog.test.tsx).
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

const m = en.BrokerageAgreement;
const free: BrokerageEligibilityUnit = { unitId: "U1", unitCode: "P101", eligible: true, reasonGroups: [], unfinishedAgreement: false };
const drafted: BrokerageEligibilityUnit = { ...free, unfinishedAgreement: true, agreementId: "A1" };
const units = (...rows: BrokerageEligibilityUnit[]): ApiResult<BrokerageEligibility> => ({
  ok: true,
  status: 200,
  replayed: false,
  data: { basisState: "USABLE", viewerIsAssignedSale: true, units: rows },
});
const LOST = { ok: false, kind: "network" } as const;

const dialog = () => screen.queryByRole("dialog", { name: m.draft.title });
const start = () => screen.getByLabelText(m.draft.startDate) as HTMLInputElement;
const submit = () => screen.getByRole("button", { name: m.draft.submit }) as HTMLButtonElement;

/** Opens the draft of the unit, types its period and sends it once; the read that follows gives `then`. */
async function draftOnce(then: ApiResult<BrokerageEligibility>) {
  vi.mocked(getEligibility).mockResolvedValueOnce(units(free)).mockResolvedValue(then);
  const page = (mode: "visible" | "hidden", refreshKey = 1) => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <Activity mode={mode}>
        <EligibilitySection leadId="L1" refreshKey={refreshKey} />
      </Activity>
    </NextIntlClientProvider>
  );
  const view = render(page("visible"));
  fireEvent.click(await screen.findByRole("button", { name: m.eligibility.draft }));
  fireEvent.change(start(), { target: { value: "2027-01-01" } });
  fireEvent.change(screen.getByLabelText(m.draft.endDate), { target: { value: "2027-12-31" } });
  fireEvent.click(submit());
  return { show: (mode: "visible" | "hidden") => view.rerender(page(mode)), refresh: () => view.rerender(page("visible", 2)) };
}

describe("EligibilitySection, a draft whose outcome is not known (SV-523)", () => {
  beforeEach(() => {
    vi.mocked(createAgreement).mockReset();
    vi.mocked(getEligibility).mockReset();
  });

  it("draftUnsure_busy_waitShownNothingRead", async () => {
    vi.mocked(createAgreement).mockResolvedValue({ ok: false, kind: "http", status: 503, code: "CHANGE_IN_PROGRESS", fieldErrors: [], retryAfterSeconds: 5 });
    await draftOnce(units(free));

    expect(await screen.findByText(/Wait 5 seconds, then try again\.$/)).toBeTruthy();
    expect(start().value).toBe("2027-01-01");
    expect(submit().disabled).toBe(false);
    expect(getEligibility).toHaveBeenCalledTimes(1);
  });

  it("draftUnsure_unitStillFree_datesStayAndMayBeSentAgain", async () => {
    vi.mocked(createAgreement).mockResolvedValue(LOST);
    await draftOnce(units(free));

    expect(await screen.findByText(m.unsure.unknown)).toBeTruthy();
    expect(getEligibility).toHaveBeenCalledTimes(2);
    expect(start().value).toBe("2027-01-01");
    await waitFor(() => expect(submit().disabled).toBe(false));
    fireEvent.click(submit());
    await waitFor(() => expect(createAgreement).toHaveBeenCalledTimes(2));
  });

  it.each([
    ["no answer", LOST],
    ["a 201 without the id", { ok: true, status: 201, replayed: false, data: {} } as const],
  ])("draftUnsure_unitHasAnAgreementNow_dialogGoes after %s: the section says to check it and links the agreement", async (_, answer) => {
    vi.mocked(createAgreement).mockResolvedValue(answer);
    await draftOnce(units(drafted));

    const message = await screen.findByText(m.unsure.unknown);
    expect(dialog()).toBeNull();
    const section = within(screen.getByRole("region", { name: m.eligibility.title }));
    expect(section.getByRole("link", { name: m.eligibility.openAgreement })).toBeTruthy();
    await waitFor(() => expect(message.closest('[tabindex="-1"]')).toBe(document.activeElement));
    expect(createAgreement).toHaveBeenCalledTimes(1);
  });

  it("draftUnsure_unitsNotRead_heldUntilReload: the list stays on screen and nothing goes again before a read", async () => {
    vi.mocked(createAgreement).mockResolvedValue(LOST);
    await draftOnce(LOST);

    expect(await screen.findByText(m.unsure.unread)).toBeTruthy();
    expect(submit().disabled).toBe(true);
    expect(screen.getByText("P101")).toBeTruthy();

    vi.mocked(getEligibility).mockResolvedValue(units(free));
    fireEvent.click(screen.getByRole("button", { name: m.stop.reload }));
    expect(await screen.findByText(m.unsure.unknown)).toBeTruthy();
    await waitFor(() => expect(submit().disabled).toBe(false));
    expect(start().value).toBe("2027-01-01");
    expect(createAgreement).toHaveBeenCalledTimes(1);
  });

  it("draftUnsure_leftWhileUnread_readFirst: the section reads the units before a draft can be opened again, and says why", async () => {
    vi.mocked(createAgreement).mockResolvedValue(LOST);
    await draftOnce(LOST);
    await screen.findByText(m.unsure.unread);

    fireEvent.click(screen.getAllByRole("button", { name: m.draft.cancel }).at(-1) as HTMLElement);
    expect(await screen.findByText(m.eligibility.loadFailed)).toBeTruthy();
    expect(dialog()).toBeNull();
    // Nothing was reloaded yet: the section does not claim it.
    expect(screen.queryByText(m.unsure.unknown)).toBeNull();
    expect(screen.queryByRole("button", { name: m.eligibility.draft })).toBeNull();

    vi.mocked(getEligibility).mockResolvedValue(units(drafted));
    fireEvent.click(screen.getByRole("button", { name: m.eligibility.retry }));
    expect(await screen.findByRole("link", { name: m.eligibility.openAgreement })).toBeTruthy();
    const message = screen.getByText(m.unsure.unknown);
    await waitFor(() => expect(message.closest('[tabindex="-1"]')).toBe(document.activeElement));
    expect(createAgreement).toHaveBeenCalledTimes(1);
  });

  it("draftUnsure_leftDuringReload_lateReadDropped: the read the section starts when the dialog closes wins over an older one", async () => {
    vi.mocked(createAgreement).mockResolvedValue(LOST);
    await draftOnce(LOST);
    await screen.findByText(m.unsure.unread);

    let late: (value: ReturnType<typeof units>) => void = () => undefined;
    vi.mocked(getEligibility)
      .mockReturnValueOnce(new Promise((done) => (late = done)))
      .mockResolvedValue(units(drafted));
    fireEvent.click(screen.getByRole("button", { name: m.stop.reload }));
    fireEvent.click(screen.getAllByRole("button", { name: m.draft.cancel }).at(-1) as HTMLElement);
    expect(await screen.findByRole("link", { name: m.eligibility.openAgreement })).toBeTruthy();

    await act(async () => late(units(free)));
    expect(screen.getByRole("link", { name: m.eligibility.openAgreement })).toBeTruthy();
    expect(screen.queryByRole("button", { name: m.eligibility.draft })).toBeNull();
  });

  it("draftUnsure_olderReadAnswersLast_dropped: a read of the section begun before the draft does not bring its list back", async () => {
    let answer: (value: typeof LOST) => void = () => undefined;
    vi.mocked(createAgreement).mockReturnValue(new Promise((done) => (answer = done)));
    const { refresh } = await draftOnce(units(drafted));

    let late: (value: ReturnType<typeof units>) => void = () => undefined;
    vi.mocked(getEligibility).mockReturnValueOnce(new Promise((done) => (late = done)));
    refresh();
    await act(async () => answer(LOST));
    expect(await screen.findByRole("link", { name: m.eligibility.openAgreement })).toBeTruthy();

    await act(async () => late(units(free)));
    expect(screen.getByRole("link", { name: m.eligibility.openAgreement })).toBeTruthy();
    expect(screen.queryByRole("button", { name: m.eligibility.draft })).toBeNull();
  });

  it("draftUnsure_unitsNoLongerAvailable_sectionStillSaysIt: a 404 leaves the sentence and no list", async () => {
    vi.mocked(createAgreement).mockResolvedValue(LOST);
    await draftOnce({ ok: false, kind: "http", status: 404, code: "NOT_FOUND", fieldErrors: [] });

    expect(await screen.findByText(m.unsure.unknown)).toBeTruthy();
    expect(dialog()).toBeNull();
    expect(screen.queryByText("P101")).toBeNull();
  });

  it("draftUnsure_answerAfterHidden_nothingRead: a route that Next hid while the draft was sent reads nothing", async () => {
    let answer: (value: typeof LOST) => void = () => undefined;
    vi.mocked(createAgreement).mockReturnValue(new Promise((done) => (answer = done)));
    const { show } = await draftOnce(units(free));

    show("hidden");
    await act(async () => answer(LOST));
    expect(getEligibility).toHaveBeenCalledTimes(1);
  });
});

describe("EligibilitySection, a draft that is created after the person went on (SV-509)", () => {
  const created = { ok: true, status: 201, replayed: false, data: { agreementId: "A1" } } as const;
  let answer: (value: typeof created) => void;

  beforeEach(() => {
    router.push.mockReset();
    vi.mocked(getEligibility).mockReset();
    vi.mocked(createAgreement).mockReset().mockReturnValue(new Promise((done) => (answer = done)));
  });

  /** As Next does it: React holds a transition back while an async form action runs, and the page would stay in sight. */
  const go = (show: (mode: "visible" | "hidden") => void, mode: "visible" | "hidden") =>
    act(async () => startTransition(() => show(mode)));

  it("draftCreated_afterHidden_movesNobody_andTheUnitsAreReadOnReturn", async () => {
    const { show } = await draftOnce(units(drafted));

    await go(show, "hidden");
    await act(async () => answer(created));
    expect(router.push).not.toHaveBeenCalled();

    await go(show, "visible");
    expect(await screen.findByRole("link", { name: m.eligibility.openAgreement })).toBeTruthy();
    expect(dialog()).toBeNull();
  });

  it("draftCreated_hiddenAndShownAgainBeforeTheAnswer_movesToIt", async () => {
    const { show } = await draftOnce(units(free));

    await go(show, "hidden");
    await go(show, "visible");
    expect(router.push).not.toHaveBeenCalled();
    await act(async () => answer(created));
    expect(router.push.mock.calls).toEqual([["/workspace/brokerage-agreements/A1"]]);
  });
});
