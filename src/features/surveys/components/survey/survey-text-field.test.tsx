import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";

import en from "@/i18n/messages/en.json";

import { SurveyTextField } from "./survey-text-field";

const noop = () => undefined;
const field = (value: string, rows?: number) => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
    <SurveyTextField id="note" label="Note" value={value} onChange={noop} rows={rows} />
  </NextIntlClientProvider>
);
const box = () => screen.getByRole<HTMLInputElement | HTMLTextAreaElement>("textbox", { name: "Note" });

describe.each([
  ["input", undefined],
  ["textarea", 3],
])("SurveyTextField shows what its parent gives: %s", (_name, rows) => {
  it("textField_parentValue_isShown", () => {
    render(field("Two rooms", rows));
    expect(box().value).toBe("Two rooms");
  });

  it("textField_valueChangedFromOutside_isShown", () => {
    const { rerender } = render(field("Two rooms", rows));
    rerender(field("Three rooms", rows));
    expect(box().value).toBe("Three rooms");
  });
});
