import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";

import { checklistDraftKey, writeChecklistDraft } from "../../lib/checklist/checklist-draft";
import { contextOf } from "../../lib/checklist/correction-rule";
import { emptyContent, P1, viewOf } from "../../lib/checklist/fixtures.test-support";
import { NO_LOCKS } from "../../lib/checklist/page-state";
import { spaceCodes } from "../../lib/checklist/readiness-view";
import { unitKey } from "../../lib/checklist/units";

import { type ChecklistController, ChecklistProvider, type CommandOutcome } from "./checklist-context";
import { pageController } from "./media-fixtures.test-support";
import { SubmitPanel } from "./submit-panel";

const VIEW = viewOf(emptyContent("PARTS"), 1, {
  readiness: { submissionAvailable: true, missing: [], unconfirmedTerms: [], warnings: [] },
});
const texts = en.OwnerLeads.checklist.submit;

const page = (overrides: Partial<ChecklistController> = {}) =>
  pageController({ view: VIEW, ctx: contextOf(VIEW), locks: NO_LOCKS, spaceCodes: spaceCodes(VIEW), ...overrides });

const inPage = (controller: ChecklistController) => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
    <ChecklistProvider value={controller}>
      <SubmitPanel />
    </ChecklistProvider>
  </NextIntlClientProvider>
);

/** A layout note of G3, typed and not saved. */
function typeNote(controller: ChecklistController) {
  const key = checklistDraftKey({ ...controller, group: "dimensions" });
  tabDrafts.set(key, writeChecklistDraft(1, { [unitKey.spaceField("dimensions", P1, "layoutNote")]: "Two rooms" }, []));
}

const pressSubmit = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: texts.button })));

beforeEach(() => {
  tabDrafts.resetFor(null);
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
  };
});
afterEach(() => tabDrafts.resetFor(null));

describe("SubmitPanel, the warning and the send (survey-checklist submission 6.1)", () => {
  it("submitDialog_unsavedEdit_warns", async () => {
    const controller = page();
    typeNote(controller);
    render(inPage(controller));
    await pressSubmit();
    expect(within(await screen.findByRole("dialog")).queryByText(texts.dialog.unsaved)).not.toBeNull();
  });

  it("submitDialog_nothingUnsaved_noWarning", async () => {
    render(inPage(page()));
    await pressSubmit();
    expect(within(await screen.findByRole("dialog")).queryByText(texts.dialog.unsaved)).toBeNull();
  });

  it("submitConfirm_pressedTwice_sendsOnce", async () => {
    const submit = vi.fn(() => new Promise<CommandOutcome>(() => undefined));
    render(inPage(page({ submit })));
    await pressSubmit();
    const confirm = within(await screen.findByRole("dialog")).getByRole("button", { name: texts.dialog.confirm });
    await act(async () => {
      fireEvent.click(confirm);
      fireEvent.click(confirm);
    });
    await waitFor(() => expect(submit).toHaveBeenCalled());
    expect(submit).toHaveBeenCalledTimes(1);
  });
});
