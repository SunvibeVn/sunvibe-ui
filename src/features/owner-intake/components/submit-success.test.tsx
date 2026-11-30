import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import messages from "@/i18n/messages/vi.json";

import { SubmitSuccess } from "./submit-success";

const texts = messages.OwnerIntake.success;
const writeText = vi.fn<(text: string) => Promise<void>>();
const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");

beforeEach(() => {
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});

afterEach(() => {
  if (original) Object.defineProperty(navigator, "clipboard", original);
  else Reflect.deleteProperty(navigator, "clipboard");
});

// Pin (design-system-foundation spec 6.4, U-32): the success screen's focus, code, copy and restart.
describe("SubmitSuccess (pin)", () => {
  it("submitSuccess_focusCodeCopyRestart", async () => {
    const onRestart = vi.fn();
    render(
      <NextIntlClientProvider locale="vi" messages={messages} timeZone="Asia/Ho_Chi_Minh">
        <SubmitSuccess requestCode="OI-TEST-0001" onRestart={onRestart} />
      </NextIntlClientProvider>,
    );

    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: texts.title }));
    expect(screen.getByText(texts.requestCodeLabel)).toBeTruthy();
    expect(screen.getByText("OI-TEST-0001")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: texts.copy }));

    expect(writeText).toHaveBeenCalledWith("OI-TEST-0001");
    expect(await screen.findByText(texts.copied)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: texts.sendAnother }));
    expect(onRestart).toHaveBeenCalledTimes(1);
  });
});
