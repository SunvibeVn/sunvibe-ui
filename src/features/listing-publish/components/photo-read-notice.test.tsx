import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import en from "@/i18n/messages/en.json";

import type { PhotoRetry } from "../lib/photo-model";

import { PhotoReadNotice } from "./photo-read-notice";

function renderNotice(retry: PhotoRetry) {
  const onRetry = vi.fn<() => void>();
  const notice = (state: PhotoRetry) => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <PhotoReadNotice messageKey="photos.readFailed" retry={state} onRetry={onRetry} />
    </NextIntlClientProvider>
  );
  const view = render(notice(retry));
  return { onRetry, become: (next: PhotoRetry) => view.rerender(notice(next)) };
}
const tryAgain = () => screen.getByRole("button") as HTMLButtonElement;
const status = () => screen.getByRole("status");

describe("PhotoReadNotice (listing-publish E06-S13, spec section 6, E06S13-P20, SV-393 item 7)", () => {
  it("photoReadNotice_running_statusOutsideTheAlertButtonKeepsFocus: the failure stays while the list is read again; the line that says so is a status of its own, and the pressed button keeps its text and the focus", () => {
    const { onRetry, become } = renderNotice("none");
    expect([screen.getByRole("alert").textContent, status().textContent, tryAgain().textContent]).toEqual(["The photos could not be loaded.", "", "Try again"]);
    const line = status();
    tryAgain().focus();
    fireEvent.click(tryAgain());
    expect(onRetry).toHaveBeenCalledTimes(1);
    become("running");
    expect([screen.getByRole("alert").textContent, status().textContent, tryAgain().textContent]).toEqual([
      "The photos could not be loaded.",
      "Trying again…",
      "Try again",
    ]);
    // The line was there before its text, so the text alone is read out.
    expect([status() === line, line.closest('[role="alert"]')]).toEqual([true, null]);
    expect([tryAgain().getAttribute("aria-disabled"), tryAgain().disabled, document.activeElement === tryAgain()]).toEqual(["true", false, true]);
  });

  it("photoReadNotice_runningSecondPress_dropped: a press while the list is read again asks for nothing", () => {
    const { onRetry } = renderNotice("running");
    fireEvent.click(tryAgain());
    expect(onRetry).not.toHaveBeenCalled();
  });

  it("photoReadNotice_failedAgain_itsSentencePressable: a read that failed once more says so, and can be tried again", () => {
    const { onRetry } = renderNotice("failedAgain");
    expect([status().textContent, tryAgain().getAttribute("aria-disabled")]).toEqual(["It failed again. Try again later.", null]);
    fireEvent.click(tryAgain());
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
