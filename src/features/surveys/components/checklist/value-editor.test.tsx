import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import en from "@/i18n/messages/en.json";

import type { ChecklistProblem } from "../../schemas/checklist";

import { type ValueKind, ValueEditor } from "./value-editor";

/** What the editor reports after `typed` is entered in an empty field of this kind. */
function reported(kind: ValueKind, typed: string): unknown[] {
  const onChange = vi.fn();
  const { unmount } = render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <ValueEditor id="f" label="Field" kind={kind} value={null} onChange={onChange} problems={{}} />
    </NextIntlClientProvider>,
  );
  fireEvent.change(screen.getByRole("textbox"), { target: { value: typed } });
  unmount();
  return onChange.mock.calls.map((call) => call[0]);
}

describe("ValueEditor numbers (survey-checklist SV-247)", () => {
  it("reads a rent typed with thousands separators as the whole amount", () => {
    expect(reported({ kind: "rent" }, "1.500.000")).toEqual([{ amount: 1500000, currency: "VND", unit: "MONTH" }]);
    expect(reported({ kind: "rent" }, "1,500,000")).toEqual([{ amount: 1500000, currency: "VND", unit: "MONTH" }]);
    expect(reported({ kind: "rent" }, "8000000")).toEqual([{ amount: 8000000, currency: "VND", unit: "MONTH" }]);
  });

  it("reads an area with a dot or a comma and one decimal as a decimal", () => {
    expect(reported({ kind: "area" }, "34.4")).toEqual([34.4]);
    expect(reported({ kind: "area" }, "34,4")).toEqual([34.4]);
    expect(reported({ kind: "area" }, "34")).toEqual([34]);
  });

  it("reports no value for text that is not a number", () => {
    expect(reported({ kind: "area" }, "abc")).toEqual([null]);
  });

  it("reports no value for 4.25 x 8.1 = 34.425: a dot or comma is a decimal point in an area and it has one decimal", () => {
    expect(reported({ kind: "area" }, "34.425")).toEqual([null]);
    expect(reported({ kind: "area" }, "34,425")).toEqual([null]);
  });

  it("never reads a thousands-grouped area as 1000 times too small: 1.200, 1,200 and 34.400 report no value", () => {
    expect(reported({ kind: "area" }, "1.200")).toEqual([null]);
    expect(reported({ kind: "area" }, "1,200")).toEqual([null]);
    expect(reported({ kind: "area" }, "34.400")).toEqual([null]);
  });

  it("still reads whole and one-decimal areas", () => {
    expect(reported({ kind: "area" }, "1200")).toEqual([1200]);
    expect(reported({ kind: "area" }, "1.2")).toEqual([1.2]);
    expect(reported({ kind: "area" }, "34.4")).toEqual([34.4]);
  });

  it("reports no value for a money amount that is not whole digits or groups of three (SV-176 rule)", () => {
    expect(reported({ kind: "rent" }, "0,500")).toEqual([{ amount: null, currency: "VND", unit: "MONTH" }]);
    expect(reported({ kind: "rent" }, "12.000,000")).toEqual([{ amount: null, currency: "VND", unit: "MONTH" }]);
    expect(reported({ kind: "rent" }, "12,5")).toEqual([{ amount: null, currency: "VND", unit: "MONTH" }]);
    expect(reported({ kind: "rent" }, "012.000")).toEqual([{ amount: null, currency: "VND", unit: "MONTH" }]);
  });

  it("still reads well-formed money: 1.500, 12 000 000, 800000", () => {
    expect(reported({ kind: "rent" }, "1.500")).toEqual([{ amount: 1500, currency: "VND", unit: "MONTH" }]);
    expect(reported({ kind: "rent" }, "12 000 000")).toEqual([{ amount: 12000000, currency: "VND", unit: "MONTH" }]);
    expect(reported({ kind: "rent" }, "800000")).toEqual([{ amount: 800000, currency: "VND", unit: "MONTH" }]);
  });

  it("does not group thousands in a whole-number cell: 1.000 is not a valid count", () => {
    expect(reported({ kind: "integer", min: 0, max: 50 }, "1.000")).toEqual([null]);
    expect(reported({ kind: "integer", min: 0, max: 50 }, "12")).toEqual([12]);
  });
});

/** The text a box shows. */
const shownIn = (element: HTMLElement) => (element as HTMLInputElement).value;

/** The editor with its value held and passed back, as the field control does. */
function Held({ kind, problems = {} }: { kind: ValueKind; problems?: Readonly<Record<string, ChecklistProblem>> }) {
  const [value, setValue] = useState<unknown>(null);
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <ValueEditor id="f" label="Field" kind={kind} value={value} onChange={setValue} problems={problems} />
    </NextIntlClientProvider>
  );
}

/** The editor with a value set from outside and a mock onChange that never feeds it back. */
function Outside({ kind, value, onChange }: { kind: ValueKind; value: unknown; onChange(value: unknown): void }) {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <ValueEditor id="f" label="Field" kind={kind} value={value} onChange={onChange} problems={{}} />
    </NextIntlClientProvider>
  );
}

describe("ValueEditor shown text (survey-checklist SV-247 pin)", () => {
  it("numberCell_outsideValue_replacesTypedText", () => {
    const onChange = vi.fn();
    const { rerender } = render(<Outside kind={{ kind: "area" }} value={null} onChange={onChange} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "34.425" } });
    expect(shownIn(screen.getByRole("textbox"))).toBe("34.425");
    rerender(<Outside kind={{ kind: "area" }} value={50} onChange={onChange} />);
    expect(shownIn(screen.getByRole("textbox"))).toBe("50");
  });

  it("rentCell_ownerFormValue_replacesTypedAmount", () => {
    const onChange = vi.fn();
    const { rerender } = render(<Outside kind={{ kind: "rent" }} value={null} onChange={onChange} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "0,500" } });
    expect(shownIn(screen.getByRole("textbox"))).toBe("0,500");
    rerender(<Outside kind={{ kind: "rent" }} value={{ amount: 14000000, currency: "VND", unit: "MONTH" }} onChange={onChange} />);
    expect(shownIn(screen.getByRole("textbox"))).toBe("14000000");
  });

  it("numberCell_typedText_keptWhileReadOrNotRead", () => {
    const area = render(<Held kind={{ kind: "area" }} />);
    for (const typed of ["36", "34,4", "34.425"]) {
      fireEvent.change(screen.getByRole("textbox"), { target: { value: typed } });
      expect(shownIn(screen.getByRole("textbox"))).toBe(typed);
    }
    area.unmount();
    render(<Held kind={{ kind: "rent" }} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "1.500.000" } });
    expect(shownIn(screen.getByRole("textbox"))).toBe("1.500.000");
  });

  // SV-247 pinned the old behaviour here (spec risk R-4: the text stayed on the row the next fee moved into); SV-324
  // changed it on purpose. The rows with the text of each fee are in terms-panel.test.tsx, on the real panel.
  it("feeRows_removedFee_takesTextNotReadWithIt", () => {
    const onChange = vi.fn();
    const fees = { kind: "fees" } as const;
    const first = render(
      <Outside
        kind={fees}
        value={[
          { name: "A", amount: null, chargeUnit: null },
          { name: "B", amount: null, chargeUnit: null },
        ]}
        onChange={onChange}
      />,
    );
    fireEvent.change(screen.getAllByLabelText("Amount (VND)")[0], { target: { value: "0,500" } });
    expect(shownIn(screen.getAllByLabelText("Amount (VND)")[0])).toBe("0,500");
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]);
    expect(onChange.mock.calls.at(-1)?.[0]).toEqual([{ name: "B", amount: null, chargeUnit: null }]);
    first.rerender(<Outside kind={fees} value={[{ name: "B", amount: null, chargeUnit: null }]} onChange={onChange} />);
    expect(screen.getAllByLabelText("Amount (VND)")).toHaveLength(1);
    expect(shownIn(screen.getByRole("textbox", { name: "Fee" }))).toBe("B");
    expect(shownIn(screen.getByLabelText("Amount (VND)"))).toBe("");
    first.unmount();

    const priced = { name: "B", amount: { amount: 2000000, currency: "VND" }, chargeUnit: null };
    const second = render(<Outside kind={fees} value={[{ name: "A", amount: null, chargeUnit: null }, priced]} onChange={onChange} />);
    fireEvent.change(screen.getAllByLabelText("Amount (VND)")[0], { target: { value: "0,500" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]);
    second.rerender(<Outside kind={fees} value={[priced]} onChange={onChange} />);
    expect(shownIn(screen.getByLabelText("Amount (VND)"))).toBe("2000000");
  });
});

/** What the editor reports after `typed` is entered in the "Amount (VND)" box of an editor holding `value`. */
function reportedAt(kind: ValueKind, value: unknown, typed: string): unknown[] {
  const onChange = vi.fn();
  const { unmount } = render(<Outside kind={kind} value={value} onChange={onChange} />);
  fireEvent.change(screen.getByLabelText("Amount (VND)"), { target: { value: typed } });
  unmount();
  return onChange.mock.calls.map((call) => call[0]);
}

describe("ValueEditor nested money cells (survey-checklist SV-247)", () => {
  // survey-checklist SV-247: the deposit, charge and fee amounts read by the owner-leads SV-176 whole-amount rule.
  it("nestedMoney_sv176Rule_readOrRefused", () => {
    const deposit = { basis: "AMOUNT", months: null, amount: null };
    expect(reportedAt({ kind: "deposit" }, deposit, "1.500.000")).toEqual([{ ...deposit, amount: { amount: 1500000, currency: "VND" } }]);
    expect(reportedAt({ kind: "deposit" }, deposit, "0,500")).toEqual([deposit]);
    expect(reportedAt({ kind: "deposit" }, deposit, "12.000,000")).toEqual([deposit]);

    const charge = { basis: "AMOUNT", amount: null, chargeUnit: null, note: null };
    expect(reportedAt({ kind: "charge" }, charge, "3.500")).toEqual([{ ...charge, amount: { amount: 3500, currency: "VND" } }]);
    expect(reportedAt({ kind: "charge" }, charge, "0,500")).toEqual([charge]);

    const fees = [{ name: "", amount: null, chargeUnit: null }];
    expect(reportedAt({ kind: "fees" }, fees, "12 000")).toEqual([[{ name: "", amount: { amount: 12000, currency: "VND" }, chargeUnit: null }]]);
    expect(reportedAt({ kind: "fees" }, fees, "12.000,000")).toEqual([fees]);
  });
});

describe("ValueEditor text that did not read (survey-checklist SV-247)", () => {
  const INVALID = "Enter a valid value.";
  const REQUIRED = "Fill in this field.";

  // survey-checklist SV-247: a number cell whose text did not read says so once the user leaves it.
  it("numberCell_leftWithTextNotRead_saysInvalid", () => {
    const area = render(<Held kind={{ kind: "area" }} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "34.425" } });
    expect(screen.queryByText(INVALID)).toBeNull();
    fireEvent.blur(screen.getByRole("textbox"));
    expect(screen.getByText(INVALID)).toBeTruthy();
    expect(screen.getByRole("textbox").getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "34.4" } });
    expect(screen.queryByText(INVALID)).toBeNull();
    area.unmount();

    render(<Held kind={{ kind: "rent" }} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "0,500" } });
    fireEvent.blur(screen.getByRole("textbox"));
    expect(screen.getByText(INVALID)).toBeTruthy();
  });

  // survey-checklist SV-247: a save problem on a cell whose text did not read names the text, not a missing value.
  it("numberCell_saveProblemOnTextNotRead_saysInvalid", () => {
    const typed = render(<Held kind={{ kind: "area" }} problems={{ "": "required" }} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "34.425" } });
    expect(screen.getByText(INVALID)).toBeTruthy();
    expect(screen.queryByText(REQUIRED)).toBeNull();
    typed.unmount();

    render(<Held kind={{ kind: "area" }} problems={{ "": "required" }} />);
    expect(screen.getByText(REQUIRED)).toBeTruthy();
  });

  // survey-checklist SV-247: a number set from outside the cell replaces the text and its message.
  it("numberCell_outsideValue_removesMessage", () => {
    const onChange = vi.fn();
    const { rerender } = render(<Outside kind={{ kind: "area" }} value={null} onChange={onChange} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "34.425" } });
    fireEvent.blur(screen.getByRole("textbox"));
    expect(screen.getByText(INVALID)).toBeTruthy();
    rerender(<Outside kind={{ kind: "area" }} value={50} onChange={onChange} />);
    expect(screen.queryByText(INVALID)).toBeNull();
  });
});

describe("ValueEditor, the note of a choice (survey-checklist SV-448)", () => {
  const F = en.OwnerLeads.checklist.fields;
  const V = en.OwnerLeads.checklist.values;

  /** The editor over `start`, as the field control holds it; `value()` is what the next save sends. */
  function edit(kind: ValueKind, start: unknown) {
    let held = start;
    const ui = () => (
      <Outside
        kind={kind}
        value={held}
        onChange={(next) => {
          held = next;
          rerender(ui());
        }}
      />
    );
    const { rerender } = render(ui());
    return { value: () => held };
  }
  const choose = (label: string, option: string) => {
    const select = screen.getByLabelText<HTMLSelectElement>(label);
    const found = [...select.options].find((item) => item.text === option);
    fireEvent.change(select, { target: { value: found?.value } });
  };
  const note = (label: string) => screen.queryByLabelText<HTMLTextAreaElement>(label)?.value;
  const NOTHING_CHOSEN = en.OwnerLeads.checklist.panel.choose;

  it("access_partToAll_dropsTheNote", () => {
    const editor = edit({ kind: "actualAccess" }, { extent: "ENTERED_PART", note: "the back room" });
    expect(note(F.accessNote)).toBe("the back room");
    choose("Field", V.extent.ENTERED_ALL);
    expect(note(F.accessNote)).toBeUndefined();
    expect(editor.value()).toEqual({ extent: "ENTERED_ALL", note: null });
    choose("Field", V.extent.ENTERED_PART);
    expect(note(F.accessNote)).toBe("");
  });

  it("access_choiceTakenBack_dropsTheNote", () => {
    const editor = edit({ kind: "actualAccess" }, { extent: "ENTERED_PART", note: "the back room" });
    choose("Field", NOTHING_CHOSEN);
    expect(editor.value()).toEqual({ extent: null, note: null });
  });

  const SEEN = { result: "INSPECTED", noneObserved: false, note: "a stain", notEnteredReason: null };

  it.each([
    ["nothing seen", F.nothingSeen, true],
    ["no answer", NOTHING_CHOSEN, null],
  ])("areaCheck_somethingSeenTo_%s_dropsTheNote", (_, option, noneObserved) => {
    const editor = edit({ kind: "areaCheck" }, SEEN);
    expect(note(F.checkNote)).toBe("a stain");
    choose(F.noneObserved, option);
    expect(note(F.checkNote)).toBeUndefined();
    expect(editor.value()).toEqual({ ...SEEN, noneObserved, note: null });
  });

  it("areaCheck_notEnteredToInspected_dropsTheNote", () => {
    const editor = edit({ kind: "areaCheck" }, { result: "NOT_ENTERED", noneObserved: null, note: "seen from outside", notEnteredReason: "locked" });
    choose(F.checkResult, V.areaCheck.INSPECTED);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(editor.value()).toEqual({ result: "INSPECTED", noneObserved: null, note: null, notEnteredReason: null });
  });

  it("areaCheck_choiceTakenBack_dropsTheNote", () => {
    const editor = edit({ kind: "areaCheck" }, SEEN);
    choose(F.checkResult, NOTHING_CHOSEN);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(editor.value()).toEqual({ result: null, noneObserved: null, note: null, notEnteredReason: null });
  });

  it("areaCheck_somethingSeenToNotEntered_keepsTheNote", () => {
    const editor = edit({ kind: "areaCheck" }, SEEN);
    choose(F.checkResult, V.areaCheck.NOT_ENTERED);
    expect(note(F.notEnteredNote)).toBe("a stain");
    expect(editor.value()).toEqual({ result: "NOT_ENTERED", noneObserved: null, note: "a stain", notEnteredReason: "" });
  });

  it.each([
    ["something seen", { noneObserved: false, note: "gate closes at 23:00" }],
    ["none seen", { noneObserved: true, note: null }],
  ])("observation_%s_takenBack_isNoAnswer", (_, start) => {
    const editor = edit({ kind: "observation" }, start);
    choose("Field", NOTHING_CHOSEN);
    expect(screen.getByLabelText<HTMLSelectElement>("Field").value).toBe("");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(editor.value()).toEqual({ noneObserved: null, note: null });
  });

  it("observation_eitherAnswer_writesWhatItWroteBefore", () => {
    const editor = edit({ kind: "observation" }, { noneObserved: false, note: "gate closes at 23:00" });
    choose("Field", V.noneObserved);
    expect(editor.value()).toEqual({ noneObserved: true, note: null });
    choose("Field", F.somethingSeen);
    expect(editor.value()).toEqual({ noneObserved: false, note: "" });
  });

  it.each([
    ["charge", { kind: "charge" } as const, { basis: "AMOUNT", amount: null, chargeUnit: null, note: "with water" }, V.chargeBasis.INCLUDED, F.chargeNote, "with water"],
    ["pets", { kind: "pets" } as const, { policy: "CONDITIONAL", note: "small dogs" }, V.pets.ALLOWED, F.petsNote, "small dogs"],
  ])("%s_anotherChoice_keepsTheNoteItStillShows", (_, kind, start, option, label, text) => {
    const editor = edit(kind, start);
    choose("Field", option);
    expect(note(label)).toBe(text);
    expect(editor.value()).toMatchObject({ note: text });
  });
});

describe("ValueEditor, the amount to send (survey-checklist SV-269)", () => {
  const F = en.OwnerLeads.checklist.fields;
  const DEPOSIT = { basis: "AMOUNT", months: null, amount: null };
  const CHARGE = { basis: "AMOUNT", amount: null, chargeUnit: null, note: null };
  const CELLS: [name: string, kind: ValueKind, start: unknown, label: string][] = [
    ["rent", { kind: "rent" }, null, "Field"],
    ["deposit", { kind: "deposit" }, DEPOSIT, F.depositAmount],
    ["charge", { kind: "charge" }, CHARGE, F.chargeAmount],
    ["fee", { kind: "fees" }, [{ name: "Lift", amount: null, chargeUnit: null }], F.feeAmount],
  ];

  /** The money cell over `start`, holding what it reports, as the field control does. */
  function cell(kind: ValueKind, start: unknown, label: string) {
    let held = start;
    const ui = () => (
      <Outside
        kind={kind}
        value={held}
        onChange={(next) => {
          held = next;
          rerender(ui());
        }}
      />
    );
    const { rerender } = render(ui());
    const input = screen.getByLabelText<HTMLInputElement>(label);
    const plain = (element: Element | null) => element?.textContent?.replace(/\s/g, " ");
    return {
      input,
      type: (text: string) => fireEvent.change(input, { target: { value: text } }),
      leave: () => fireEvent.blur(input),
      set: (value: unknown) => {
        held = value;
        rerender(ui());
      },
      value: () => held,
      /** The line under the input, "" while it is empty. */
      line: () => plain(document.getElementById(`${input.id}-send`)),
      /** What a screen reader reads out by itself. */
      readOut: () => plain(document.querySelector("[aria-live=polite]")),
    };
  }

  it.each(CELLS)("%s_typedAmount_showsWhatTheBodyCarries", (_, kind, start, label) => {
    const amount = cell(kind, start, label);
    expect(amount.line()).toBe("");
    amount.type("12,500");
    expect(amount.line()).toBe("Amount to send: 12.500 ₫");
    expect(JSON.stringify(amount.value())).toMatch(/"amount":12500\b/);
    // The text stays as typed.
    expect(amount.input.value).toBe("12,500");
    amount.type("12,5");
    expect(amount.line()).toBe("");
  });

  // 0 is a confirmed "free" or "no deposit" for every amount but the rent (BR-5), and 15 digits are the most.
  it.each(CELLS)("%s_amountTheSaveRefuses_isNotShownAsSent", (name, kind, start, label) => {
    const amount = cell(kind, start, label);
    amount.type("0");
    expect(amount.line()).toBe(name === "rent" ? "" : "Amount to send: 0 ₫");
    amount.type("9".repeat(15));
    expect(amount.line()).toBe("Amount to send: 999.999.999.999.999 ₫");
    amount.type("1".repeat(16));
    expect(amount.line()).toBe("");
  });

  // "To send" would be untrue under an amount that is stored: the group beside it says "Saved".
  it("amount_nobodyTyped_hasNoLine", () => {
    const rent = cell({ kind: "rent" }, { amount: 5000000, currency: "VND", unit: "MONTH" }, "Field");
    rent.leave();
    expect(rent.line()).toBe("");
    rent.set({ amount: 14000000, currency: "VND", unit: "MONTH" });
    expect(rent.line()).toBe("");
  });

  it("amount_replacedFromOutsideAfterTyping_lineFollows_andIsNotReadOut", () => {
    const rent = cell({ kind: "rent" }, null, "Field");
    rent.type("12,500");
    rent.leave();
    rent.set({ amount: 14000000, currency: "VND", unit: "MONTH" });
    expect(rent.input.value).toBe("14000000");
    expect(rent.line()).toBe("Amount to send: 14.000.000 ₫");
    expect(rent.readOut()).toBe("Amount to send: 12.500 ₫");
  });

  // Not while the person types: a screen reader may read out each change of the description of the field in use.
  it("amount_describesItsFieldOnceLeft_besideTheMessage", () => {
    const rent = cell({ kind: "rent" }, null, "Field");
    expect(rent.input.getAttribute("aria-describedby")).toBeNull();
    rent.type("12,500");
    expect(rent.input.getAttribute("aria-describedby")).toBeNull();
    rent.leave();
    expect(rent.input.getAttribute("aria-describedby")).toBe("f-amount-send");
    rent.type("12,5");
    rent.leave();
    expect(rent.input.getAttribute("aria-describedby")).toBe("f-amount-error");
  });

  // The page saves by itself while the person types: a new amount is read out once, when they leave the field.
  it("amount_isReadOutOnceTheFieldIsLeft_notAtEachKey", () => {
    const rent = cell({ kind: "rent" }, { amount: 5000000, currency: "VND", unit: "MONTH" }, "Field");
    rent.leave();
    expect(rent.readOut()).toBe("");
    for (const text of ["1", "12", "12,", "12,500"]) {
      rent.type(text);
      expect(rent.readOut()).toBe("");
    }
    rent.leave();
    expect(rent.readOut()).toBe("Amount to send: 12.500 ₫");
    rent.type("12,5000");
    expect(rent.readOut()).toBe("");
  });

  it.each([
    ["area", { kind: "area" }],
    ["integer", { kind: "integer", min: 0, max: 50 }],
  ] as [string, ValueKind][])("%s_isNoAmount_andHasNoLine", (_, kind) => {
    render(<Held kind={kind} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "12" } });
    expect(document.body.textContent).not.toContain("Amount to send");
    expect(document.querySelector("[aria-live]")).toBeNull();
  });
});
