import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionSnapshot } from "@/features/auth/client";
import { tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";

import { contextOf } from "../../lib/checklist/correction-rule";
import { A, emptyContent, viewOf } from "../../lib/checklist/fixtures.test-support";
import { NO_LOCKS } from "../../lib/checklist/page-state";
import type { ChecklistView } from "../../types";

vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  useSession: (): SessionSnapshot => ({ status: "signed-in", user: { userId: A } }) as SessionSnapshot,
}));

import { type ChecklistController, ChecklistProvider, type CommandOutcome } from "./checklist-context";
import { DimensionsPanel } from "./dimensions-panel";

const VIEW = viewOf(emptyContent("PARTS"));
const noop = () => undefined;
const unused = () => Promise.reject(new Error("not part of this test"));

/** The checklist page around one group panel (G3: per space P1 and P2, each with a layout note). */
function controller(overrides: Partial<ChecklistController> = {}): ChecklistController {
  const view = overrides.view ?? VIEW;
  return {
    userId: A,
    leadId: view.leadId ?? "",
    checklistId: view.id ?? "",
    view,
    ctx: contextOf(view),
    rules: { today: "2026-10-23", arrivalDate: "2026-10-23", viewerUserId: A },
    locks: NO_LOCKS,
    earlier: null,
    notKept: {},
    clearNotKept: noop,
    message: null,
    save: unused,
    takeOver: unused,
    submit: unused,
    decide: unused,
    fail: () => Promise.resolve(false),
    reload: () => Promise.resolve(undefined),
    accessLost: 0,
    ...overrides,
  };
}

const inPage = (page: ChecklistController) => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
    <ChecklistProvider value={page}>
      <DimensionsPanel />
    </ChecklistProvider>
  </NextIntlClientProvider>
);

const panel = () => screen.getByRole("region", { name: /^G3/ });
/** The panel's only status: the E2E suites read it as one element. */
const status = () => within(panel()).getByRole("status").textContent;
const saveButton = () => within(panel()).getByRole<HTMLButtonElement>("button", { name: "Save" });
const note = (space: 0 | 1) => within(panel()).getAllByRole<HTMLTextAreaElement>("textbox", { name: /^Layout/ })[space];
const type = (space: 0 | 1, value: string) => fireEvent.change(note(space), { target: { value } });
const press = (button: HTMLElement) => act(async () => void fireEvent.click(button));

/** A panel whose save answers `outcome`. */
function openPanel(outcome: CommandOutcome = { kind: "saved" }, overrides: Partial<ChecklistController> = {}) {
  const save = vi.fn(() => Promise.resolve(outcome));
  const page = controller({ save: save as ChecklistController["save"], ...overrides });
  return { save, page, ...render(inPage(page)) };
}

beforeEach(() => tabDrafts.resetFor(null));
afterEach(() => tabDrafts.resetFor(null));

describe("GroupPanel (survey-checklist spec 6.2, 6.3)", () => {
  it("says whether the group is saved, by whom, or holds unsaved changes", () => {
    const saved: ChecklistView = {
      ...VIEW,
      groups: {
        ...VIEW.groups,
        dimensions: { ...VIEW.groups?.dimensions, updatedAt: "2026-10-23T04:05:00Z", updatedByName: "Anh Sale" },
      },
    };
    const { unmount } = openPanel();
    expect(status()).toBe("Not saved yet");
    expect(saveButton().disabled).toBe(true);

    type(0, "Two rooms in a row");
    expect(status()).toBe("Unsaved changes");
    expect(saveButton().disabled).toBe(false);
    unmount();
    tabDrafts.resetFor(null);

    openPanel(undefined, { view: saved });
    expect(status()).toMatch(/^Saved .*11:05.* by Anh Sale$/);
  });

  it("sends the group once with the version on screen, and a saved group has no unsaved change", async () => {
    let answer: (outcome: CommandOutcome) => void = noop;
    const save = vi.fn(() => new Promise<CommandOutcome>((resolve) => (answer = resolve)));
    render(inPage(controller({ save: save as unknown as ChecklistController["save"] })));
    type(1, "Attic room");
    const button = saveButton();
    // A double click in one frame: the button has not been disabled yet at the second one.
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });

    expect(save).toHaveBeenCalledTimes(1);
    const [group, body, cascade] = save.mock.calls[0] as unknown as [string, { expectedVersion: number; content: { spaces: { layoutNote: string | null }[] } }, boolean];
    expect([group, body.expectedVersion, cascade]).toEqual(["dimensions", 1, false]);
    expect(body.content.spaces.map((space) => space.layoutNote)).toEqual([null, "Attic room"]);
    expect(status()).toBe("Saving…");

    await act(async () => answer({ kind: "saved" }));
    expect(status()).toBe("Not saved yet");
    expect(saveButton().disabled).toBe(true);
  });

  it("a problem the page finds is shown at its field and nothing is sent", async () => {
    const { save } = openPanel();
    type(1, "x".repeat(1001));
    await press(saveButton());

    expect(save).not.toHaveBeenCalled();
    expect(status()).toBe("Not saved: check the marked fields.");
    expect(note(1).getAttribute("aria-invalid")).toBe("true");
    expect(note(0).hasAttribute("aria-invalid")).toBe(false);
  });

  it("a field the server refused is marked, and the typed text stays", async () => {
    openPanel({ kind: "failed", error: { kind: "validation", fieldErrors: { "content.spaces.1.layoutNote": "x" } } });
    type(1, "Attic room");
    await press(saveButton());

    expect(status()).toBe("Not saved: some details are not valid.");
    expect(note(1).getAttribute("aria-invalid")).toBe("true");
    expect(note(1).value).toBe("Attic room");
  });

  it("a lost connection asks to save again; the edits stay", async () => {
    openPanel({ kind: "failed", error: { kind: "retry" } });
    type(0, "Two rooms in a row");
    await press(saveButton());

    expect(status()).toBe("Not saved. Check your connection and save again.");
    expect(note(0).value).toBe("Two rooms in a row");
    expect(saveButton().disabled).toBe(false);
  });

  it("a save while the session cannot be restored says so; the edits stay (SV-191)", async () => {
    openPanel({ kind: "failed", error: { kind: "unavailable" } });
    type(0, "Two rooms in a row");
    await press(saveButton());

    expect(status()).toBe("Not saved. We couldn't reach the server to restore your session. Choose “Try again” above, then save.");
    expect(note(0).value).toBe("Two rooms in a row");
    expect(saveButton().disabled).toBe(false);
  });

  it("a correction the server asks for opens its box in place of Save; Cancel goes back", async () => {
    openPanel({ kind: "failed", error: { kind: "correction-required", fieldErrors: { correction: "x" } } });
    type(0, "Two rooms in a row");
    await press(saveButton());

    expect(status()).toBe("Not saved: a correction is needed.");
    const box = within(panel()).getByRole("group", { name: "Correction" });
    expect(within(panel()).queryByRole("button", { name: "Save" })).toBeNull();

    fireEvent.click(within(box).getByRole("button", { name: "Cancel" }));
    expect(status()).toBe("Unsaved changes");
    expect(saveButton()).toBeTruthy();
  });

  it("a group changed meanwhile shows both versions and saves only after a choice", async () => {
    const { rerender, page } = openPanel({ kind: "failed", error: { kind: "stale", staleGroup: null } });
    type(0, "Mine");
    await press(saveButton());
    rerender(inPage({ ...page, view: { ...VIEW, groups: { ...VIEW.groups, dimensions: { ...VIEW.groups?.dimensions, version: 2 } } } }));

    expect(status()).toBe("Not saved: Size and layout changed since you opened it. Compare and choose.");
    expect(within(panel()).getByText("Yours: Mine")).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(within(panel()).getByRole("button", { name: "Discard mine" }));
    expect(note(0).value).toBe("");
  });

  it("waits while another save locks every group", () => {
    const { rerender, page } = openPanel();
    type(0, "Two rooms in a row");
    rerender(inPage({ ...page, locks: { all: true, groups: [] } }));
    expect(within(panel()).getByText("Another save is on its way. Wait for it to finish.")).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
  });
});
