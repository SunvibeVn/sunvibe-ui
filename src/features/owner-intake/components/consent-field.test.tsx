import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";

import messages from "@/i18n/messages/vi.json";

import { consentCheckboxId, consentDescribedBy, consentErrorId, consentNoticeId } from "../lib/consent";
import { ConsentField } from "./consent-field";

const texts = messages.OwnerIntake.consent;

const withMessages = (node: ReactNode) => (
  <NextIntlClientProvider locale="vi" messages={messages} timeZone="Asia/Ho_Chi_Minh">
    {node}
  </NextIntlClientProvider>
);

// Pin (design-system-foundation spec 6.4, U-31): the consent box's ids, ARIA and texts; the consent text stays word for
// word (BR-9 of owner intake).
describe("ConsentField (pin)", () => {
  it("consentField_idsAriaAndTexts", () => {
    const { unmount } = render(withMessages(<ConsentField checked={false} onChange={() => {}} />));

    const box = screen.getByRole("checkbox") as HTMLInputElement;
    expect(box.id).toBe(consentCheckboxId);
    expect(box.required).toBe(true);
    expect(box.hasAttribute("aria-invalid")).toBe(false);
    expect(box.getAttribute("aria-describedby")).toBe(consentDescribedBy(false));
    expect(box.closest("label")?.textContent).toBe(`${texts.label}*`);
    expect(document.getElementById(consentNoticeId)?.textContent).toBe(texts.notice);
    expect(document.getElementById(consentErrorId)).toBeNull();
    unmount();

    const error = "Vui lòng đánh dấu đồng ý để Sunvibe liên hệ.";
    render(withMessages(<ConsentField checked={false} onChange={() => {}} error={error} />));
    const invalid = screen.getByRole("checkbox");
    expect(invalid.getAttribute("aria-invalid")).toBe("true");
    expect(invalid.getAttribute("aria-describedby")).toBe(consentDescribedBy(true));
    expect(document.getElementById(consentErrorId)?.textContent).toBe(error);
  });

  // design-system-foundation spec 4.9 "/list-with-us": the checkbox in the primary colour with the focus outline.
  it("consentField_checkboxFocusAndAccent", () => {
    render(withMessages(<ConsentField checked={false} onChange={() => {}} />));

    const tokens = (screen.getByRole("checkbox").getAttribute("class") ?? "").split(/\s+/);
    expect(tokens).toEqual(expect.arrayContaining(["accent-primary", "focus-visible:outline-2", "focus-visible:outline-focus"]));
    expect(tokens).not.toContain("accent-orange-600");
  });
});
