import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

// The edge only: the record call, so no request leaves the test.
vi.mock("../services/agreement-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/agreement-api")>()),
  recordPhotoConsentWithdrawal: vi.fn(),
}));

import { vietnamToday } from "../lib/termination-form";
import { recordPhotoConsentWithdrawal } from "../services/agreement-api";

import { PhotoConsentWithdrawalDialog } from "./photo-consent-withdrawal-dialog";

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

const m = en.BrokerageAgreement.photoConsent;
const NOT_SAVED = "The change could not be saved.";
const NO_CONTENT: ApiResult<undefined> = { ok: true, status: 204, replayed: false, data: undefined };

type Extra = { fields?: string[]; correlationId?: string; retryAfterSeconds?: number };

const http = (status: number, code: string, { fields = [], ...rest }: Extra = {}): ApiResult<undefined> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: fields.map((field) => ({ field, message: "server text" })),
  ...rest,
});

function renderDialog() {
  const props = { onClose: vi.fn(), onDone: vi.fn(), onChanged: vi.fn(), onReload: vi.fn(), onUnknown: vi.fn(() => Promise.resolve(true)) };
  const view = render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <PhotoConsentWithdrawalDialog agreementId="A1" {...props} />
    </NextIntlClientProvider>,
  );
  return { ...props, view };
}

const dialog = () => screen.getByRole("dialog", { name: "Record a photo withdrawal" });
const radios = () => within(dialog()).getAllByRole("radio") as HTMLInputElement[];
const radio = (name: string) => within(dialog()).getByRole("radio", { name }) as HTMLInputElement;
const field = (label: string) => within(dialog()).getByLabelText(label) as HTMLInputElement;
const reportedOn = () => field("Reported on");
const channel = () => field("How the owner said it") as unknown as HTMLSelectElement;
const source = () => field(m.dialog.source);
const submitButton = () => within(dialog()).getByRole("button", { name: "Record the withdrawal" }) as HTMLButtonElement;
const cancelButton = () => within(dialog()).getByRole("button", { name: "Cancel" }) as HTMLButtonElement;
const bodies = () => vi.mocked(recordPhotoConsentWithdrawal).mock.calls.map((call) => call.slice(0, 2));

const BODY = { type: "INTERIOR", reportedOn: "2026-01-15", channel: "PHONE_CALL", source: "The owner called the office. The Sale called back." };

/** Fills the form; the source is typed on two lines, which its body sends as one. */
function fill() {
  fireEvent.click(radio("Interior and common areas"));
  fireEvent.change(reportedOn(), { target: { value: "2026-01-15" } });
  fireEvent.change(channel(), { target: { value: "PHONE_CALL" } });
  fireEvent.change(source(), { target: { value: "The owner called the office.\nThe Sale called back." } });
}

/** The form still shows what `fill` entered, and takes another press. */
function expectValuesKept() {
  expect(radio("Interior and common areas").checked).toBe(true);
  expect(reportedOn().value).toBe("2026-01-15");
  expect(channel().value).toBe("PHONE_CALL");
  expect(source().value).toBe("The owner called the office.\nThe Sale called back.");
  expect(submitButton().disabled).toBe(false);
  expect(cancelButton().disabled).toBe(false);
}

/** Submits the filled form once against `answer` and gives the message the dialog shows, once it has the focus. */
async function messageAfter(answer: ApiResult<undefined>) {
  vi.mocked(recordPhotoConsentWithdrawal).mockResolvedValueOnce(answer);
  fireEvent.click(submitButton());
  const alert = await within(dialog()).findByRole("alert");
  await waitFor(() => expect(document.activeElement).toBe(alert.closest('[tabindex="-1"]')));
  return alert;
}

describe("PhotoConsentWithdrawalDialog (brokerage-agreement US-7 AC-1, S9b-D13, S9b-D15, UF-4)", () => {
  beforeEach(() => {
    vi.mocked(recordPhotoConsentWithdrawal).mockReset();
  });

  it("photoConsentDialog_opened_todayAndNothingChosen: nothing is chosen, the date is today in Vietnam and goes no later, the source is empty and cuts no text; Cancel hands back and nothing is sent", () => {
    const props = renderDialog();
    const today = vietnamToday(new Date());

    expect(within(dialog()).getByRole("group", { name: "What the owner withdraws" })).toBeTruthy();
    expect(radios().map((input) => [input.closest("label")?.textContent, input.checked])).toEqual([
      ["Interior and common areas", false],
      ["Exterior (front, entrance, street view)", false],
      ["Both: no photos at all", false],
    ]);
    expect([reportedOn().value, reportedOn().min, reportedOn().max]).toEqual([today, "2000-01-01", today]);
    expect(channel().value).toBe("");
    expect(Array.from(channel().options).map((option) => option.textContent)).toEqual([
      "Choose how",
      "Phone call",
      "In person",
      "Message",
      "Email",
      "Other",
    ]);
    expect(source().value).toBe("");
    expect(source().hasAttribute("maxlength")).toBe(false);
    // What the record does and that it stays: beside the date it speaks of, and read out with it.
    const note = within(dialog()).getByText(m.dialog.scopeNote);
    expect(reportedOn().getAttribute("aria-describedby")?.split(" ")).toContain(note.id);

    fireEvent.click(cancelButton());
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(recordPhotoConsentWithdrawal).not.toHaveBeenCalled();
  });

  it("photoConsentDialog_emptyForm_fieldErrorsNoRequest: each value missing says so on its own field, the first of them takes the focus, and nothing is sent", async () => {
    renderDialog();
    fireEvent.change(reportedOn(), { target: { value: "" } });
    fireEvent.click(submitButton());

    expect(await within(dialog()).findByText("Choose what the owner withdraws.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(radio("Interior and common areas")));
    const messageOf = (control: HTMLElement) =>
      (control.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent);
    expect(messageOf(radio("Interior and common areas"))).toEqual(["Choose what the owner withdraws."]);
    expect(messageOf(reportedOn())).toContain("Enter a date from 1 Jan 2000 to today.");
    expect(messageOf(channel())).toEqual(["Choose how the owner said it."]);
    expect(messageOf(source())).toEqual(["Enter who reported it and how, in at most 500 characters."]);
    for (const control of [reportedOn(), channel(), source()]) expect(control.getAttribute("aria-invalid")).toBe("true");
    expect(within(dialog()).queryByRole("alert")).toBeNull();
    expect(recordPhotoConsentWithdrawal).not.toHaveBeenCalled();
  });

  it("photoConsentDialog_doubleClick_onePostWithTheBody: one request with exactly the four values while it runs, Cancel disabled meanwhile, a 204 hands back once and the form takes no other press", async () => {
    let answer: (result: ApiResult<undefined>) => void = () => undefined;
    vi.mocked(recordPhotoConsentWithdrawal).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const props = renderDialog();
    fill();

    const formElement = submitButton().closest("form") as HTMLFormElement;
    act(() => {
      fireEvent.submit(formElement);
      fireEvent.submit(formElement);
    });
    fireEvent.click(submitButton());
    fireEvent.dblClick(submitButton());

    await waitFor(() => expect(recordPhotoConsentWithdrawal).toHaveBeenCalledTimes(1));
    expect(bodies()).toStrictEqual([["A1", BODY]]);
    expect(cancelButton().disabled).toBe(true);

    answer(NO_CONTENT);
    await waitFor(() => expect(props.onDone).toHaveBeenCalledTimes(1));
    await act(async () => undefined);
    expect(submitButton().disabled).toBe(true);
    fireEvent.submit(formElement);
    await act(async () => undefined);
    expect(recordPhotoConsentWithdrawal).toHaveBeenCalledTimes(1);
    for (const handler of [props.onClose, props.onChanged, props.onReload]) expect(handler).not.toHaveBeenCalled();
  });

  it("photoConsentDialog_serverRefusesTheDate_onItsFieldValuesKept: a date or a source the server refuses says so on its field, in this page's words, and every value stays", async () => {
    vi.mocked(recordPhotoConsentWithdrawal).mockResolvedValueOnce(http(400, "VALIDATION_FAILED", { fields: ["reportedOn"] }));
    renderDialog();
    fill();
    fireEvent.click(submitButton());

    expect(await within(dialog()).findByText("Enter a date from 1 Jan 2000 to today.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(reportedOn()));
    expect(reportedOn().getAttribute("aria-invalid")).toBe("true");
    expectValuesKept();

    vi.mocked(recordPhotoConsentWithdrawal).mockResolvedValueOnce(http(400, "VALIDATION_FAILED", { fields: ["source"] }));
    fireEvent.click(submitButton());
    expect(await within(dialog()).findByText("This text cannot be saved. Remove special characters.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(source()));
    expect(reportedOn().getAttribute("aria-invalid")).not.toBe("true");
    expectValuesKept();
    expect(within(dialog()).queryByText("server text")).toBeNull();
    expect(within(dialog()).queryByRole("alert")).toBeNull();
  });

  it("photoConsentDialog_sharedOutcomes_theirMessages: a change at the same time, an agreement gone and a refusal without its own text read as in the stop dialogs, with the values kept", async () => {
    const props = renderDialog();
    fill();

    const concurrent = await messageAfter(http(409, "CONCURRENT_MODIFICATION"));
    expect(concurrent.textContent).toBe("Something changed at the same time.Reload");
    fireEvent.click(within(concurrent).getByRole("button", { name: "Reload" }));
    expect(props.onReload).toHaveBeenCalledTimes(1);
    props.view.unmount();

    for (const [answer, text] of [
      [http(404, "NOT_FOUND"), "This agreement is not available."],
      [http(413, "PAYLOAD_TOO_LARGE", { correlationId: "c-5" }), `${NOT_SAVED}Support code: c-5`],
      [http(400, "VALIDATION_FAILED", { fields: ["agreementId"] }), NOT_SAVED],
    ] as const) {
      const next = renderDialog();
      fill();
      expect((await messageAfter(answer)).textContent).toBe(text);
      expectValuesKept();
      for (const handler of [next.onDone, next.onChanged, next.onReload]) expect(handler).not.toHaveBeenCalled();
      next.view.unmount();
    }
  });

  it("photoConsentDialog_typedValues_neverInStorageOrAddress: what the owner said stays in the dialog: typing, a refused and a stored record write no storage and leave the address as it was (BR-17)", async () => {
    const spies = [
      vi.spyOn(Storage.prototype, "setItem"),
      vi.spyOn(window.history, "pushState"),
      vi.spyOn(window.history, "replaceState"),
    ];
    const address = window.location.href;
    try {
      const { onDone } = renderDialog();
      fill();
      await messageAfter(http(409, "CONCURRENT_MODIFICATION"));
      expectValuesKept();
      vi.mocked(recordPhotoConsentWithdrawal).mockResolvedValueOnce(NO_CONTENT);
      fireEvent.click(submitButton());
      await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));

      expect(bodies()).toEqual([["A1", BODY], ["A1", BODY]]);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
      expect({ local: localStorage.length, session: sessionStorage.length }).toEqual({ local: 0, session: 0 });
      expect(window.location.href).toBe(address);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("photoConsentDialog_changed_codeHandedOn: a refused record hands its code to the page once and the form takes no other press", async () => {
    vi.mocked(recordPhotoConsentWithdrawal).mockResolvedValueOnce(http(409, "AGREEMENT_ENDED"));
    const props = renderDialog();
    fill();
    fireEvent.click(submitButton());

    await waitFor(() => expect(props.onChanged).toHaveBeenCalledTimes(1));
    expect(props.onChanged).toHaveBeenCalledWith("AGREEMENT_ENDED");
    await waitFor(() => expect(cancelButton().disabled).toBe(true));
    fireEvent.submit(submitButton().closest("form") as HTMLFormElement);
    await act(async () => undefined);
    expect(recordPhotoConsentWithdrawal).toHaveBeenCalledTimes(1);
    expect(props.onDone).not.toHaveBeenCalled();
    expect(within(dialog()).queryByRole("alert")).toBeNull();
  });

  it("photoConsentDialog_busy_waitShownSameBodyAgain: a server busy with another change says how long to wait and nothing about a record; a second press sends the same body", async () => {
    const props = renderDialog();
    fill();

    const alert = await messageAfter(http(503, "CHANGE_IN_PROGRESS", { retryAfterSeconds: 2, correlationId: "c-3" }));
    expect(alert.textContent).toBe("The server could not take this request just now. Wait 2 seconds, then try again.");
    expect(within(alert).queryByRole("button")).toBeNull();
    expectValuesKept();

    vi.mocked(recordPhotoConsentWithdrawal).mockResolvedValueOnce(NO_CONTENT);
    fireEvent.click(submitButton());
    await waitFor(() => expect(props.onDone).toHaveBeenCalledTimes(1));
    expect(bodies()).toStrictEqual([
      ["A1", BODY],
      ["A1", BODY],
    ]);
    await waitFor(() => expect(within(dialog()).queryByRole("alert")).toBeNull());
  });

  it("photoConsentDialog_unknown_pageReadValuesKept: after no answer and after a server error the dialog says nobody can tell whether it was saved, never that it was not, once the page has looked for the record it sent", async () => {
    const props = renderDialog();
    fill();

    const lost = await messageAfter({ ok: false, kind: "network" });
    expect(lost.textContent).toBe(en.BrokerageAgreement.unsure.unknown);
    expectValuesKept();

    vi.mocked(recordPhotoConsentWithdrawal).mockResolvedValueOnce(http(500, "INTERNAL_ERROR", { correlationId: "c-9" }));
    await waitFor(() => expect(submitButton().disabled).toBe(false));
    fireEvent.click(submitButton());
    expect(await within(dialog()).findByText("Support code: c-9")).toBeTruthy();
    expect(within(dialog()).getByText(en.BrokerageAgreement.unsure.unknown)).toBeTruthy();
    expect(within(dialog()).queryByText(NOT_SAVED)).toBeNull();
    expectValuesKept();
    expect(props.onUnknown.mock.calls).toEqual([[BODY], [BODY]]);
    expect(props.onReload).not.toHaveBeenCalled();
    expect(props.onDone).not.toHaveBeenCalled();
    expect(recordPhotoConsentWithdrawal).toHaveBeenCalledTimes(2);
  });

  it("photoConsentDialog_unknownAndPageNotRead_reloadLooksForTheRecordSent: nothing goes again before the page was read; Reload looks for the record as it was sent, whatever was typed since", async () => {
    const props = renderDialog();
    props.onUnknown.mockResolvedValue(false);
    fill();

    const alert = await messageAfter({ ok: false, kind: "network" });
    expect(alert.textContent).toBe(`${en.BrokerageAgreement.unsure.unread}Reload`);
    expect(submitButton().disabled).toBe(true);
    fireEvent.submit(submitButton().closest("form") as HTMLFormElement);
    await act(async () => undefined);
    expect(recordPhotoConsentWithdrawal).toHaveBeenCalledTimes(1);

    fireEvent.change(source(), { target: { value: "Another word." } });
    props.onUnknown.mockResolvedValue(true);
    fireEvent.click(within(dialog()).getByRole("button", { name: "Reload" }));
    expect(await within(dialog()).findByText(en.BrokerageAgreement.unsure.unknown)).toBeTruthy();
    expect(props.onUnknown.mock.calls).toEqual([[BODY], [BODY]]);
    await waitFor(() => expect(submitButton().disabled).toBe(false));
    expect(source().value).toBe("Another word.");
  });
});
