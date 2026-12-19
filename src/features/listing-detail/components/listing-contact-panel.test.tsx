import { render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { buttonClass } from "@/components/ui/button";
import type { ListingCompanyContact } from "@/config/public-env";
import vi from "@/i18n/messages/vi.json";

import type { ListingDetailTranslate } from "../types";

import { ListingContactPanel } from "./listing-contact-panel";

// Group 10 of a listing page (listing-detail E07-S3 spec E07S3-D13, D20, 6.2; BR-5; US-4 AC-2 to AC-4; S3-AC-5,
// S3-AC-7, S3-AC-8, S3-AC-23): the contact sentence when the company's channel and hours are set, the call link when a
// number to dial is set too, and always the link to the trust policy page.
const t: ListingDetailTranslate = createTranslator({ locale: "vi", messages: vi, namespace: "ListingDetail" });

const CODE = "TD-2222-2222";
const SET: ListingCompanyContact = { channel: "0236 3 888 999", hours: "8:00 - 20:00 hằng ngày", telOrNull: null };
const SET_WITH_TEL: ListingCompanyContact = { ...SET, telOrNull: "02363888999" };
const SENTENCE = "Cần hỏi về căn này? Gọi 43space: 0236 3 888 999 (8:00 - 20:00 hằng ngày). Khi gọi, đọc mã tin: TD-2222-2222.";
const TRUST_LINK = "43space kiểm tra những gì?";

function before(first: Node, second: Node): boolean {
  return Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
}

describe("ListingContactPanel", () => {
  it("listingContactPanel_set_sentenceWithCodeAndLink", () => {
    const { container } = render(<ListingContactPanel code={CODE} contact={SET} t={t} />);

    const sentence = screen.getByText(SENTENCE);
    expect(sentence.tagName).toBe("P");
    const link = screen.getByRole("link", { name: TRUST_LINK });
    expect(link.getAttribute("href")).toBe("/trust-policy");
    expect(before(sentence, link)).toBe(true);
    // No number to dial: the channel is plain text, never a tel: link (E07S3-D20).
    expect(container.querySelector('a[href^="tel:"]')).toBeNull();
    expect(sentence.querySelector("a")).toBeNull();
  });

  it("listingContactPanel_setWithTel_callLinkAfterSentence", () => {
    const { container } = render(<ListingContactPanel code={CODE} contact={SET_WITH_TEL} t={t} />);

    const calls = container.querySelectorAll('a[href^="tel:"]');
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call.getAttribute("href")).toBe("tel:02363888999");
    expect(call.textContent).toBe("Gọi 43space");
    expect(call.tagName).toBe("A");
    const classes = (call.getAttribute("class") ?? "").split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(buttonClass().split(/\s+/)));
    const sentence = screen.getByText(SENTENCE);
    const trust = screen.getByRole("link", { name: TRUST_LINK });
    expect(before(sentence, call) && before(call, trust)).toBe(true);
  });

  it("listingContactPanel_unset_onlyLink", () => {
    const { container } = render(<ListingContactPanel code={CODE} contact={null} t={t} />);

    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe("/trust-policy");
    expect(links[0].textContent).toBe(TRUST_LINK);
    expect(container.textContent).toBe(TRUST_LINK);
    expect(container.querySelector('a[href^="tel:"], button')).toBeNull();
  });

  it("listingContactPanel_noOtherControl", () => {
    for (const contact of [null, SET, SET_WITH_TEL]) {
      const { container, unmount } = render(<ListingContactPanel code={CODE} contact={contact} t={t} />);

      expect(container.querySelector('button, input, select, textarea, form, [role="button"]')).toBeNull();
      const hrefs = Array.from(container.querySelectorAll("a"), (link) => link.getAttribute("href"));
      expect(hrefs).toEqual(contact?.telOrNull ? ["tel:02363888999", "/trust-policy"] : ["/trust-policy"]);
      // US-4 AC-4: nothing asks to rent, offers a call-back, books a viewing or names a staff member.
      expect(container.textContent ?? "").not.toMatch(/thuê ngay|gọi lại|đặt lịch|hẹn xem|xem căn|nhân viên|đăng ký/i);
      unmount();
    }
  });
});
