import { render, screen } from "@testing-library/react";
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

const props = { searchParams: Promise.resolve({}), params: Promise.resolve({}) };

/** The phone channel is a build setting that the pages read when they load. */
function build(phoneMode: "on" | "off") {
  vi.stubEnv("NEXT_PUBLIC_AUTH_PHONE_MODE", phoneMode);
}

// The steps of a sign-up while it is open, which is the case in next dev and in tests when nothing is set (SV-140 pin).
// The first step by email is pinned in sign-up-page.test.tsx.
describe("the sign-up pages while sign-up is open", () => {
  beforeEach(() => {
    vi.resetModules();
    router.replace.mockClear();
    window.sessionStorage.clear();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("signUpPage_phoneChannelOn_linksToThePhonePage", async () => {
    build("on");
    const { default: SignUpPage, metadata } = await import("./page");
    render(await resolveServerTree(SignUpPage(props)));

    expect(metadata).toEqual({ title: "Create an account" });
    expect(screen.getByRole("link", { name: "Sign up with your phone number" }).getAttribute("href")).toBe("/sign-up/phone");
  });

  it("phoneSignUpPage_phoneChannelOn_form", async () => {
    build("on");
    const { default: PhoneSignUpPage, generateMetadata } = await import("./phone/page");
    render(await resolveServerTree(PhoneSignUpPage(props)));

    expect(await generateMetadata()).toEqual({ title: "Sign up with your phone", robots: { index: false, follow: false } });
    expect(screen.getByRole("heading", { level: 1, name: "Sign up with your phone" })).toBeTruthy();
    expect(screen.getByLabelText("Phone number").getAttribute("name")).toBe("username");
    expect(screen.getByRole("button", { name: "Send verification code" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Log in" }).getAttribute("href")).toBe("/login");
  });

  it("phoneSignUpPage_phoneChannelOff_notFound", async () => {
    build("off");
    const { default: PhoneSignUpPage, generateMetadata } = await import("./phone/page");

    expect(() => PhoneSignUpPage(props)).toThrow("NOT_FOUND");
    await expect(generateMetadata()).rejects.toThrow("NOT_FOUND");
  });

  it.each([
    ["verify", "Enter your code", () => import("./verify/page")],
    ["details", "Complete your account", () => import("./details/page")],
  ])("signUpStep_%s_withoutProgress_goesToTheFirstStep", async (_step, title, load) => {
    const { default: Page, metadata } = await load();
    render(<Page />);

    expect(metadata).toEqual({ title });
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeTruthy();
    expect(router.replace).toHaveBeenCalledWith("/sign-up");
  });
});
