import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider, useFormatter, useLocale, useMessages, useTranslations } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import { messagesFor } from "@/i18n/area-messages.server";
import en from "@/i18n/messages/en.json";

import { WorkspaceMessagesProvider } from "./workspace-messages-provider";

const received = vi.fn();

function Texts() {
  const session = useTranslations("Session");
  const format = useFormatter();
  received(useMessages());
  return (
    <ul>
      <li>{session("loading")}</li>
      <li>{useLocale()}</li>
      <li>{format.dateTime(new Date("2026-12-22T20:30:00Z"), { hour: "2-digit", minute: "2-digit", hour12: false })}</li>
    </ul>
  );
}

describe("WorkspaceMessagesProvider (SV-412)", () => {
  it("replacesTheTextsAbove_withEveryEnglishText_inVietnamTime", () => {
    const onError = vi.fn();
    // Another time zone above: the workspace names its own.
    render(
      <NextIntlClientProvider locale="vi" timeZone="UTC" messages={messagesFor("root")} onError={onError}>
        <WorkspaceMessagesProvider>
          <Texts />
        </WorkspaceMessagesProvider>
      </NextIntlClientProvider>,
    );

    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([en.Session.loading, "en", "03:30"]);
    expect(received).toHaveBeenLastCalledWith(en);
    expect(onError).not.toHaveBeenCalled();
  });
});
