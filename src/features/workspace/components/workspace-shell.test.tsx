import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { RequireRole, type SessionSnapshot } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

// The edges only (E06S4-P14): the address, the session of this tab where RequireRole reads it, and the session screens,
// the sign-out and the document check, whose cookie, session API and page-reload work is not what these tests hold.
// RequireRole, hasAnyRole, workspaceNav, WorkspaceNav and the Forbidden screen are the real ones.
const { navigation, session } = vi.hoisted(() => ({
  navigation: { pathname: "/workspace/owner-leads" },
  session: { current: { status: "signed-out", user: null } as SessionSnapshot },
}));

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: () => undefined, push: () => undefined, refresh: () => undefined }),
}));

vi.mock("@/features/auth/session/use-session", () => ({ useSession: (): SessionSnapshot => session.current }));

vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  RequireSession: ({ children }: { children: ReactNode }) => children,
  useSignOutHere: () => () => undefined,
}));

vi.mock("./workspace-document", () => ({ WorkspaceDocument: ({ children }: { children: ReactNode }) => children }));

import { WorkspaceShell } from "./workspace-shell";

const FORBIDDEN_TITLE = en.Session.forbidden.title;
const MENU = en.Workspace.menu.label;
const SIGN_OUT = en.Workspace.header.signOut;

function showAs(roles: string[], pathname: string, page: ReactNode = <h1>Stub page</h1>) {
  navigation.pathname = pathname;
  session.current = {
    status: "signed-in",
    user: {
      userId: "u-1",
      fullName: "Lan Nguyen",
      username: null,
      roles,
      phoneVerified: true,
      emailVerified: true,
      requiredAction: null,
    },
  };
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <WorkspaceShell>{page}</WorkspaceShell>
    </NextIntlClientProvider>,
  );
}

it("workspaceShell_frame_marksTheRootForItsBar: focus scrolled into view stops below the bar, on the pages of the frame only (SV-422)", () => {
  const marked = () => document.documentElement.hasAttribute("data-workspace-bar");
  showAs(["CUSTOMER"], "/workspace/owner-leads").unmount();
  expect(marked()).toBe(false);
  const { unmount } = showAs(["SALE"], "/workspace/owner-leads");
  expect(marked()).toBe(true);
  unmount();
  expect(marked()).toBe(false);
});

const menuLinks = () => within(screen.getByRole("navigation", { name: MENU })).getAllByRole("link").map((link) => link.textContent);

describe("WorkspaceShell: the gate, the frame and the page (acquisition-owner-lead-queue-ui; E06S4-D16 pins)", () => {
  it("workspaceShell_customerAtOwnerLeads_forbiddenWithoutFrame: a CUSTOMER gets the 403 screen with no header, no menu, no Sign Out and no page", () => {
    showAs(["CUSTOMER"], "/workspace/owner-leads");

    expect(screen.getByText(FORBIDDEN_TITLE)).toBeTruthy();
    expect(screen.queryByRole("banner")).toBeNull();
    expect(screen.queryByRole("navigation", { name: MENU })).toBeNull();
    expect(screen.queryByRole("button", { name: SIGN_OUT })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Stub page" })).toBeNull();
  });

  it("workspaceShell_saleAtOwnerLeads_frameFiveItemsAndPage: a SALE gets the header with Sign Out, the menu's five links in order and the page inside main", () => {
    showAs(["SALE"], "/workspace/owner-leads");

    expect(within(screen.getByRole("banner")).getByRole("button", { name: SIGN_OUT })).toBeTruthy();
    expect(menuLinks()).toEqual(["SUPPLY LEADS", "SURVEYS", "AGREEMENTS", "LISTINGS", "RECONFIRMATIONS"]);
    expect(within(screen.getByRole("main")).getByRole("heading", { level: 1, name: "Stub page" })).toBeTruthy();
    expect(screen.queryByText(FORBIDDEN_TITLE)).toBeNull();
  });

  it("workspaceShell_leaderAtTerritories_frameAndPageOwnForbidden: a SALE_LEADER at the territories page gets the frame and the page's own 403 screen inside main", () => {
    showAs(
      ["SALE_LEADER"],
      "/workspace/settings/territories",
      <RequireRole anyOf={["ADMIN"]}>
        <h1>Territories stub</h1>
      </RequireRole>,
    );

    expect(within(screen.getByRole("banner")).getByRole("button", { name: SIGN_OUT })).toBeTruthy();
    expect(screen.getByRole("navigation", { name: MENU })).toBeTruthy();
    expect(within(screen.getByRole("main")).getByText(FORBIDDEN_TITLE)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Territories stub" })).toBeNull();
  });
});

describe("WorkspaceShell for a user whose only workspace role is LISTING_REVIEWER (listing-publish E06-S4, E06S4-D16)", () => {
  it("workspaceShell_reviewerOnlyAtOwnerLeads_frameTwoItemsForbidden: the frame with LISTINGS and LISTING REVIEWS and the 403 screen inside main, no page", () => {
    showAs(["LISTING_REVIEWER"], "/workspace/owner-leads");

    expect(within(screen.getByRole("banner")).getByRole("button", { name: SIGN_OUT })).toBeTruthy();
    expect(menuLinks()).toEqual(["LISTINGS", "LISTING REVIEWS"]);
    expect(within(screen.getByRole("main")).getByText(FORBIDDEN_TITLE)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Stub page" })).toBeNull();
  });

  it("workspaceShell_reviewerOnlyAtReviewQueue_page: the frame and the page at the review queue", () => {
    showAs(["LISTING_REVIEWER"], "/workspace/listings/reviews");

    expect(within(screen.getByRole("banner")).getByRole("button", { name: SIGN_OUT })).toBeTruthy();
    expect(menuLinks()).toEqual(["LISTINGS", "LISTING REVIEWS"]);
    expect(within(screen.getByRole("main")).getByRole("heading", { level: 1, name: "Stub page" })).toBeTruthy();
    expect(screen.queryByText(FORBIDDEN_TITLE)).toBeNull();
  });
});

/** The names of the menu links that carry `aria-current="page"`. */
const currentMenuLinks = () =>
  within(screen.getByRole("navigation", { name: MENU }))
    .getAllByRole("link")
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.textContent);

describe("WorkspaceShell: one current menu link on the listing pages (listing-publish E06-S16a, E06S16a-D11 pins)", () => {
  it("workspaceShell_saleAtReconfirmations_oneCurrentLink: a SALE at the listings to reconfirm has RECONFIRMATIONS as the only current link", () => {
    showAs(["SALE"], "/workspace/listings/reconfirmations");

    expect(currentMenuLinks()).toEqual(["RECONFIRMATIONS"]);
  });

  it("workspaceShell_reviewerOnlyAtReviewQueue_oneCurrentLink: a reviewer-only user at the review queue has LISTING REVIEWS as the only current link", () => {
    showAs(["LISTING_REVIEWER"], "/workspace/listings/reviews");

    expect(currentMenuLinks()).toEqual(["LISTING REVIEWS"]);
  });
});

describe("WorkspaceShell: the current link with the LISTINGS item (listing-publish E06-S16a, E06S16a-D11, UT-10)", () => {
  it("workspaceShell_adminAtListingPages_oneCurrentLink: ADMIN at the list, a listing, the two listing lists of the menu and a review page has exactly one current link, the longest href the address holds", () => {
    for (const [pathname, current] of [
      ["/workspace/listings", "LISTINGS"],
      ["/workspace/listings/01JG000000000000000000000L", "LISTINGS"],
      ["/workspace/listings/reconfirmations", "RECONFIRMATIONS"],
      ["/workspace/listings/reviews", "LISTING REVIEWS"],
      ["/workspace/listings/01JG000000000000000000000L/revisions/2/review", "LISTINGS"],
    ]) {
      const { unmount } = showAs(["ADMIN"], pathname);

      expect(currentMenuLinks()).toEqual([current]);
      unmount();
    }
  });

  it("workspaceShell_reviewerOnlyAtReviewPage_listingsCurrent: a reviewer-only user at a revision's review page has LISTINGS as the only current link", () => {
    showAs(["LISTING_REVIEWER"], "/workspace/listings/01JG000000000000000000000L/revisions/2/review");

    expect(currentMenuLinks()).toEqual(["LISTINGS"]);
  });
});
