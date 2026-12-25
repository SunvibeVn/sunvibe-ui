import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, expect, it } from "vitest";
import en from "@/i18n/messages/en.json";

import { inChecklist, pageController } from "./media-fixtures.test-support";
import { TakeoverDialog } from "./takeover-dialog";

const m = en.OwnerLeads.checklist.takeover;

// jsdom draws no dialog.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

it("takeoverDialog_theServerIsBusy_saysHowLongToWait_andKeepsWhatWasTyped (SV-485)", async () => {
  const error = { kind: "retry", busy: { unit: "seconds", count: 2 } } as const;
  render(inChecklist(<TakeoverDialog onClose={() => undefined} />, null, pageController({ takeOver: () => Promise.resolve({ kind: "failed", error }) })));
  const field = (label: string) => screen.getByLabelText<HTMLInputElement>(new RegExp(`^${label}`));
  fireEvent.change(field(m.reason), { target: { value: "The colleague is away" } });
  fireEvent.change(field(m.basisDate), { target: { value: "2026-10-23" } });
  fireEvent.change(field(m.basisText), { target: { value: "Agreed by phone" } });
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: m.save })));
  expect(screen.getByRole("alert").textContent).toContain("Wait 2 seconds, then try again.");
  expect(field(m.reason).value).toBe("The colleague is away");
});
