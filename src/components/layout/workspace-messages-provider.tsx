"use client";

import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";

import en from "@/i18n/messages/en.json";

/**
 * The texts of the staff workspace: every English one, in place of the Vietnamese ones above it (C-41). A module of the
 * browser imports them, so they are one script that all workspace pages share and the browser keeps. As a prop from the
 * layout they would be in the HTML of every page, and twice in a page rendered per request (SV-412).
 */
export function WorkspaceMessagesProvider({ children }: { children: ReactNode }) {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      {children}
    </NextIntlClientProvider>
  );
}
