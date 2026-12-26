import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { type ReactNode, useCallback, useState } from "react";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";

const BUSY = vi.hoisted(() => ({ ok: false as const, kind: "http" as const, status: 503, code: "CHANGE_IN_PROGRESS", fieldErrors: [], retryAfterSeconds: 2 }));
vi.mock("../../services/checklists-api", async (importOriginal) => ({ ...(await importOriginal<object>()), requalifyChecklist: vi.fn(async () => BUSY) }));

import { requalifyChecklist } from "../../services/checklists-api";

import { RequalifyDialog } from "./requalify-dialog";
import { SurveyMessage } from "./survey-message";
import { type SurveyPanelController, SurveyPanelProvider } from "./survey-panel-context";
import { useSurveyCommand } from "./use-survey-command";

const m = en.OwnerLeads.survey;
const WAIT = "Wait 2 seconds, then try again.";
const reload = vi.fn(async () => true);
const PANEL = { userId: "u-1", leadId: "L1", reload, leaveToList: () => undefined } as unknown as SurveyPanelController;
/** The page's command lock draws the dialog again, as the real page does; without it React's reset of the form shows. */
function Page({ children }: { children: ReactNode }) {
  const [busy, setLock] = useState(false);
  const setBusy = useCallback((_source: string, next: boolean) => setLock(next), []);
  return <SurveyPanelProvider value={{ ...PANEL, busy, setBusy }}>{children}</SurveyPanelProvider>;
}
const show = (children: ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <Page>{children}</Page>
    </NextIntlClientProvider>,
  );
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

beforeAll(() => {
  // jsdom has no layout to scroll, and the dialog element without its methods.
  Element.prototype.scrollIntoView = () => undefined;
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});
beforeEach(() => {
  tabDrafts.resetFor(null);
  reload.mockClear();
});

/** What the six dialogs of a visit share: the command and its message. */
function Command() {
  const { state, dispatch } = useSurveyCommand({ check: () => ({}), send: async () => BUSY, fields: {}, onSaved: () => undefined });
  return (
    <form action={dispatch}>
      {state.message !== null && <SurveyMessage value={state.message} />}
      <button type="submit">Send</button>
    </form>
  );
}

it("surveyCommand_theServerIsBusy_saysHowLongToWait (SV-485)", async () => {
  show(<Command />);
  await press("Send");
  expect(screen.getByRole("alert").textContent).toContain(WAIT);
  expect(reload).not.toHaveBeenCalled();
});

it("requalifyDialog_theServerIsBusy_saysHowLongToWait_readsAgain_andKeepsWhatWasTyped (SV-485)", async () => {
  show(<RequalifyDialog target={{ checklistId: "C1", expectedVersion: 4 }} read held={false} onClose={() => undefined} onSaved={() => undefined} />);
  const typed: [string, string][] = [];
  for (const field of document.querySelectorAll<HTMLSelectElement | HTMLInputElement | HTMLTextAreaElement>("select, textarea, input:not([type=checkbox])")) {
    const value = field instanceof HTMLSelectElement ? field.options[1].value : field.type === "date" ? "2026-01-05" : "Typed text";
    fireEvent.change(field, { target: { value } });
    typed.push([field.id, value]);
  }
  fireEvent.click(screen.getByRole("checkbox"));
  await press(m.requalifyDialog.submit);
  expect(requalifyChecklist).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("alert").textContent).toContain(WAIT);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(typed.map(([id]) => [id, (document.getElementById(id) as HTMLInputElement).value])).toEqual(typed);
});
