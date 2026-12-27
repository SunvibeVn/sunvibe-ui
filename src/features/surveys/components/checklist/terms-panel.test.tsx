import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionSnapshot } from "@/features/auth/client";
import { tabDrafts } from "@/features/lead-shared/client";

import { contextOf } from "../../lib/checklist/correction-rule";
import { A, emptyContent, P2, viewOf } from "../../lib/checklist/fixtures.test-support";
import { NO_LOCKS } from "../../lib/checklist/page-state";
import type { ChecklistContent } from "../../types";

vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  useSession: (): SessionSnapshot => ({ status: "signed-in", user: { userId: A } }) as SessionSnapshot,
}));

import type { ChecklistController } from "./checklist-context";
import { inChecklist, pageController } from "./media-fixtures.test-support";
import { TermsPanel } from "./terms-panel";

const REQUIRED = "Fill in this field.";
const INVALID = "Enter a valid value.";

function termsOf(content: ChecklistContent, save: ChecklistController["save"] = vi.fn()) {
  const view = viewOf(content);
  return inChecklist(<TermsPanel />, null, pageController({ view, save, ctx: contextOf(view), locks: NO_LOCKS }));
}

/** The common "Other fees" of G8 on the real panel: the edits go through the tab's draft and back, as on the page. */
function openFees(names: readonly string[], save: ChecklistController["save"] = vi.fn()) {
  render(termsOf(emptyContent("WHOLE"), save));
  return addFees(names);
}

function addFees(names: readonly string[]) {
  const field = screen.getByRole("group", { name: "Other fees" });
  fireEvent.click(within(field).getByRole("radio", { name: "Recorded" }));
  for (const [index, name] of names.entries()) {
    fireEvent.click(button(field, "Add a fee"));
    fireEvent.change(within(field).getAllByRole("textbox", { name: "Fee" })[index], { target: { value: name } });
  }
  return field;
}

const button = (scope: HTMLElement, name: string, at = 0) => within(scope).getAllByRole<HTMLButtonElement>("button", { name })[at];
const amounts = (field: HTMLElement) => within(field).getAllByLabelText<HTMLInputElement>("Amount (VND)");
const names = (field: HTMLElement) => within(field).queryAllByRole<HTMLInputElement>("textbox", { name: "Fee" }).map((box) => box.value);
const typeAmount = (field: HTMLElement, at: number, text: string) => {
  fireEvent.change(amounts(field)[at], { target: { value: text } });
  fireEvent.blur(amounts(field)[at]);
};
const trySave = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: "Save" })));

beforeEach(() => {
  tabDrafts.resetFor(null);
  // jsdom lays nothing out: it has no scrollIntoView.
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => tabDrafts.resetFor(null));

describe("TermsPanel, the amount to send (survey-checklist SV-269)", () => {
  const lineOf = (input: HTMLElement) => document.getElementById(`${input.id}-send`)?.textContent?.replace(/\s/g, " ");

  it("moneyLine_takesTheLimitsOfTheSaveCheck", async () => {
    const field = openFees(["Lift"]);
    const rentField = screen.getByRole("group", { name: "Monthly rent (VND)" });
    fireEvent.click(within(rentField).getByRole("radio", { name: "Recorded" }));
    const rent = within(rentField).getByRole("textbox");
    const cases = [
      ["0", "", "Amount to send: 0 ₫"],
      ["1", "Amount to send: 1 ₫", "Amount to send: 1 ₫"],
      ["999999999999999", "Amount to send: 999.999.999.999.999 ₫", "Amount to send: 999.999.999.999.999 ₫"],
      ["1000000000000000", "", ""],
    ];
    for (const [typed, rentLine, feeLine] of cases) {
      fireEvent.change(rent, { target: { value: typed } });
      typeAmount(field, 0, typed);
      expect([lineOf(rent), lineOf(amounts(field)[0])]).toEqual([rentLine, feeLine]);
      // The save check of the group refuses exactly the amounts without a line.
      await trySave();
      expect([rent, amounts(field)[0]].map((box) => box.getAttribute("aria-invalid") === "true")).toEqual([rentLine === "", feeLine === ""]);
    }
  });
});

/** The save bar of a phone and one amount above it, as a browser lays them out; `line` is the bottom of its line. */
describe("TermsPanel, the line of an amount and the save bar (survey-checklist SV-269)", () => {
  function layOut(barTop: number, lineBottom: number) {
    const field = openFees(["Lift"]);
    const box = amounts(field)[0];
    const bar = document.querySelector("[data-save-bar]") as HTMLElement;
    const whole = box.closest("[data-seen-whole]") as HTMLElement;
    bar.style.position = "sticky";
    vi.spyOn(bar, "offsetHeight", "get").mockReturnValue(100);
    vi.spyOn(bar, "getBoundingClientRect").mockReturnValue(new DOMRect(0, barTop, 300, 100));
    vi.spyOn(box, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 500, 300, 50));
    const shown = vi.spyOn(whole, "getBoundingClientRect");
    const drawLine = (bottom: number) => void shown.mockReturnValue(new DOMRect(0, 470, 300, bottom - 470));
    drawLine(lineBottom);
    const scrolled = vi.mocked(Element.prototype.scrollIntoView);
    scrolled.mockClear();
    const room = () => (bar.closest("section") as HTMLElement).style.getPropertyValue("--save-bar");
    return { box, bar, scrolled, room, drawLine };
  }
  const nextFrame = () => act(async () => new Promise<void>((done) => requestAnimationFrame(() => done())));

  it("amount_takesTheFocus_roomIsKeptForItsLineToo", () => {
    const { box, scrolled, room } = layOut(560, 572);
    act(() => box.focus());
    // The bar, 8px, and the 22px the line reaches below its box.
    expect(room()).toBe("130px");
    expect(scrolled.mock.contexts).toEqual([box]);
  });

  it("amount_boxFitsButItsLineDoesNot_barScrollsWithThePage", () => {
    const { box, bar } = layOut(560, 572);
    vi.spyOn(box, "offsetHeight", "get").mockReturnValue(window.innerHeight - 100 - 8 - 21);
    act(() => box.focus());
    expect(bar.hasAttribute("data-in-flow")).toBe(true);
  });

  it.each([
    ["behind the bar", 560, true],
    ["above the bar", 580, false],
  ])("amount_typedAfterATap_lineIsBroughtUpOnlyFrom_%s", async (_, barTop, moves) => {
    const { box, scrolled } = layOut(barTop, 572);
    fireEvent.mouseDown(box);
    act(() => box.focus());
    fireEvent.click(box);
    await act(async () => new Promise((done) => setTimeout(done)));
    expect(scrolled).not.toHaveBeenCalled();
    fireEvent.input(box, { target: { value: "12,500" } });
    await nextFrame();
    expect(scrolled.mock.contexts).toEqual(moves ? [box] : []);
  });

  // The amount itself is on the second line, and no other key may follow.
  it("amount_keyThatWrapsItsLine_isMeasuredOnceTheLineIsDrawn", async () => {
    const { box, scrolled, room, drawLine } = layOut(580, 572);
    act(() => box.focus());
    scrolled.mockClear();
    fireEvent.input(box, { target: { value: "12,500" } });
    drawLine(588);
    await nextFrame();
    expect(room()).toBe("146px");
    expect(scrolled.mock.contexts).toEqual([box]);
  });

  it("amount_leftBeforeTheLineIsDrawn_movesNothing", async () => {
    const { box, scrolled } = layOut(560, 572);
    act(() => box.focus());
    fireEvent.input(box, { target: { value: "12,500" } });
    act(() => box.blur());
    scrolled.mockClear();
    await nextFrame();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it.each([
    ["scrolls with the page", (bar: HTMLElement) => bar.setAttribute("data-in-flow", "")],
    ["is not at the bottom of a wide screen", (bar: HTMLElement) => bar.style.setProperty("position", "static")],
  ])("amount_typedWhileTheBar_%s_movesNothing", async (_, set) => {
    const { box, bar, scrolled } = layOut(560, 572);
    act(() => box.focus());
    scrolled.mockClear();
    set(bar);
    const inFlow = bar.hasAttribute("data-in-flow");
    fireEvent.input(box, { target: { value: "12,500" } });
    await nextFrame();
    expect(scrolled).not.toHaveBeenCalled();
    expect(bar.hasAttribute("data-in-flow")).toBe(inFlow);
  });

  it("feeName_typedBehindTheBar_movesNothing", async () => {
    const { box, scrolled } = layOut(400, 572);
    const name = within(box.closest("fieldset") as HTMLElement).getByRole("textbox", { name: "Fee" });
    vi.spyOn(name, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 420, 300, 50));
    act(() => name.focus());
    scrolled.mockClear();
    fireEvent.input(name, { target: { value: "Lift and stairs" } });
    await nextFrame();
    expect(scrolled).not.toHaveBeenCalled();
  });
});

describe("TermsPanel fee rows (survey-checklist SV-324)", () => {
  it("feeRows_removedFee_takesTextNotReadAndItsMessage", () => {
    const field = openFees(["Cleaning", "Lift"]);
    typeAmount(field, 0, "0,500");
    expect(within(field).getAllByText(INVALID)).toHaveLength(1);

    fireEvent.click(button(field, "Remove"));
    expect(names(field)).toEqual(["Lift"]);
    expect(amounts(field)[0].value).toBe("");
    expect(within(field).queryByText(INVALID)).toBeNull();
  });

  it("feeRows_removedFee_nextFeeKeepsItsOwnText", () => {
    const field = openFees(["Cleaning", "Lift"]);
    typeAmount(field, 1, "12.000,000");

    fireEvent.click(button(field, "Remove"));
    expect(names(field)).toEqual(["Lift"]);
    expect(amounts(field)[0].value).toBe("12.000,000");
    expect(within(field).getByText(INVALID)).toBeTruthy();
  });

  it("feeRows_removedFee_takesTheMessagesOfTheSaveCheck", async () => {
    const save = vi.fn();
    const field = openFees(["Cleaning", "Lift"], save);
    typeAmount(field, 1, "2.000.000");
    await trySave();
    expect(save).not.toHaveBeenCalled();
    expect(amounts(field).map((box) => box.getAttribute("aria-invalid"))).toEqual(["true", null]);

    fireEvent.click(button(field, "Remove"));
    expect(amounts(field).map((box) => [box.value, box.getAttribute("aria-invalid")])).toEqual([["2.000.000", null]]);
  });

  it("feeRows_removedFee_nextFeeKeepsItsOwnMessage_andTheNextCheckMarksItAgain", async () => {
    const field = openFees(["Cleaning", "Lift"]);
    typeAmount(field, 0, "1.000.000");
    await trySave();
    fireEvent.click(button(field, "Remove"));
    expect(within(amounts(field)[0].closest("div") as HTMLElement).getByText(REQUIRED)).toBeTruthy();

    // A fee added after the check was not checked yet; the next check marks both.
    fireEvent.click(button(field, "Add a fee"));
    expect(amounts(field).map((box) => box.getAttribute("aria-invalid"))).toEqual(["true", null]);
    await trySave();
    expect(amounts(field).map((box) => box.getAttribute("aria-invalid"))).toEqual(["true", "true"]);
  });

  it("feeRows_removedFee_focusStaysInTheList", () => {
    const field = openFees(["Cleaning", "Lift", "Garden"]);
    const remove = (at: number) => {
      button(field, "Remove", at).focus();
      fireEvent.click(button(field, "Remove", at));
    };
    remove(0);
    expect(document.activeElement).toBe(button(field, "Remove", 0));
    remove(1);
    expect(document.activeElement).toBe(button(field, "Remove", 0));
    remove(0);
    expect(document.activeElement).toBe(button(field, "Add a fee"));
  });

  it("feeRows_spaceLeavesTheChecklist_itsMessagesGoAndTheFeesKeepTheirs (SV-411)", async () => {
    const { rerender } = render(termsOf(emptyContent("PARTS")));
    const field = addFees(["Cleaning", "Lift"]);
    typeAmount(field, 1, "2.000.000");
    // The minimum term of the second space is left empty too.
    const terms = () => screen.getAllByRole("group", { name: "Minimum term (months)" });
    fireEvent.click(within(terms()[1]).getByRole("radio", { name: "Recorded" }));
    await trySave();
    fireEvent.click(button(field, "Remove"));

    const content = emptyContent("PARTS");
    for (const group of [content.identification, content.terms]) group.spaces = group.spaces?.filter((space) => space.spaceId === P2) as never;
    rerender(termsOf(content));
    expect(terms()).toHaveLength(1);
    // Its value and its source.
    expect(terms()[0].querySelectorAll("[aria-invalid=true]")).toHaveLength(2);
    expect(amounts(field).map((box) => [box.value, box.getAttribute("aria-invalid")])).toEqual([["2.000.000", null]]);
  });
});
