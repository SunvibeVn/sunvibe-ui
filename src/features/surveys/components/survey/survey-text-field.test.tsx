import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import en from "@/i18n/messages/en.json";

import { SurveyTextField } from "./survey-text-field";

const noop = () => undefined;
const field = (value: string, rows?: number, onChange: (value: string) => void = noop) => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
    <SurveyTextField id="note" label="Note" value={value} onChange={onChange} rows={rows} />
  </NextIntlClientProvider>
);
const box = () => screen.getByRole<HTMLInputElement | HTMLTextAreaElement>("textbox", { name: "Note" });
const type = (value: string) => fireEvent.change(box(), { target: { value } });

/** Holds the text as a checklist group does: a value that differs only by an outer space is no change. */
function TrimmingParent({ rows }: { rows?: number }) {
  const [value, setValue] = useState("");
  return field(value, rows, (next) => setValue(next.trim() === value.trim() ? value : next));
}

describe.each([
  ["input", undefined],
  ["textarea", 3],
])("SurveyTextField shows what its parent gives: %s", (_name, rows) => {
  it("textField_parentValue_isShown", () => {
    render(field("Two rooms", rows));
    expect(box().value).toBe("Two rooms");
  });

  it("textField_hasTheAttributesOfTheOtherTextFields", () => {
    render(field("", rows));
    expect(["autocomplete", "spellcheck"].map((name) => box().getAttribute(name))).toEqual(["off", "false"]);
  });

  it("textField_valueChangedFromOutside_isShown", () => {
    const { rerender } = render(field("Two rooms", rows));
    rerender(field("Three rooms", rows));
    expect(box().value).toBe("Three rooms");
  });
});

describe.each([
  ["input", undefined],
  ["textarea", 3],
])("SurveyTextField keeps what is typed (survey-checklist AS-6): %s", (_name, rows) => {
  it("textField_spaceAtTheEnd_staysAndTheNextLetterFollows", () => {
    render(<TrimmingParent rows={rows} />);
    for (const text of ["abc", "abc ", "abc d"]) {
      type(text);
      expect(box().value).toBe(text);
    }
  });

  it("textField_answerDuringComposition_keepsTheBox", () => {
    const { rerender } = render(field("", rows));
    fireEvent.compositionStart(box());
    type("nha ");
    rerender(field("nha", rows));
    expect(box().value).toBe("nha ");
  });

  it("textField_macText_answerInNfc_keepsTheBox", () => {
    const typed = "nh\u00e0".normalize("NFD");
    const { rerender } = render(field("", rows));
    type(typed);
    rerender(field(typed.normalize("NFC"), rows));
    expect(box().value).toBe(typed);
  });

  it("textField_otherValueFromOutside_replacesTheTypedText", () => {
    const { rerender } = render(field("abc", rows));
    type("abc ");
    expect(box().value).toBe("abc ");
    rerender(field("xyz", rows));
    expect(box().value).toBe("xyz");
  });
});
