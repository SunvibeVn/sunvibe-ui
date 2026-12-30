import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { ActivationModel } from "../lib/activation-model";

// The edge only: the activation and refusal calls, so no request leaves the test.
vi.mock("../services/agreement-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/agreement-api")>()),
  activate: vi.fn(),
  refuseActivation: vi.fn(),
}));

import { activate, refuseActivation } from "../services/agreement-api";

import { ActivationForm } from "./activation-form";

// jsdom has the dialog element but not its methods (see agreement-draft-dialog.test.tsx).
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

const act_ = en.BrokerageAgreement.activation;
const STATEMENT_TEXT = "I compared every term of version 2 with the signed document.\nThe owner signed it in person.";

const MODEL: Extract<ActivationModel, { kind: "decide" }> = {
  kind: "decide",
  versionNo: 2,
  recordedAt: "2026-11-17T03:15:00Z",
  activateBy: "2026-12-01T03:15:00Z",
  statementVersion: "brokerage-activation-2026-12",
  statementText: STATEMENT_TEXT,
  freeFee: null,
  paperRecord: {
    documentTypeKey: "paperRecord.CONTRACT",
    number: "HDMG-2026/014",
    signedOnText: "16 Nov 2026",
    ownerSignatoryName: "Tran Thi B",
    sunvibeSignatory: { name: "Nguyen Van A", title: "Director" },
  },
};

/** A version the owner confirmed online before signed agreements were recorded (S11-D16, E-19). */
const OLD_PATH: Extract<ActivationModel, { kind: "refuseOnly" }> = {
  kind: "refuseOnly",
  versionNo: 2,
  ownerAnsweredAt: "2026-11-17T03:15:00Z",
  activateBy: "2026-12-01T03:15:00Z",
};

const NO_CONTENT: ApiResult<undefined> = { ok: true, status: 204, replayed: false, data: undefined };
const http = (status: number, code: string, extra: { fields?: string[]; correlationId?: string } = {}): ApiResult<undefined> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: (extra.fields ?? []).map((field) => ({ field, message: "server text" })),
  ...(extra.correlationId === undefined ? {} : { correlationId: extra.correlationId }),
});

function renderForm(model: Extract<ActivationModel, { kind: "decide" | "refuseOnly" }> = MODEL) {
  const props = { onDecided: vi.fn(), onChanged: vi.fn(), onReload: vi.fn(), onUnknown: vi.fn(() => Promise.resolve(true)) };
  const view = render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <ActivationForm agreementId="A1" dataVersion={7} model={model} {...props} />
    </NextIntlClientProvider>,
  );
  return { ...props, ...view };
}

const section = () => screen.getByRole("region", { name: act_.title });
const field = (label: string) => within(section()).getByLabelText(label) as HTMLInputElement;
const statementBox = () => within(section()).getByRole("checkbox", { name: act_.statementBox }) as HTMLInputElement;
const activateButton = () => within(section()).getByRole("button", { name: act_.activate }) as HTMLButtonElement;

/** Types the time of the call (a Vietnam wall time to the minute, A-2) and ticks the statement. */
function fill(values: { calledAt?: string } = {}) {
  fireEvent.change(field(act_.calledAt), { target: { value: values.calledAt ?? "2026-11-20T09:30" } });
  if (!statementBox().checked) fireEvent.click(statementBox());
}

/** Activates once the last request has ended, and waits until this one has ended too. */
async function activateOnce(answer: ApiResult<undefined>) {
  vi.mocked(activate).mockResolvedValueOnce(answer);
  const before = vi.mocked(activate).mock.calls.length;
  await waitFor(() => expect(activateButton().disabled).toBe(false));
  fireEvent.click(activateButton());
  await waitFor(() => expect(activate).toHaveBeenCalledTimes(before + 1));
  await waitFor(() => expect(activateButton().disabled).toBe(false));
}

describe("ActivationForm (brokerage-agreement E05-S6, S6-D1, S6-D3, S6-D22, UF-1)", () => {
  beforeEach(() => {
    vi.mocked(activate).mockReset();
    vi.mocked(refuseActivation).mockReset();
  });

  it("activationForm_render_recordedLineCallTimeAndStatement: the recorded line with its deadline, the call field, the statement and its box; Activate stays disabled until it is ticked", () => {
    renderForm();

    expect(within(section()).getByRole("heading", { name: act_.title })).toBeTruthy();
    expect(within(section()).getByText(/^The signed agreement of version 2 was recorded on /).textContent).toMatch(
      /^The signed agreement of version 2 was recorded on Nov 17, 2026.*10:15.*\. Activate it by Dec 1, 2026.*10:15.*\.$/,
    );
    expect(field(act_.calledAt).value).toBe("");
    expect(field(act_.calledAt).type).toBe("datetime-local");
    expect(within(section()).getByText(/^I compared every term of version 2/).textContent).toBe(STATEMENT_TEXT);
    expect(statementBox().checked).toBe(false);
    expect(activateButton().disabled).toBe(true);
    expect(within(section()).queryByText(/^Check against the signed document/)).toBeNull();

    fireEvent.click(statementBox());
    expect(activateButton().disabled).toBe(false);

    fireEvent.click(within(section()).getByRole("button", { name: act_.refuse }));
    expect(screen.getByRole("dialog", { name: "Refuse activation of version 2" })).toBeTruthy();
    expect(refuseActivation).not.toHaveBeenCalled();
  });

  it("activationForm_afterAnError_theStatementStaysTicked: the box and the time of the call still show what the next press sends", async () => {
    renderForm();
    fill();
    await activateOnce({ ok: false, kind: "network" });
    expect(statementBox().checked).toBe(true);
    expect(field(act_.calledAt).value).toBe("2026-11-20T09:30");
  });

  it("activationForm_freeFee_checkLineRenderedAsText: a free fee shows the check line above the fields, its reason as text only", () => {
    const first = renderForm({ ...MODEL, freeFee: { reason: "First unit with Sunvibe" } });
    const line = within(section()).getByText(/^Check against the signed document/);
    expect(line.textContent).toBe(
      "Check against the signed document: the brokerage fee of version 2 is free of charge. Reason: First unit with Sunvibe.",
    );
    // Above the fields.
    expect(line.compareDocumentPosition(field(act_.calledAt)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    first.unmount();

    const markup = renderForm({ ...MODEL, freeFee: { reason: "<b>x</b>" } });
    expect(within(section()).getByText(/^Check against the signed document/).textContent).toContain("Reason: <b>x</b>.");
    expect(markup.container.querySelector("b")).toBeNull();
    markup.unmount();

    renderForm({ ...MODEL, freeFee: { reason: null } });
    expect(within(section()).getByText(/^Check against the signed document/).textContent).toBe(act_.freeFeeNoReason.replace("{number}", "2"));
  });

  it("activationForm_activate_oneRequestOnDoubleClick: a double click sends one request with the statement version, the data version and the call time; a 204 hands back once", async () => {
    let answer: (result: ApiResult<undefined>) => void = () => undefined;
    vi.mocked(activate).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const props = renderForm();
    fill({ calledAt: "2026-11-20T09:30" });

    const formElement = activateButton().closest("form") as HTMLFormElement;
    act(() => {
      fireEvent.submit(formElement);
      fireEvent.submit(formElement);
    });
    fireEvent.click(activateButton());
    fireEvent.dblClick(activateButton());

    await waitFor(() => expect(activate).toHaveBeenCalledTimes(1));
    expect(vi.mocked(activate).mock.calls[0]?.slice(0, 2)).toEqual([
      "A1",
      {
        expectedDataVersion: 7,
        versionNo: 2,
        statementVersion: "brokerage-activation-2026-12",
        ownerCalledAt: "2026-11-20T09:30:00+07:00",
      },
    ]);

    answer(NO_CONTENT);
    await waitFor(() => expect(props.onDecided).toHaveBeenCalledTimes(1));
    await act(async () => undefined);
    expect(activate).toHaveBeenCalledTimes(1);
    expect(props.onChanged).not.toHaveBeenCalled();
  });

  it("activationForm_refusals_texts: client checks block the request; each refusal shows its text by code, a field's on the field; a changed state hands back; no text holds a typed value", async () => {
    const props = renderForm();
    const alertText = () => within(section()).getByRole("alert").textContent;

    // The browser's checks: nothing is sent while one fails.
    fireEvent.click(statementBox());
    fireEvent.click(activateButton());
    await waitFor(() => expect(within(section()).getByText(act_.errors.calledAt)).toBeTruthy());
    expect(field(act_.calledAt).getAttribute("aria-invalid")).toBe("true");
    expect(activate).not.toHaveBeenCalled();

    fill();
    for (const [answer, text] of [
      [http(403, "AGREEMENT_ACTIVATOR_NOT_INDEPENDENT"), act_.errors.notIndependent],
      [http(409, "AGREEMENT_VERSION_PERIOD_ENDED"), act_.errors.periodEnded],
      [http(409, "AGREEMENT_NOT_ELIGIBLE", { fields: ["reasonGroups.BASIS"] }), `${act_.errors.notEligible}${en.BrokerageAgreement.eligibility.reasons.BASIS}`],
      [http(404, "NOT_FOUND"), act_.errors.notFound],
      [http(403, "FORBIDDEN"), act_.errors.notFound],
      [http(500, "INTERNAL_ERROR", { correlationId: "c-9" }), `${en.BrokerageAgreement.unsure.unknown}Support code: c-9`],
      [http(400, "MALFORMED_REQUEST", { correlationId: "c-8" }), `${act_.errors.failed}Support code: c-8`],
    ] as const) {
      await activateOnce(answer);
      expect(alertText()).toBe(text);
    }

    await activateOnce(http(400, "VALIDATION_FAILED", { fields: ["ownerCalledAt"] }));
    expect(within(section()).getByText(act_.errors.calledAt)).toBeTruthy();
    expect(field(act_.calledAt).getAttribute("aria-invalid")).toBe("true");
    expect(within(section()).queryByRole("alert")).toBeNull();

    await activateOnce(http(409, "CONCURRENT_MODIFICATION"));
    expect(alertText()).toContain(act_.errors.concurrent);
    fireEvent.click(within(section()).getByRole("button", { name: act_.reload }));
    expect(props.onReload).toHaveBeenCalledTimes(1);

    await activateOnce(http(409, "AGREEMENT_NOT_AWAITING_ACTIVATION"));
    await activateOnce(http(409, "AGREEMENT_STATEMENT_OUTDATED"));
    expect(props.onChanged).toHaveBeenCalledTimes(2);
    expect(props.onDecided).not.toHaveBeenCalled();

    // The page shows no server text and no value the manager typed outside the fields (brokerage-agreement BR-17).
    const shown = section().textContent ?? "";
    for (const typed of ["server text", "2026-11-20T09:30"]) expect(shown).not.toContain(typed);
  });

  it("activationForm_paperRecord_panelAndNotReachedHint: the record's values read-only, no document field, and the hint not to refuse an owner who could not be reached", () => {
    renderForm();

    const panel = within(section()).getByRole("group", { name: en.BrokerageAgreement.paperRecord.document });
    expect(Array.from(panel.querySelectorAll("dd")).map((value) => value.textContent)).toEqual([
      "Contract",
      "HDMG-2026/014",
      "16 Nov 2026",
      "Tran Thi B",
      "Nguyen Van A, Director",
    ]);
    expect(panel.querySelectorAll("input")).toHaveLength(0);
    // The call field is the only field: no document value is typed (UF-4).
    expect(Array.from(section().querySelectorAll("input")).map((input) => input.type)).toEqual(["datetime-local", "checkbox"]);
    expect(within(section()).getByText(/^Could not reach the owner\? /).textContent).toMatch(
      /^Could not reach the owner\? Do not refuse: try again before Dec 1, 2026.*10:15.*\.$/,
    );
  });

  it("activationForm_refuseOnly_oldPathLineAndRefuse: an old-path version shows its line and Refuse activation only: no call field, no statement, no Activate", () => {
    renderForm(OLD_PATH);

    expect(within(section()).getByText(/^The owner confirmed version 2 online on /).textContent).toMatch(
      /^The owner confirmed version 2 online on Nov 17, 2026.*10:15.*, before signed agreements were recorded\. It cannot be activated: refuse it, or it lapses on Dec 1, 2026.*10:15.*\.$/,
    );
    expect(section().querySelectorAll("input")).toHaveLength(0);
    expect(within(section()).queryByRole("button", { name: act_.activate })).toBeNull();
    expect(within(section()).queryByText(/^Could not reach the owner\? /)).toBeNull();

    fireEvent.click(within(section()).getByRole("button", { name: act_.refuse }));
    expect(screen.getByRole("dialog", { name: "Refuse activation of version 2" })).toBeTruthy();
    expect(activate).not.toHaveBeenCalled();
  });

  it("activationForm_paperVersion_numberToCallBeforeTheCallTime: which number to call, and where the landlord's record shows it, is said before the time of the call (E05-S12, UF-2)", () => {
    renderForm();

    const hint = within(section()).getByText(act_.numberToCall);
    expect(hint.compareDocumentPosition(field(act_.calledAt)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("activationForm_oldOnlinePath_noNumberToCall: a version the owner confirmed online says no number to call, as nobody calls there (E05-S12, UF-2)", () => {
    renderForm(OLD_PATH);

    expect(within(section()).getByText(/^The owner confirmed version 2 online on /)).toBeTruthy();
    expect(within(section()).queryByText(act_.numberToCall)).toBeNull();
  });

  it("activationForm_paperRecordRequired_textAndChanged: a version with no recorded signed agreement shows its text and hands back for a reread", async () => {
    const props = renderForm();
    fill();

    await activateOnce(http(409, "AGREEMENT_PAPER_RECORD_REQUIRED"));
    expect(within(section()).getByRole("alert").textContent).toBe(act_.errors.paperRecordRequired);
    expect(props.onChanged).toHaveBeenCalledTimes(1);
    expect(props.onChanged).toHaveBeenCalledWith("activation.errors.paperRecordRequired");
    expect(props.onDecided).not.toHaveBeenCalled();
  });

  it("activationForm_feeNames_namesTheFees: a version with an old English fee name says which fees and what to do instead, and takes the focus; the page is not read again (D9-20)", async () => {
    const props = renderForm();
    fill();

    await activateOnce(http(409, "AGREEMENT_FEE_NAME_NOT_ALLOWED", { fields: ["terms.mandatoryFees[1].name"] }));
    const alert = within(section()).getByRole("alert");
    expect(alert.textContent).toBe(
      "This version names fee 2 with an old English name, so it cannot be activated. Refuse the activation or let it lapse; the Sale then drafts a new version with Vietnamese names.",
    );
    await waitFor(() => expect(document.activeElement).toBe(alert.closest('[tabindex="-1"]')));
    expect(within(alert).queryByRole("button")).toBeNull();
    for (const handler of [props.onDecided, props.onChanged, props.onReload]) expect(handler).not.toHaveBeenCalled();
  });
});
