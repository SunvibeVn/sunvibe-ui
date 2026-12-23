import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import type { SessionSnapshot } from "@/features/auth/client";
import messages from "@/i18n/messages/vi.json";

// The edge only: the session of this tab, read by the header's workspace link (as workspace-link.test.tsx), and the
// request reads of Next, which this group's frame must never call (listing-detail E07-S1 spec E07S1-D14).
vi.mock("@/features/auth/session/use-session", () => ({
  useSession: (): SessionSnapshot => ({ status: "signed-out", user: null }),
}));
vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));

import { cookies, headers } from "next/headers";

import PublicListingLayout from "./layout";

function renderLayout() {
  return render(
    <NextIntlClientProvider locale="vi" messages={messages} timeZone="Asia/Ho_Chi_Minh">
      <PublicListingLayout params={Promise.resolve({})}>
        <p>Listing body</p>
      </PublicListingLayout>
    </NextIntlClientProvider>,
  );
}

describe("the public listing route group's frame (listing-detail E07-S1 spec E07S1-D14)", () => {
  it("publicListingLayout_shellWithWorkspaceLinkAndMenuPanel", () => {
    renderLayout();

    const banner = screen.getByRole("banner");
    const workspaceBox = banner.querySelector('span[aria-hidden="true"].w-24');
    expect(workspaceBox).not.toBeNull();
    const logIn = within(banner).getByRole("link", { name: "Log in" });
    expect(logIn.getAttribute("href")).toBe("/login");
    expect(workspaceBox!.compareDocumentPosition(logIn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const mains = screen.getAllByRole("main");
    expect(mains).toHaveLength(1);
    expect(mains[0].textContent).toBe("Listing body");
  });

  it("publicListingLayout_readsNoRequestData", () => {
    vi.mocked(cookies).mockClear();
    vi.mocked(headers).mockClear();

    renderLayout();

    expect(cookies).not.toHaveBeenCalled();
    expect(headers).not.toHaveBeenCalled();
  });

  it("publicListingLayout_groupUsesOnlyNarrowEntries", () => {
    // ESLint bans the two barrels here too (SV-351); the request reads and the two session parts only this test holds.
    // The folder is taken from this file's path: Vite turns a literal `new URL(".", import.meta.url)` into an http asset URL.
    const folder = path.dirname(fileURLToPath(import.meta.url));
    const files = readdirSync(folder, { recursive: true, encoding: "utf8" })
      .map((file) => file.replaceAll("\\", "/"))
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file));
    expect(files).toContain("layout.tsx");

    const offenders = files.filter((file) => {
      const source = readFileSync(path.join(folder, file), "utf8");
      return (
        source.includes("next/headers") ||
        /from\s+["']@\/features\/(auth|workspace)["']/.test(source) ||
        /\bUserMenu\b/.test(source) ||
        /\bGuestOnly\b/.test(source)
      );
    });
    expect(offenders).toEqual([]);
  });
});
