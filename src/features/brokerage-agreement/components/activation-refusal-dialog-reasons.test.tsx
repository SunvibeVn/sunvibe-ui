import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

// The edge only: the refusal call, so no request leaves the test.
vi.mock("../services/agreement-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/agreement-api")>()),
  refuseActivation: vi.fn(),
}));

import { refuseActivation } from "../services/agreement-api";

import { ActivationRefusalDialog } from "./activation-refusal-dialog";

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

const r = en.BrokerageAgreement.activation.refusal;
const NO_CONTENT: ApiResult<undefined> = { ok: true, status: 204, replayed: false, data: undefined };

function renderDialog() {
  const props = { onClose: vi.fn(), onRefused: vi.fn(), onChanged: vi.fn(), onReload: vi.fn(), onUnknown: vi.fn(() => Promise.resolve(true)) };
  const view = render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <ActivationRefusalDialog agreementId="A1" versionNo={2} dataVersion={7} {...props} />
    </NextIntlClientProvider>,
  );
  return { props, unmount: view.unmount };
}

const dialog = () => screen.getByRole("dialog", { name: "Refuse activation of version 2" });

describe("ActivationRefusalDialog, the four reasons (brokerage-agreement E05-S11, S11-D7, S11-P1, UF-5)", () => {
  beforeEach(() => {
    vi.mocked(refuseActivation).mockReset();
  });

  it("refusalDialog_fourReasons_newOnesSentAsChosen: four choices in order, none picked; RECORD_WRONG and OWNER_DENIED go as chosen", async () => {
    const shown = renderDialog();
    const labels = within(dialog())
      .getAllByRole("radio")
      .map((radio) => (radio as HTMLInputElement).closest("label")?.textContent);
    expect(labels).toEqual([r.DOCUMENT_DIFFERS, r.SIGNER_NOT_OWNER, r.RECORD_WRONG, r.OWNER_DENIED]);
    expect(r.RECORD_WRONG).toBe("The record differs from the signed document");
    expect(r.OWNER_DENIED).toBe("The owner says they did not sign it or agreed other terms");
    for (const radio of within(dialog()).getAllByRole("radio")) expect((radio as HTMLInputElement).checked).toBe(false);
    shown.unmount();

    for (const [label, reasonType] of [
      [r.RECORD_WRONG, "RECORD_WRONG"],
      [r.OWNER_DENIED, "OWNER_DENIED"],
    ] as const) {
      vi.mocked(refuseActivation).mockReset();
      vi.mocked(refuseActivation).mockResolvedValueOnce(NO_CONTENT);
      const { props, unmount } = renderDialog();

      fireEvent.click(within(dialog()).getByRole("radio", { name: label }));
      fireEvent.click(within(dialog()).getByRole("button", { name: r.submit }));

      await waitFor(() => expect(props.onRefused).toHaveBeenCalledTimes(1));
      expect(refuseActivation).toHaveBeenCalledTimes(1);
      expect(vi.mocked(refuseActivation).mock.calls[0]?.slice(0, 2)).toEqual([
        "A1",
        { expectedDataVersion: 7, versionNo: 2, reasonType, note: null },
      ]);
      unmount();
    }
  });
});
