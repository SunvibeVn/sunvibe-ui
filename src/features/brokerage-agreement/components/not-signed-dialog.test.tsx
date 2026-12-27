import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

// The edge only: the not-signed call, so no request leaves the test.
vi.mock("../services/agreement-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/agreement-api")>()),
  recordNotSigned: vi.fn(),
}));

import { recordNotSigned } from "../services/agreement-api";

import { NotSignedDialog } from "./not-signed-dialog";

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

const n = en.BrokerageAgreement.notSigned;
const AGREEMENT_ID = "01JF000000000000000000000A";
const SERVER_TEXT = "server text that is never shown";
const TITLE = "Owner did not sign version 2";

const recorded: ApiResult<undefined> = { ok: true, status: 204, replayed: false, data: undefined };
const http = (status: number, code: string, extra: { fields?: string[]; correlationId?: string } = {}): ApiResult<undefined> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: (extra.fields ?? []).map((field) => ({ field, message: SERVER_TEXT })),
  ...(extra.correlationId === undefined ? {} : { correlationId: extra.correlationId }),
});

function renderDialog() {
  const props = { onClose: vi.fn(), onRecorded: vi.fn(), onReload: vi.fn(), onUnknown: vi.fn(() => Promise.resolve(true)) };
  const view = render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <NotSignedDialog agreementId={AGREEMENT_ID} versionNo={2} dataVersion={7} {...props} />
    </NextIntlClientProvider>,
  );
  return { ...view, props };
}

const dialog = () => screen.getByRole("dialog", { name: TITLE });
const recordButton = () => within(dialog()).getByRole("button", { name: n.submit }) as HTMLButtonElement;
const reasonField = () => within(dialog()).getByLabelText(/^Reason/) as HTMLTextAreaElement;

/** Clicks "Record" once the last record has ended, and waits until this one has been sent and ended too. */
async function recordOnce() {
  const before = vi.mocked(recordNotSigned).mock.calls.length;
  await waitFor(() => expect(recordButton().disabled).toBe(false));
  fireEvent.click(recordButton());
  await waitFor(() => expect(recordNotSigned).toHaveBeenCalledTimes(before + 1));
  await waitFor(() => expect(recordButton().disabled).toBe(false));
}

describe("NotSignedDialog (brokerage-agreement E05-S11, US-2 AC-3, S11-D5, UF-3, UF-8)", () => {
  beforeEach(() => {
    vi.mocked(recordNotSigned).mockReset();
  });

  it("notSignedDialog_reasonOrNone_sentAsTyped: the dialog says what recording does; the reason is sent as typed, and none when left blank", async () => {
    vi.mocked(recordNotSigned).mockResolvedValue(recorded);
    const first = renderDialog();
    expect(within(dialog()).getByText("Version 2 ends without taking effect. You can then open a new draft.")).toBeTruthy();
    expect(reasonField().hasAttribute("maxlength")).toBe(false);
    fireEvent.change(reasonField(), { target: { value: "  The rent is too low. " } });
    fireEvent.click(recordButton());
    await waitFor(() => expect(first.props.onRecorded).toHaveBeenCalledTimes(1));
    expect(vi.mocked(recordNotSigned).mock.calls[0]).toEqual([
      AGREEMENT_ID,
      { expectedDataVersion: 7, versionNo: 2, reason: "  The rent is too low. " },
    ]);
    first.unmount();

    const second = renderDialog();
    fireEvent.change(reasonField(), { target: { value: "   " } });
    fireEvent.click(recordButton());
    await waitFor(() => expect(second.props.onRecorded).toHaveBeenCalledTimes(1));
    expect(vi.mocked(recordNotSigned).mock.calls[1]?.[1]).toStrictEqual({ expectedDataVersion: 7, versionNo: 2 });
  });

  it("notSignedDialog_reasonTooLongAsSent_onItsField: a reason over 500 characters as sent shows the length on its field, posts nothing and stays as typed; one that fits goes with one space for its line breaks (SV-326)", async () => {
    vi.mocked(recordNotSigned).mockResolvedValue(recorded);
    const { props } = renderDialog();
    const long = `${"a".repeat(250)}\n${"a".repeat(250)}`;
    fireEvent.change(reasonField(), { target: { value: long } });
    fireEvent.click(recordButton());
    expect(await within(dialog()).findByText("Enter at most 500 characters.")).toBeTruthy();
    expect(reasonField().getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(reasonField()));
    expect(within(dialog()).queryByRole("alert")).toBeNull();
    expect(reasonField().value).toBe(long);
    expect(recordNotSigned).not.toHaveBeenCalled();

    fireEvent.change(reasonField(), { target: { value: `${"a".repeat(250)}\n\n\n${"a".repeat(249)}` } });
    fireEvent.click(recordButton());
    await waitFor(() => expect(props.onRecorded).toHaveBeenCalledTimes(1));
    expect(vi.mocked(recordNotSigned).mock.calls[0]?.[1].reason).toBe(`${"a".repeat(250)} ${"a".repeat(249)}`);
  });

  it("notSignedDialog_doubleClick_oneRequest: submits and clicks before the dialog renders again send one request; Keep it is disabled meanwhile", async () => {
    let answer: (result: ApiResult<undefined>) => void = () => undefined;
    vi.mocked(recordNotSigned).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { props } = renderDialog();

    const formElement = recordButton().closest("form") as HTMLFormElement;
    act(() => {
      fireEvent.submit(formElement);
      fireEvent.submit(formElement);
    });
    fireEvent.click(recordButton());
    fireEvent.dblClick(recordButton());

    await waitFor(() => expect(recordNotSigned).toHaveBeenCalledTimes(1));
    expect(recordButton().disabled).toBe(true);
    const keep = within(dialog()).getByRole("button", { name: n.keep }) as HTMLButtonElement;
    expect(keep.disabled).toBe(true);
    fireEvent.click(keep);
    expect(props.onClose).not.toHaveBeenCalled();

    answer(recorded);
    await waitFor(() => expect(props.onRecorded).toHaveBeenCalledTimes(1));
    await act(async () => undefined);
    expect(recordNotSigned).toHaveBeenCalledTimes(1);
  });

  it("notSignedDialog_refusals_eachItsText: each refusal shows its text by code, the reason's on its field, a change made meanwhile with Reload; never the server's text", async () => {
    const { props } = renderDialog();
    fireEvent.change(reasonField(), { target: { value: "The rent is too low." } });
    const alertText = () => within(dialog()).getByRole("alert").textContent;

    vi.mocked(recordNotSigned).mockResolvedValueOnce(http(400, "VALIDATION_FAILED", { fields: ["reason"] }));
    await recordOnce();
    expect(within(dialog()).getByText(n.errors.badReason)).toBeTruthy();
    expect(reasonField().getAttribute("aria-invalid")).toBe("true");
    expect(within(dialog()).queryByRole("alert")).toBeNull();

    for (const [answer, text] of [
      [http(403, "AGREEMENT_ASSIGNEE_ONLY"), n.errors.notAssignee],
      [http(404, "NOT_FOUND"), n.errors.notFound],
      [http(500, "INTERNAL_ERROR", { correlationId: "corr-00000007" }), `${en.BrokerageAgreement.unsure.unknown}Support code: corr-00000007`],
    ] as const) {
      vi.mocked(recordNotSigned).mockResolvedValueOnce(answer);
      await recordOnce();
      expect(alertText()).toBe(text);
      expect(within(dialog()).queryByRole("button", { name: n.reload })).toBeNull();
    }

    for (const answer of [http(409, "AGREEMENT_NOT_AWAITING_PAPER_RECORD"), http(409, "CONCURRENT_MODIFICATION", { fields: ["expectedDataVersion"] })]) {
      vi.mocked(recordNotSigned).mockResolvedValueOnce(answer);
      await recordOnce();
      const alert = within(dialog()).getByRole("alert");
      expect(within(alert).getByText(n.errors.changed)).toBeTruthy();
      fireEvent.click(within(alert).getByRole("button", { name: n.reload }));
    }
    expect(props.onReload).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(SERVER_TEXT)).toBeNull();
    expect(props.onRecorded).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
  });
});
