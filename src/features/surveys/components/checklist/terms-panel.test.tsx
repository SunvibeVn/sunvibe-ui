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
