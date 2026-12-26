import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeAll, describe, expect, it, vi } from "vitest";
import en from "@/i18n/messages/en.json";

import { toLeadUiError } from "../lib/lead-ui-error";
import { territoryProblem } from "../lib/territory-flags";

import { TerritoryAssignDialog } from "./territory-assign-dialog";
import { ProblemAlert } from "./territory-problem";

// jsdom has the dialog element but not its methods.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

describe("ProblemAlert", () => {
  it("says how long to wait when the server is busy (SV-485)", () => {
    const error = toLeadUiError({ ok: false, kind: "http", status: 503, code: "CHANGE_IN_PROGRESS", fieldErrors: [], retryAfterSeconds: 2 });
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <ProblemAlert problem={territoryProblem(error!)} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("alert").textContent).toContain("Wait 2 seconds, then try again.");
  });
});

describe("TerritoryAssignDialog", () => {
  it("still shows the person who was picked when the save was refused and the dialog stays open", async () => {
    const onSubmit = vi.fn(async () => undefined);
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <TerritoryAssignDialog
          territory={{ wardCode: "20194", wardName: "Hải Châu" }}
          eligible={{
            state: "ready",
            list: [
              { userId: "u-lan", fullName: "Lan Nguyen", roles: ["SALE"] },
              { userId: "u-minh", fullName: "Minh Tran", roles: ["SALE"] },
            ],
          }}
          busy={false}
          problem={null}
          onRetryEligible={vi.fn()}
          onSubmit={onSubmit}
          onUnchanged={vi.fn()}
          onClose={vi.fn()}
        />
      </NextIntlClientProvider>,
    );
    const select = screen.getByRole("combobox") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "u-minh" } });
    const submit = document.querySelector("button[type=submit]") as HTMLButtonElement;
    fireEvent.click(submit);
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledWith("u-minh", "Minh Tran"));
    await vi.waitFor(() => expect(submit.disabled).toBe(false));

    expect(select.value).toBe("u-minh");
  });
});
