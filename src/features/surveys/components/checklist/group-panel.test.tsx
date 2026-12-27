import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionSnapshot } from "@/features/auth/client";
import { tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";

import { checklistDraftKey, checklistUnansweredKey, writeChecklistDraft, writeUnanswered } from "../../lib/checklist/checklist-draft";
import { contextOf } from "../../lib/checklist/correction-rule";
import { A, B, emptyContent, P1, P2, plain, siteMeta, sourced, viewOf } from "../../lib/checklist/fixtures.test-support";
import { FULL_INPUT, fullContent } from "../../lib/checklist/full-checklist.test-support";
import { NO_LOCKS } from "../../lib/checklist/page-state";
import { spaceCodes } from "../../lib/checklist/readiness-view";
import { unitKey } from "../../lib/checklist/units";
import type { ChecklistView } from "../../types";
import { SurveyCallsProvider } from "../survey/survey-calls-context";

const session = vi.hoisted(() => ({ status: "signed-in", cause: undefined as string | undefined }));
vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  useSession: (): SessionSnapshot => ({ status: session.status, cause: session.cause, user: { userId: A } }) as SessionSnapshot,
}));

import { type ChecklistController, ChecklistProvider, type CommandOutcome, type GroupAutosave, NO_AUTOSAVE } from "./checklist-context";
import { turnOf } from "./media-fixtures.test-support";
import { AmenitiesPanel } from "./amenities-panel";
import { ConditionPanel } from "./condition-panel";
import { DimensionsPanel } from "./dimensions-panel";
import { IdentificationPanel } from "./identification-panel";
import { PartsPanel } from "./parts-panel";
import { SafetyPanel } from "./safety-panel";
import { TermsPanel } from "./terms-panel";

const VIEW = viewOf(emptyContent("PARTS"));
const noop = () => undefined;
const unused = () => Promise.reject(new Error("not part of this test"));

/** The checklist page around one group panel (G3: per space P1 and P2, each with a layout note). */
function controller(overrides: Partial<ChecklistController> = {}): ChecklistController {
  const view = overrides.view ?? VIEW;
  const key = { userId: A, leadId: view.leadId ?? "", checklistId: view.id ?? "" };
  return {
    userId: A,
    leadId: view.leadId ?? "",
    checklistId: view.id ?? "",
    view,
    spaceCodes: spaceCodes(view),
    ctx: contextOf(view),
    rules: { today: "2026-10-23", arrivalDate: "2026-10-23", viewerUserId: A },
    locks: NO_LOCKS,
    earlier: null,
    notKept: {},
    addNotKept: noop,
    clearNotKept: noop,
    message: null,
    turn: turnOf({ ...key, view }),
    save: unused,
    answers: {},
    autosave: NO_AUTOSAVE,
    takeOver: unused,
    submit: unused,
    decide: unused,
    fail: () => Promise.resolve(false),
    reload: () => Promise.resolve(undefined),
    accessLost: 0,
    ...overrides,
  };
}

const inPage = (page: ChecklistController, group: ReactNode = <DimensionsPanel />) => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
    <ChecklistProvider value={page}>
      {group}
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

/** The element brought to the middle of the screen, once per call. */
const scrolled = vi.fn();
const refused = (...paths: string[]): CommandOutcome => ({
  kind: "failed",
  error: { kind: "validation", fieldErrors: Object.fromEntries(paths.map((path) => [path, "x"])) },
});

/** A panel whose save answers `outcome`. */
function openPanel(outcome: CommandOutcome = { kind: "saved" }, overrides: Partial<ChecklistController> = {}) {
  const save = vi.fn(() => Promise.resolve(outcome));
  const page = controller({ save: save as ChecklistController["save"], ...overrides });
  return { save, page, ...render(inPage(page)) };
}

beforeEach(() => {
  Object.assign(session, { status: "signed-in", cause: undefined });
  tabDrafts.resetFor(null);
  // jsdom lays nothing out: it has no scrollIntoView.
  Element.prototype.scrollIntoView = scrolled;
  scrolled.mockClear();
});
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

    expect(status()).toBe(en.OwnerLeads.checklist.panel.notSavedNetwork);
    expect(note(0).value).toBe("Two rooms in a row");
    expect(saveButton().disabled).toBe(false);
  });

  it("a save while the session cannot be restored says so; the edits stay (SV-191)", async () => {
    openPanel({ kind: "failed", error: { kind: "unavailable" } });
    type(0, "Two rooms in a row");
    await press(saveButton());

    expect(status()).toBe("Not saved. We couldn't reach the server to restore your session. We keep trying; you can also choose “Try again” above.");
    expect(note(0).value).toBe("Two rooms in a row");
    expect(saveButton().disabled).toBe(false);
  });

  it("pressedSave_sessionRefused_namesTheButtonOnly", async () => {
    Object.assign(session, { status: "unavailable", cause: "refused" });
    openPanel({ kind: "failed", error: { kind: "unavailable" } });
    type(0, "Two rooms in a row");
    await press(saveButton());
    expect(status()).toBe("Not saved. We couldn't restore your session. Choose “Try again” above.");
  });

  it("once the session is back, a save it had stopped is an unsaved change again (SV-191)", async () => {
    session.status = "unavailable";
    const { rerender, page } = openPanel({ kind: "failed", error: { kind: "unavailable" } });
    type(0, "Two rooms in a row");
    await press(saveButton());
    expect(status()).toContain("restore your session");
    session.status = "signed-in";
    rerender(inPage(page));
    expect(status()).toBe("Unsaved changes");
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

describe("GroupPanel: the result of a save beside its button, and the first problem (SV-193)", () => {
  it("the status is in the bar of the Save button, which stays at the bottom of a phone screen", () => {
    openPanel();
    const bar = saveButton().closest("[data-save-bar]") as HTMLElement;
    expect(within(bar).getByRole("status").textContent).toBe("Not saved yet");
    expect(bar.className.split(" ")).toEqual(expect.arrayContaining(["sticky", "bottom-0", "md:static"]));
  });

  it("with large text the status goes under the button, not into a narrow column beside it (SV-422)", () => {
    openPanel();
    const status = screen.getAllByRole("status").find((node) => node.closest("[data-save-bar]") === saveButton().closest("[data-save-bar]")) as HTMLElement;
    // The least width is in rem, so it grows with the text and no longer fits beside the button.
    expect(status.className.split(" ")).toEqual(expect.arrayContaining(["min-w-0", "flex-1", "basis-32"]));
    expect(status.parentElement?.className.split(" ")).toEqual(expect.arrayContaining(["flex", "flex-wrap"]));
  });

  it("with large text on a narrow screen its fields stay inside the group (SV-527)", () => {
    openPanel();
    // A fieldset is never narrower than its content unless told so, and a long word counts as a whole there.
    expect(panel().className.split(" ")).toEqual(expect.arrayContaining(["[&_fieldset]:min-w-0", "wrap-anywhere"]));
  });

  /** The bar as a browser lays it out: `position` from the width of the screen, the height from its status text. */
  function layBar(position: "sticky" | "static", height: number) {
    const bar = saveButton().closest("[data-save-bar]") as HTMLElement;
    bar.style.position = position;
    vi.spyOn(bar, "offsetHeight", "get").mockReturnValue(height);
  }

  it("on a phone a field that takes the focus is brought above the bar, however high its status makes it (SV-089)", () => {
    openPanel();
    layBar("sticky", 145);
    act(() => note(0).focus());
    // A browser scrolls to the caret of a textarea, not to the field, and leaves the rest of it under the bar.
    expect(scrolled.mock.contexts).toEqual([note(0)]);
    expect(scrolled.mock.calls).toEqual([[{ block: "nearest" }]]);
    expect(panel().style.getPropertyValue("--save-bar")).toBe("153px");
    // The margin is on whatever takes the focus: the credit links of the map as well as the fields.
    // Before the first measure (a tapped label) the margin is that of a bar with a short status. Going back up, the
    // scroll padding of the page holds every stop below the workspace bar and the group navigation (SV-422).
    const rule = panel().className.split(" ").find((name) => name.startsWith("max-md:") && name.endsWith(":scroll-mb-[var(--save-bar,8rem)]")) ?? "";
    expect(rule).toContain(":is(a,button,input,select,textarea,[tabindex])");
  });

  it("a bar that leaves no room for the field in focus scrolls with the page, until one has room again (SV-422)", () => {
    openPanel();
    const bar = saveButton().closest("[data-save-bar]") as HTMLElement;
    vi.spyOn(note(0), "offsetHeight", "get").mockReturnValue(146);
    layBar("sticky", window.innerHeight - 146);
    act(() => note(0).focus());
    expect(bar.hasAttribute("data-in-flow")).toBe(true);
    expect(bar.className.split(" ")).toContain("data-in-flow:static");
    // Nothing lies over the field, so it needs no room for the bar.
    expect(panel().style.getPropertyValue("--save-bar")).toBe("8px");
    expect(scrolled.mock.contexts).toEqual([note(0)]);
    // The next control is small.
    act(() => note(1).focus());
    expect(bar.hasAttribute("data-in-flow")).toBe(false);
    expect(panel().style.getPropertyValue("--save-bar")).toBe(`${window.innerHeight - 146 + 8}px`);
  });

  it.each([
    ["the last pixel fits", 0, false],
    ["one pixel short", 1, true],
  ])("the room is what the bars of the page leave, above and below: %s (SV-422)", (_, short, inFlow) => {
    openPanel();
    const real = window.getComputedStyle.bind(window);
    const styles = vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) =>
      element === document.documentElement ? ({ scrollPaddingTop: "288px", scrollPaddingBottom: "96px" } as CSSStyleDeclaration) : real(element, pseudo),
    );
    vi.spyOn(note(0), "offsetHeight", "get").mockReturnValue(100);
    layBar("sticky", window.innerHeight - 288 - 96 - 8 - 100 + short);
    act(() => note(0).focus());
    styles.mockRestore();
    expect(saveButton().closest("[data-save-bar]")?.hasAttribute("data-in-flow")).toBe(inFlow);
  });

  it("a tap decides about the bar once it is over, and scrolls nothing (SV-422)", async () => {
    openPanel();
    const bar = saveButton().closest("[data-save-bar]") as HTMLElement;
    vi.spyOn(note(0), "offsetHeight", "get").mockReturnValue(146);
    layBar("sticky", window.innerHeight - 146);
    const tap = async (field: HTMLElement) => {
      const before = bar.hasAttribute("data-in-flow");
      fireEvent.mouseDown(field);
      act(() => field.focus());
      // The bar must not come under the finger, or go from under it, before the click.
      expect(bar.hasAttribute("data-in-flow")).toBe(before);
      fireEvent.mouseUp(field);
      fireEvent.click(field);
      await act(async () => new Promise((done) => setTimeout(done)));
    };
    await tap(note(0));
    expect(bar.hasAttribute("data-in-flow")).toBe(true);
    await tap(note(1));
    expect(bar.hasAttribute("data-in-flow")).toBe(false);
    expect(scrolled).not.toHaveBeenCalled();
  });

  it.each([
    ["where the bar would be", 700, true],
    ["above it", 100, false],
  ])("a tap on a field %s: the bar comes back only beside it (SV-422)", async (_, top, inFlow) => {
    openPanel();
    const bar = saveButton().closest("[data-save-bar]") as HTMLElement;
    vi.spyOn(note(0), "offsetHeight", "get").mockReturnValue(146);
    layBar("sticky", window.innerHeight - 146);
    act(() => note(0).focus());
    expect(bar.hasAttribute("data-in-flow")).toBe(true);
    vi.spyOn(bar, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 600, 300, 168));
    vi.spyOn(note(1), "getBoundingClientRect").mockReturnValue(new DOMRect(0, top, 300, 40));
    fireEvent.mouseDown(note(1));
    act(() => note(1).focus());
    fireEvent.click(note(1));
    expect(bar.hasAttribute("data-in-flow")).toBe(inFlow);
    expect(panel().style.getPropertyValue("--save-bar")).toBe(inFlow ? "8px" : `${window.innerHeight - 146 + 8}px`);
    await act(async () => new Promise((done) => setTimeout(done)));
  });

  it("a tap on Save that leaves the focus in the field keeps the bar where it was tapped (SV-193, SV-422)", () => {
    openPanel();
    type(0, "Two rooms in a row");
    const bar = saveButton().closest("[data-save-bar]") as HTMLElement;
    vi.spyOn(note(0), "offsetHeight", "get").mockReturnValue(146);
    layBar("sticky", 89);
    act(() => note(0).focus());
    layBar("sticky", window.innerHeight - 146);
    fireEvent.click(saveButton());
    expect(document.activeElement).toBe(note(0));
    expect(bar.hasAttribute("data-in-flow")).toBe(false);
  });

  it("the bar sticks again when the focus goes to another part of the page, not when it goes to its own button (SV-422)", () => {
    openPanel();
    type(0, "Two rooms in a row");
    const bar = saveButton().closest("[data-save-bar]") as HTMLElement;
    vi.spyOn(note(0), "offsetHeight", "get").mockReturnValue(146);
    layBar("sticky", window.innerHeight - 146);
    act(() => note(0).focus());
    act(() => saveButton().focus());
    expect(bar.hasAttribute("data-in-flow")).toBe(true);
    const elsewhere = document.body.appendChild(document.createElement("button"));
    act(() => elsewhere.focus());
    elsewhere.remove();
    expect(bar.hasAttribute("data-in-flow")).toBe(false);
  });

  it("the page stays where it is on a wide screen and for the bar's own button (SV-089)", () => {
    openPanel();
    type(0, "Two rooms in a row");
    layBar("static", 40);
    act(() => note(0).focus());
    layBar("sticky", 89);
    act(() => saveButton().focus());
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("a tapped field stays under the finger; the next one reached by the keyboard is brought up (SV-089)", async () => {
    openPanel();
    layBar("sticky", 89);
    // A browser gives the focus right after mousedown, before mouseup and click: a page that moved then would lose the click.
    fireEvent.mouseDown(note(0));
    act(() => note(0).focus());
    expect(scrolled).not.toHaveBeenCalled();
    await act(async () => new Promise((done) => setTimeout(done)));
    const next = within(panel()).getAllByRole("textbox").find((field) => field !== note(0)) as HTMLElement;
    act(() => next.focus());
    expect(scrolled.mock.contexts).toEqual([next]);
  });

  it("coming back to the window leaves the page where the user scrolled to (SV-089)", () => {
    openPanel();
    layBar("sticky", 89);
    act(() => note(0).focus());
    scrolled.mockClear();
    // The window loses and regains the focus: the field stays the active element and gets both events.
    fireEvent.blur(note(0));
    fireEvent.focus(note(0));
    expect(scrolled).not.toHaveBeenCalled();
    // Leaving the field and coming back to it is a move of the user.
    act(() => note(0).blur());
    act(() => note(0).focus());
    expect(scrolled.mock.contexts).toEqual([note(0)]);
  });

  it("on a wide screen the head of the group says it too, as text only", () => {
    openPanel();
    type(0, "Two rooms in a row");
    const texts = within(panel()).getAllByText("Unsaved changes");
    expect(texts).toHaveLength(2);
    expect(texts.filter((text) => text.getAttribute("role") === "status")).toHaveLength(1);
    expect(texts.find((text) => !text.hasAttribute("role"))?.className.split(" ")).toEqual(expect.arrayContaining(["hidden", "md:block"]));
  });

  it("a problem the page finds takes the focus to the first marked field", async () => {
    openPanel();
    type(0, "x".repeat(1001));
    type(1, "x".repeat(1001));
    await press(saveButton());
    expect(document.activeElement).toBe(note(0));
    expect(scrolled.mock.contexts).toEqual([note(0)]);
    expect(scrolled).toHaveBeenCalledWith({ block: "center" });
  });

  it("the same problem again takes the focus there again", async () => {
    openPanel();
    type(1, "x".repeat(1001));
    await press(saveButton());
    note(1).blur();
    await press(saveButton());
    expect(document.activeElement).toBe(note(1));
  });

  it("a field the server refused takes the focus once the panel can be used again", async () => {
    let answer: (outcome: CommandOutcome) => void = noop;
    const page = controller({ save: (() => new Promise((resolve) => (answer = resolve))) as ChecklistController["save"] });
    const { rerender } = render(inPage(page));
    type(1, "Attic room");
    await press(saveButton());
    rerender(inPage({ ...page, locks: { all: false, groups: ["dimensions"] } }));
    await act(async () => answer(refused("content.spaces.1.layoutNote")));
    expect(scrolled).not.toHaveBeenCalled();

    rerender(inPage(page));
    expect(document.activeElement).toBe(note(1));
  });

  it("a problem without a control of its own takes the focus to its text", async () => {
    openPanel(refused("content.spaces.0.area.state", "content.spaces.1.layoutNote"));
    type(0, "Two rooms in a row");
    await press(saveButton());
    const area = within(panel()).getAllByRole("group", { name: "Area (m2)" })[0];
    expect(area.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.textContent).toBe("The server did not accept this value.");
  });

  it("a correction takes the focus to its box, and its own check to the first empty field", async () => {
    openPanel({ kind: "failed", error: { kind: "correction-required", fieldErrors: { correction: "x" } } });
    type(0, "Two rooms in a row");
    await press(saveButton());
    const box = within(within(panel()).getByRole("group", { name: "Correction" }));
    expect(document.activeElement).toBe(box.getByRole("heading", { name: "Correction" }));

    await press(box.getByRole("button", { name: "Save with the correction" }));
    expect(document.activeElement).toBe(box.getByRole("textbox", { name: /^Reason for the correction/ }));
  });

  it("marks of an earlier try are gone when the next one fails for another reason", async () => {
    openPanel({ kind: "failed", error: { kind: "retry" } });
    type(1, "x".repeat(1001));
    await press(saveButton());
    expect(note(1).getAttribute("aria-invalid")).toBe("true");
    type(1, "Attic room");
    await press(saveButton());
    expect(status()).toBe(en.OwnerLeads.checklist.panel.notSavedNetwork);
    expect(note(1).hasAttribute("aria-invalid")).toBe(false);
  });

  it("a correction the page itself asks for takes the focus, past the marks of an earlier try", async () => {
    // B measured P1, so A corrects it.
    const content = emptyContent("PARTS");
    Object.assign(content.dimensions.spaces?.[0] ?? {}, {
      area: { ...sourced("VALUE", 40, "MEASURED"), meta: siteMeta({ enteredByUserId: B, observedByUserId: B, lastSource: "MEASURED" }) },
    });
    const { save } = openPanel(undefined, { view: viewOf(content) });
    type(1, "x".repeat(1001));
    await press(saveButton());
    type(1, "Attic room");
    fireEvent.change(within(panel()).getByRole("textbox", { name: "Area (m2)" }), { target: { value: "35" } });
    await press(saveButton());
    expect(save).not.toHaveBeenCalled();
    expect(note(1).hasAttribute("aria-invalid")).toBe(false);
    expect(document.activeElement).toBe(within(panel()).getByRole("heading", { name: "Correction" }));
  });

  it("moves the focus once: another save that locks and frees the panel later does not", async () => {
    const { rerender, page } = openPanel();
    type(1, "x".repeat(1001));
    await press(saveButton());
    note(1).blur();
    rerender(inPage({ ...page, locks: { all: true, groups: [] } }));
    rerender(inPage(page));
    expect(document.activeElement).toBe(document.body);
  });

  it("a group changed meanwhile takes the focus to the two versions", async () => {
    let answer: (outcome: CommandOutcome) => void = noop;
    const page = controller({ save: (() => new Promise((resolve) => (answer = resolve))) as ChecklistController["save"] });
    const { rerender } = render(inPage(page));
    type(0, "Mine");
    await press(saveButton());
    rerender(inPage({ ...page, view: { ...VIEW, groups: { ...VIEW.groups, dimensions: { ...VIEW.groups?.dimensions, version: 2 } } } }));
    await act(async () => answer({ kind: "failed", error: { kind: "stale", staleGroup: null } }));
    expect(document.activeElement?.textContent).toBe("This group changed since you opened it. Compare and choose.");
  });

  it("nothing to correct (a lost connection) leaves the focus and the page where they are", async () => {
    openPanel({ kind: "failed", error: { kind: "retry" } });
    type(0, "Two rooms in a row");
    note(0).focus();
    await press(saveButton());
    expect(document.activeElement).toBe(note(0));
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("does not take the focus from another group the user went on with", async () => {
    let answer: (outcome: CommandOutcome) => void = noop;
    const page = controller({ save: (() => new Promise((resolve) => (answer = resolve))) as ChecklistController["save"] });
    render(
      inPage(
        page,
        <>
          <DimensionsPanel />
          <input aria-label="Elsewhere" />
        </>,
      ),
    );
    type(1, "Attic room");
    await press(saveButton());
    const elsewhere = screen.getByLabelText("Elsewhere");
    elsewhere.focus();
    await act(async () => answer(refused("content.spaces.1.layoutNote")));
    expect(document.activeElement).toBe(elsewhere);
    expect(scrolled).not.toHaveBeenCalled();
    expect(status()).toBe("Not saved: some details are not valid.");
  });

  it.each([
    ["presence", "Present"],
    ["source", "Source"],
  ])("an item of G6 with a refused %s is marked and takes the focus", async (field, label) => {
    const save = vi.fn(() => Promise.resolve(refused(`content.sharedItems.0.${field}`)));
    render(inPage(controller({ save: save as ChecklistController["save"] }), <AmenitiesPanel />));
    const g6 = within(screen.getByRole("region", { name: /^G6/ }));
    fireEvent.click(g6.getAllByRole("checkbox", { name: "Air conditioner" })[0]);
    await press(g6.getByRole("button", { name: "Save" }));
    const select = g6.getAllByRole("combobox", { name: label })[0];
    expect(document.activeElement).toBe(select);
    expect(select.getAttribute("aria-invalid")).toBe("true");
  });

  it.each([
    ["severity", "Severity"],
    ["status", "Status"],
    ["spaceId", "Space"],
  ])("a hazard of G5 with a refused %s is marked and takes the focus", async (field, label) => {
    const save = vi.fn(() => Promise.resolve(refused(`content.hazards.value.0.${field}`)));
    render(inPage(controller({ save: save as ChecklistController["save"] }), <SafetyPanel />));
    const g5 = within(screen.getByRole("region", { name: /^G5/ }));
    fireEvent.click(g5.getByRole("button", { name: "Add a risk" }));
    fireEvent.change(g5.getByRole("textbox", { name: /^Description/ }), { target: { value: "Loose rail" } });
    await press(g5.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(g5.getByRole("combobox", { name: label }));
  });

  it("an owner statement of a field without who heard it takes the focus to that choice", async () => {
    openPanel();
    const area = within(within(panel()).getAllByRole("group", { name: "Area (m2)" })[0]);
    fireEvent.click(area.getByRole("radio", { name: "Recorded" }));
    fireEvent.change(area.getByRole("textbox", { name: "Area (m2)" }), { target: { value: "30" } });
    fireEvent.change(area.getByRole("combobox", { name: /^Source/ }), { target: { value: "OWNER_STATED" } });
    fireEvent.change(area.getByLabelText(/^Date the owner said it/), { target: { value: "2026-10-23" } });
    await press(saveButton());
    expect(document.activeElement).toBe(area.getByRole("combobox", { name: /^Who heard it/ }));
  });

  it("an owner statement of an item without who heard it takes the focus to that choice", async () => {
    render(inPage(controller(), <AmenitiesPanel />));
    const g6 = within(screen.getByRole("region", { name: /^G6/ }));
    fireEvent.click(g6.getAllByRole("checkbox", { name: "Air conditioner" })[0]);
    fireEvent.change(g6.getAllByRole("combobox", { name: "Source" })[0], { target: { value: "OWNER_STATED" } });
    fireEvent.change(g6.getByLabelText(/^Date the owner said it/), { target: { value: "2026-10-23" } });
    await press(g6.getByRole("button", { name: "Save" }));
    expect(document.activeElement).toBe(g6.getByRole("combobox", { name: /^Who heard it/ }));
  });
});

describe("GroupPanel: what the page saves by itself (survey-checklist autosave spec, section 5)", () => {
  const texts = en.OwnerLeads.checklist.panel;
  const live = () => within(panel()).getByRole("status").getAttribute("aria-live");
  const auto = (state: GroupAutosave["state"], held: GroupAutosave["held"] = null): Partial<ChecklistController> => ({
    autosave: { ...NO_AUTOSAVE, groups: { dimensions: { state, held } } },
  });
  /** A panel drawn again as the page goes on: `now(...)` gives it the page's next state. */
  function openPage(...outcomes: CommandOutcome[]) {
    const save = vi.fn(() => Promise.resolve(outcomes.shift() ?? { kind: "saved" }));
    const base = { save: save as unknown as ChecklistController["save"] };
    const { rerender } = render(inPage(controller(base)));
    return { save, now: (overrides: Partial<ChecklistController>) => rerender(inPage(controller({ ...base, ...overrides }))) };
  }
  const savedView = (): ChecklistView => ({
    ...VIEW,
    groups: { ...VIEW.groups, dimensions: { ...VIEW.groups?.dimensions, updatedAt: "2026-10-23T03:00:00Z", updatedByName: "Anh Sale" } },
  });
  const forget = () => act(async () => tabDrafts.resetFor(null));

  it("status_automaticSaving_isSilent", async () => {
    const { now } = openPage();
    type(0, "Two rooms");
    now(auto("sending"));
    expect([status(), live()]).toEqual([texts.saving, "off"]);
    expect(saveButton().disabled).toBe(false);
    expect(note(0).disabled).toBe(false);
    await forget();
    now({ view: savedView(), answers: { dimensions: 1 } });
    expect(status()).toMatch(/^Saved .* by Anh Sale$/);
    expect(live()).toBe("off");

    type(0, "Three rooms");
    now(auto("network"));
    expect(live()).toBe("polite");
    now(auto("waiting", { reason: "correction", count: 1 }));
    expect(live()).toBe("polite");
  });

  it("status_unsaved_isSilent", async () => {
    const { now } = openPage();
    type(0, "Two rooms");
    expect([status(), live()]).toEqual([texts.unsaved, "off"]);
    await press(saveButton());
    now({ view: savedView() });
    expect(live()).toBe("polite");
    type(0, "Three rooms");
    expect([status(), live()]).toEqual([texts.unsaved, "off"]);
  });

  it("status_pressedSave_isAnnounced", async () => {
    const { now } = openPage();
    type(0, "Two rooms");
    await press(saveButton());
    now({ view: savedView() });
    expect(status()).toMatch(/^Saved /);
    expect(live()).toBe("polite");
  });

  it("status_someSavedOthersWait_showsTheWaitingText", () => {
    const { now } = openPage();
    type(1, "Attic room");
    now({ ...auto("waiting", { reason: "correction", count: 1 }), view: savedView(), answers: { dimensions: 1 } });
    expect(status()).toBe(texts.heldCorrection);
  });

  it.each([
    [1, "Not saved yet: 1 entry is not complete. Choose Save to see where."],
    [2, "Not saved yet: 2 entries are not complete. Choose Save to see where."],
  ])("status_incompleteEntries_countsThem: %i", (count, text) => {
    const { now } = openPage();
    type(0, "Two rooms");
    now(auto("waiting", { reason: "invalid", count }));
    expect(status()).toBe(text);
  });

  it("marksOfAnEarlierSave_automaticSave_leavesThem", async () => {
    const { now } = openPage(refused("content.spaces.0.layoutNote"));
    type(0, "Two rooms");
    type(1, "Attic room");
    await press(saveButton());
    now(auto("sending"));
    expect(note(0).getAttribute("aria-invalid")).toBe("true");
    now({ answers: { dimensions: 1 } });
    expect(note(0).getAttribute("aria-invalid")).toBe("true");
    expect(status()).toBe("Not saved: some details are not valid.");
  });

  it("marks_groupSavedWhole_areGone", async () => {
    const { now } = openPage(refused("content.spaces.0.layoutNote"));
    type(0, "Two rooms");
    await press(saveButton());
    await forget();
    now({ view: savedView(), answers: { dimensions: 1 } });
    expect(note(0).hasAttribute("aria-invalid")).toBe(false);
    expect(status()).toMatch(/^Saved /);
  });

  it("ownInvalid_thenNoNetwork_saysTheNetwork_marksStay", async () => {
    const { now } = openPage(refused("content.spaces.0.layoutNote"));
    type(0, "Two rooms");
    await press(saveButton());
    now(auto("network"));
    expect(status()).toBe(texts.notSavedNetwork);
    expect(note(0).getAttribute("aria-invalid")).toBe("true");
    now(auto("waiting", { reason: "group", count: 1 }));
    expect(status()).toBe("Not saved: some details are not valid.");
  });

  it("pressedSave_answerLost_sentAgain_saysSaved", async () => {
    const { now } = openPage({ kind: "failed", error: { kind: "retry" } });
    type(0, "Two rooms");
    await press(saveButton());
    expect(status()).toBe(texts.notSavedNetwork);
    now(auto("sending"));
    expect(status()).toBe(texts.saving);
    await forget();
    now({ view: savedView(), answers: { dimensions: 1 } });
    expect(status()).toMatch(/^Saved /);
  });

  it("pressedSave_answerLost_thenRefused_saysTheGroupNeedsALook", async () => {
    const { now } = openPage({ kind: "failed", error: { kind: "retry" } });
    type(0, "Two rooms");
    await press(saveButton());
    now(auto("waiting", { reason: "group", count: 1 }));
    expect(status()).toBe(texts.heldGroup);
  });
});

describe("GroupPanel: the correction typed for a save (SV-403)", () => {
  const asked: CommandOutcome = { kind: "failed", error: { kind: "correction-required", fieldErrors: { correction: "x" } } };
  const reason = () => within(panel()).getByRole<HTMLTextAreaElement>("textbox", { name: /^Reason for the correction/ });
  const withCorrection = () => within(panel()).getByRole("button", { name: "Save with the correction" });
  const inBox = (label: RegExp, value: string) => fireEvent.change(within(panel()).getByLabelText(label), { target: { value } });

  /** A panel whose saves answer `outcomes` in turn, with a correction typed in the box that the first one opened. */
  async function typeCorrection(...outcomes: CommandOutcome[]) {
    const save = vi.fn(() => Promise.resolve(asked));
    for (const outcome of [asked, ...outcomes]) save.mockResolvedValueOnce(outcome as typeof asked);
    const view = openPanel(undefined, { save: save as unknown as ChecklistController["save"] });
    type(0, "Two rooms in a row");
    await press(saveButton());
    inBox(/^Reason for the correction/, "Seen again");
    inBox(/^Date of the basis/, "2026-10-23");
    inBox(/^Basis/, "Second visit");
    return { ...view, save };
  }

  it.each([
    ["a lost connection", { kind: "failed", error: { kind: "retry" } }],
    ["a session that cannot be restored", { kind: "failed", error: { kind: "unavailable" } }],
    ["a refused field", refused("content.spaces.0.layoutNote")],
    ["the server asking for a correction again", asked],
  ] as const)("correction_afterASaveStoppedBy_%s_isKept", async (_name, outcome) => {
    await typeCorrection(outcome as CommandOutcome);
    await press(withCorrection());
    if (within(panel()).queryByRole("group", { name: "Correction" }) === null) await press(saveButton());
    expect(reason().value).toBe("Seen again");
  });

  it("correction_pageFindsAProblemFirst_isKept", async () => {
    await typeCorrection();
    type(1, "x".repeat(1001));
    await press(withCorrection());
    expect(status()).toBe("Not saved: check the marked fields.");
    type(1, "Attic room");
    await press(saveButton());
    expect(reason().value).toBe("Seen again");
  });

  it("correction_itsEditTakenBackWhileAnotherStays_isNotOfferedForTheOther", async () => {
    await typeCorrection({ kind: "failed", error: { kind: "retry" } });
    await press(withCorrection());
    type(1, "Attic room");
    type(0, "");
    await press(saveButton());
    expect(reason().value).toBe("");
  });

  it("correction_sentForTwoEditsAndOneTakenBack_isKept", async () => {
    const lost: CommandOutcome = { kind: "failed", error: { kind: "retry" } };
    await typeCorrection(lost, asked, lost);
    await press(withCorrection());
    type(1, "Attic room");
    await press(saveButton());
    await press(withCorrection());
    type(0, "");
    await press(saveButton());
    expect(reason().value).toBe("Seen again");
  });

  it("correction_askedByTheServerAfterACancelledOne_doesNotNameTheOldReason", async () => {
    const content = emptyContent("PARTS");
    Object.assign(content.dimensions.spaces?.[0] ?? {}, {
      area: { ...sourced("VALUE", 40, "MEASURED"), meta: siteMeta({ enteredByUserId: B, observedByUserId: B, lastSource: "MEASURED" }) },
    });
    openPanel(asked, { view: viewOf(content) });
    const area = within(panel()).getByRole<HTMLInputElement>("textbox", { name: "Area (m2)" });
    fireEvent.change(area, { target: { value: "45" } });
    await press(saveButton());
    const why = within(panel()).getByRole("group", { name: "Correction" }).querySelectorAll("p").length;
    fireEvent.click(within(panel()).getByRole("button", { name: "Cancel" }));

    fireEvent.change(area, { target: { value: "40" } });
    type(1, "Attic room");
    await press(saveButton());
    // Only the line that a correction is needed is left: the server gave no person.
    expect(within(panel()).getByRole("group", { name: "Correction" }).querySelectorAll("p").length).toBe(why - 1);
  });

  it.each(["saved", "cancelled", "edits taken back"] as const)("correction_%s_isNotThereForTheNextOne", async (end) => {
    await typeCorrection(end === "saved" ? { kind: "saved" } : { kind: "failed", error: { kind: "retry" } });
    if (end === "cancelled") fireEvent.click(within(panel()).getByRole("button", { name: "Cancel" }));
    else await press(withCorrection());
    if (end === "edits taken back") type(0, "");
    type(0, "Three rooms");
    await press(saveButton());
    // After Cancel the lost connection is still to come; the save after it is asked for a correction.
    if (within(panel()).queryByRole("group", { name: "Correction" }) === null) await press(saveButton());
    expect(reason().value).toBe("");
  });
});

/** One edit per group, and the body it makes of the full checklist: every other unit as it was read (A-4). */
const [G2_P1, G2_P2] = FULL_INPUT.parts.spaces;
const [G3_P1, G3_P2] = FULL_INPUT.dimensions.spaces;
const [G4_P1, G4_P2] = FULL_INPUT.condition.spaces;
const [ELEVATOR] = FULL_INPUT.amenities.sharedItems;
const HOUSE_RULES = { ...FULL_INPUT.terms.common.houseRules, value: "No shoes" };
const SAVES = [
  {
    group: "identification",
    edited: (
      // The wards of the catalog are still on their way.
      <SurveyCallsProvider value={{ getLeadSurvey: unused, listWards: () => new Promise(noop) }}>
        <IdentificationPanel />
      </SurveyCallsProvider>
    ),
    key: unitKey.field("identification", "generalNote"),
    value: "Gate is red",
    content: { ...FULL_INPUT.identification, generalNote: "Gate is red" },
    // Only a G1 save says which versions of the other groups it was made on (A-12).
    others: { otherGroupVersions: { parts: 3, dimensions: 3, condition: 3, safety: 3, amenities: 3, terms: 3 } },
  },
  {
    group: "parts",
    edited: <PartsPanel />,
    key: unitKey.spaceField("parts", P2, "floor"),
    value: plain("VALUE", "Attic"),
    content: { ...FULL_INPUT.parts, spaces: [G2_P1, { ...G2_P2, floor: plain("VALUE", "Attic") }] },
  },
  {
    group: "dimensions",
    edited: <DimensionsPanel />,
    key: unitKey.spaceField("dimensions", P1, "layoutNote"),
    value: "Two rooms",
    content: { spaces: [{ ...G3_P1, layoutNote: "Two rooms" }, G3_P2] },
  },
  {
    group: "condition",
    edited: <ConditionPanel />,
    key: unitKey.spaceField("condition", P2, "occupancy"),
    value: plain("VALUE", "SUSPENDED"),
    content: { ...FULL_INPUT.condition, spaces: [G4_P1, { ...G4_P2, occupancy: plain("VALUE", "SUSPENDED") }] },
  },
  {
    group: "safety",
    edited: <SafetyPanel />,
    key: unitKey.field("safety", "egress"),
    value: plain("VALUE", "Two stairs"),
    content: { ...FULL_INPUT.safety, egress: plain("VALUE", "Two stairs") },
  },
  {
    group: "amenities",
    edited: <AmenitiesPanel />,
    key: unitKey.sharedItem("ELEVATOR"),
    value: { ...ELEVATOR, presence: "YES" },
    content: { ...FULL_INPUT.amenities, sharedItems: [{ ...ELEVATOR, presence: "YES" }] },
  },
  {
    group: "terms",
    edited: <TermsPanel />,
    key: unitKey.commonTerm("houseRules"),
    value: HOUSE_RULES,
    content: { ...FULL_INPUT.terms, common: { ...FULL_INPUT.terms.common, houseRules: HOUSE_RULES } },
  },
] as const;

describe("the body each group sends (SV-259)", () => {
  it.each(SAVES)("savedBody_holdsTheVersionTheCorrectionAndEveryUnit: $group", async ({ group, edited, key, value, content, ...rest }) => {
    const view = viewOf(fullContent(), 3);
    const save = vi.fn(() => Promise.resolve({ kind: "saved" }));
    const page = controller({ view, save: save as unknown as ChecklistController["save"] });
    tabDrafts.resetFor(A);
    tabDrafts.set(checklistDraftKey({ ...page, group }), writeChecklistDraft(3, { [key]: value }, []));
    render(inPage(page, edited));
    await press(screen.getByRole("button", { name: "Save" }));

    const others = "others" in rest ? rest.others : {};
    expect(save.mock.calls).toStrictEqual([[group, { expectedVersion: 3, correction: null, content, ...others }, false]]);
  });
});

/** The lists whose rows a person can remove: what adds a row, its text box, and its place in the server's paths. */
const LISTS = [
  { rows: "risks", group: <SafetyPanel />, add: "Add a risk", box: /^Description/, path: (at: number) => `content.hazards.value.${at}.description` },
  { rows: "other items", group: <AmenitiesPanel />, add: "Add another item", box: /^Item/, path: (at: number) => `content.otherItems.${at}.label` },
  { rows: "spaces", group: <IdentificationPanel />, add: "Add a space", box: /^Code/, path: (at: number) => `content.spaces.${at}.code` },
];

describe.each(LISTS)("the error marks of $rows after a refused save (SV-411)", ({ group, add, box, path }) => {
  const boxes = () => screen.getAllByRole<HTMLInputElement>("textbox", { name: box });
  const rows = () => boxes().map((each) => [each.value, each.getAttribute("aria-invalid")]);
  const remove = (at: number) => fireEvent.click(screen.getAllByRole("button", { name: /^Remove / })[at]);
  const save = () => press(screen.getByRole("button", { name: "Save" }));

  /** Three rows, R0 to R2; each save is answered with the next outcome. */
  function openRows(...outcomes: CommandOutcome[]) {
    const answer = vi.fn(() => Promise.resolve(outcomes.shift()));
    render(inPage(controller({ save: answer as unknown as ChecklistController["save"] }), group));
    // G1 has the two spaces of the checklist already.
    while (screen.queryAllByRole("textbox", { name: box }).length < 3) fireEvent.click(screen.getByRole("button", { name: add }));
    for (const at of [0, 1, 2]) fireEvent.change(boxes()[at], { target: { value: `R${at}` } });
    for (const place of screen.queryAllByRole("textbox", { name: /^Where it is/ })) fireEvent.change(place, { target: { value: "Floor 1" } });
    return answer;
  }

  it("errorMark_ofARemovedRow_goesWithIt", async () => {
    openRows(refused(path(0)));
    await save();
    expect(rows()).toEqual([["R0", "true"], ["R1", null], ["R2", null]]);

    remove(0);
    expect(rows()).toEqual([["R1", null], ["R2", null]]);
  });

  it("errorMark_ofAnUntouchedRow_staysWithIt", async () => {
    openRows(refused(path(1)));
    await save();
    remove(0);
    expect(rows()).toEqual([["R1", "true"], ["R2", null]]);
  });

  it("errorMark_ofThePagesOwnCheck_goesWithItsRow", async () => {
    const answer = openRows();
    fireEvent.change(boxes()[0], { target: { value: "" } });
    await save();
    expect(answer).not.toHaveBeenCalled();
    expect(rows()[0]).toEqual(["", "true"]);

    remove(0);
    expect(rows()).toEqual([["R1", null], ["R2", null]]);
  });

  it("errorMark_ofARowAddedAfterTheSave_isNotThere", async () => {
    openRows(refused(path(2)));
    await save();
    remove(2);
    fireEvent.click(screen.getByRole("button", { name: add }));
    expect(rows()).toEqual([["R0", null], ["R1", null], ["", null]]);
  });

  it("errorMark_ofASecondRefusedSave_isReadFromTheRowsItSent", async () => {
    const answer = openRows(refused(path(2)), refused(path(0)));
    await save();
    remove(0);
    await save();
    expect(answer).toHaveBeenCalledTimes(2);
    expect(rows()).toEqual([["R1", "true"], ["R2", null]]);
  });
});

describe("the error marks of the rows a person ticks or takes back (SV-411)", () => {
  it("errorMark_ofAnItemTickedOff_doesNotMoveToTheNextItem", async () => {
    const save = () => Promise.resolve(refused("content.sharedItems.0.source"));
    render(inPage(controller({ save: save as unknown as ChecklistController["save"] }), <AmenitiesPanel />));
    const shared = screen.getAllByRole("group", { name: en.OwnerLeads.checklist.fields.sharedItems })[0];
    const tick = (name: string) => fireEvent.click(within(shared).getByRole("checkbox", { name }));
    tick("Air conditioner");
    tick("Water heater");
    await press(screen.getByRole("button", { name: "Save" }));
    expect(shared.querySelectorAll("[aria-invalid=true]")).toHaveLength(1);

    tick("Air conditioner");
    expect(shared.querySelectorAll("[aria-invalid=true]")).toHaveLength(0);
  });

  it("errorMark_ofASpaceKeptAfterAll_isBackAtThatSpace", async () => {
    const save = () => Promise.resolve(refused("content.spaces.0.location"));
    render(inPage(controller({ save: save as unknown as ChecklistController["save"] }), <IdentificationPanel />));
    const places = () => screen.getAllByRole<HTMLInputElement>("textbox", { name: /^Where it is/ });
    const marks = () => places().map((each) => each.getAttribute("aria-invalid"));
    fireEvent.change(places()[1], { target: { value: "Attic" } });
    await press(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove P1" }));
    expect(marks()).toEqual([null]);

    fireEvent.click(screen.getByRole("button", { name: "Keep P1" }));
    expect(marks()).toEqual(["true", null]);
  });
});

describe("while the page's own save has no answer (survey-checklist AS-D4)", () => {
  /** A G3 draft typed on version 1, the screen on version 2, and, with `out`, a save of `out.group` without an answer. */
  function openAfterARead(out: { group: "dimensions" | "identification"; cascade: boolean } | null) {
    const key = { userId: A, leadId: VIEW.leadId ?? "", checklistId: VIEW.id ?? "" };
    const edits = { [unitKey.spaceField("dimensions", P1, "layoutNote")]: "Two rooms" };
    tabDrafts.set(checklistDraftKey({ ...key, group: "dimensions" }), writeChecklistDraft(1, edits, []));
    if (out !== null) {
      const body = { expectedVersion: 1, correction: null, content: FULL_INPUT.dimensions };
      const save = { id: "S1", ...out, body, pressed: false, sent: { edits, created: [] }, versions: { dimensions: 1 }, notBefore: 0 };
      tabDrafts.set(checklistUnansweredKey(key), writeUnanswered(save));
    }
    openPanel(undefined, { view: viewOf(emptyContent("PARTS"), 2) });
  }
  const compareView = () => screen.queryByText("This group changed since you opened it. Compare and choose.");

  it("conflict_ownSaveOut_isNotJudged", () => {
    openAfterARead({ group: "dimensions", cascade: false });
    expect(compareView()).toBeNull();
  });

  it("conflict_cascadeOut_noGroupIsJudged", () => {
    openAfterARead({ group: "identification", cascade: true });
    expect(compareView()).toBeNull();
  });

  it.each([
    ["no save is out", null],
    ["the save is of another group", { group: "identification" as const, cascade: false }],
  ])("conflict_%s_isShown", (_name, out) => {
    openAfterARead(out);
    expect(compareView()).not.toBeNull();
  });
});
