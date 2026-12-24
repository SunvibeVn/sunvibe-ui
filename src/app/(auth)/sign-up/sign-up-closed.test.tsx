import { readdirSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/sign-up",
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import { resolveServerTree } from "../auth-page.test-support";
// Read once here, outside the time of a test: the pages bring in the forms and their packages (SV-404). Each test still
// loads its page anew after resetModules, with its own build settings.
import "./page";
import "./phone/page";

const props = { searchParams: Promise.resolve({ expired: "1" }), params: Promise.resolve({}) };

const PAGES = {
  "page.tsx": () => import("./page"),
  "details/page.tsx": () => import("./details/page"),
  "phone/page.tsx": () => import("./phone/page"),
  "verify/page.tsx": () => import("./verify/page"),
};

// SV-136, SV-140 (auth-email-access hardening spec 5.1, state sign-in-only): while sign-up is closed every page under
// /sign-up is the same notice, whatever the phone channel is, and nothing on it can send.
describe("the sign-up pages while sign-up is closed", () => {
  beforeEach(() => {
    vi.resetModules();
    router.replace.mockClear();
    vi.stubEnv("NEXT_PUBLIC_AUTH_SIGNUP_OPEN", "false");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("signUpClosed_coversEveryPage", () => {
    const pages = readdirSync(path.join(process.cwd(), "src/app/(auth)/sign-up"), { recursive: true, encoding: "utf8" })
      .map((name) => name.replaceAll("\\", "/"))
      .filter((name) => /(?:^|\/)page\.tsx$/.test(name));
    expect(pages.sort()).toEqual(Object.keys(PAGES).sort());
  });

  it.each(
    Object.entries(PAGES).flatMap(([page, load]) => (["off", "legacy-login", "on"] as const).map((mode) => ({ page, mode, load }))),
  )("signUpClosed_noticeWithoutForm: $page, phone $mode", async ({ load, mode }) => {
    vi.stubEnv("NEXT_PUBLIC_AUTH_PHONE_MODE", mode);
    const pageModule = await load();
    const Page = pageModule.default as (pageProps: typeof props) => ReactNode;
    const { container } = render(await resolveServerTree(Page(props)));

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Sign-up isn't open yet.");
    expect(container.querySelector("form, input, button, textarea, select")).toBeNull();
    expect(screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([["Log in", "/login"]]);
    expect(container.textContent).toBe("Sign-up isn't open yet.Already have an account? Log in");
    expect(router.replace).not.toHaveBeenCalled();

    const metadata = "generateMetadata" in pageModule ? await pageModule.generateMetadata() : pageModule.metadata;
    expect(metadata.title).toBe("Sign-up isn't open yet");
  });
});
