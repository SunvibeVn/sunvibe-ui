import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider, useFormatter, useLocale, useTranslations } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import { messagesFor } from "@/i18n/area-messages.server";
import messages from "@/i18n/messages/vi.json";

import { AreaMessagesProvider } from "./area-messages-provider";

function Texts() {
  const session = useTranslations("Session");
  const listing = useTranslations("ListingDetail");
  const intake = useTranslations("OwnerIntake.page.error");
  const format = useFormatter();
  return (
    <ul>
      <li>{session("loading")}</li>
      <li>{listing("error.title")}</li>
      <li>{intake("title")}</li>
      <li>{useLocale()}</li>
      <li>{format.dateTime(new Date("2026-12-22T20:30:00Z"), { hour: "2-digit", minute: "2-digit" })}</li>
    </ul>
  );
}

describe("AreaMessagesProvider (SV-026)", () => {
  it("addsTheAreasTexts_andKeepsTheOnesAbove_theLocaleAndTheTimeZone", () => {
    const onError = vi.fn();
    render(
      <NextIntlClientProvider locale="vi" timeZone="Asia/Ho_Chi_Minh" messages={messagesFor("root")} onError={onError}>
        <AreaMessagesProvider messages={messagesFor("public-site")}>
          <AreaMessagesProvider messages={messagesFor("list-with-us")}>
            <Texts />
          </AreaMessagesProvider>
        </AreaMessagesProvider>
      </NextIntlClientProvider>,
    );

    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      messages.Session.loading,
      messages.ListingDetail.error.title,
      messages.OwnerIntake.page.error.title,
      "vi",
      "03:30",
    ]);
    expect(onError).not.toHaveBeenCalled();
  });
});
