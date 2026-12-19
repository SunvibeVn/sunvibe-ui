import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Only the cookie read of the server item is replaced: `hint.server` reads `next/headers`, which needs a request.
vi.mock("../session/hint.server", () => ({ hasSignInHint: vi.fn() }));

import { hasSignInHint } from "../session/hint.server";

import { UserMenuLink } from "./user-menu";
import { UserMenuPanel } from "./user-menu-panel";

// The header's sign-in item of the public listing pages, read in the browser (listing-detail E07-S1 spec E07S1-D19).
// Outside a production build the hint cookie is `sv_signed_in`, without the `__Host-` prefix (browser-cookies.ts).
const HINT_SET = "sv_signed_in=gen-00000001";

function setHint(): void {
  document.cookie = `${HINT_SET}; Path=/`;
}

function clearHint(): void {
  document.cookie = "sv_signed_in=; Path=/; Max-Age=0";
}

describe("UserMenuPanel", () => {
  beforeEach(() => {
    vi.mocked(hasSignInHint).mockReset();
  });

  afterEach(() => {
    clearHint();
    vi.unstubAllGlobals();
  });

  it("userMenuPanel_serverRender_placeholderOnly", () => {
    setHint();

    const html = renderToString(<UserMenuPanel />);

    expect(html).toBe('<span aria-hidden="true" class="inline-block size-11 animate-pulse rounded-control bg-surface-muted motion-reduce:animate-none"></span>');
    expect(html).not.toContain("Log in");
    expect(html).not.toContain("Account");
    expect(html).not.toContain("<a");
  });

  it("userMenuPanel_withHint_accountLink", () => {
    setHint();

    render(<UserMenuPanel />);

    expect(screen.getByRole("link", { name: "Account" }).getAttribute("href")).toBe("/account");
    expect(screen.queryByRole("link", { name: "Log in" })).toBeNull();
  });

  it("userMenuPanel_withoutHint_logInLink", () => {
    clearHint();

    render(<UserMenuPanel />);

    expect(screen.getByRole("link", { name: "Log in" }).getAttribute("href")).toBe("/login");
    expect(screen.queryByRole("link", { name: "Account" })).toBeNull();
  });

  it("userMenuPanel_sameMarkupAsUserMenuLink", async () => {
    for (const signedIn of [true, false]) {
      if (signedIn) setHint();
      else clearHint();
      vi.mocked(hasSignInHint).mockResolvedValue(signedIn);

      const server = render(await UserMenuLink());
      const serverMarkup = server.container.innerHTML;
      server.unmount();
      const browser = render(<UserMenuPanel />);
      const browserMarkup = browser.container.innerHTML;
      browser.unmount();

      expect(browserMarkup).toBe(serverMarkup);
      expect(browserMarkup).toContain(signedIn ? "/account" : "/login");
    }
  });

  it("userMenuPanel_noFetchNoCookieWrite", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    for (const signedIn of [true, false]) {
      if (signedIn) setHint();
      else clearHint();
      const before = document.cookie;

      const { unmount } = render(<UserMenuPanel />);
      unmount();

      expect(document.cookie).toBe(before);
    }
    expect(document.cookie).toBe("");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
