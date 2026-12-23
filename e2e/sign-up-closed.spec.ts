import { expect, test } from "@playwright/test";

// SV-136, SV-140 (auth-email-access hardening spec 5.1): a production build offers no sign-up unless
// NEXT_PUBLIC_AUTH_SIGNUP_OPEN is exactly "true". The first two run on the build of @production, which sets nothing, as
// the public site does:
//
//   E2E_SERVER=production npm run e2e -- --grep @production
//
// The last one, with the specs that need the form, runs on a build with sign-up open, never on that one:
//
//   E2E_SERVER=production NEXT_PUBLIC_AUTH_SIGNUP_OPEN=true npm run e2e -- --grep @sign-up-open-build
//
// None needs an API, signs anybody in or types anything.

const CLOSED = "Sign-up isn't open yet.";

test.use({ trace: "off" });

test("signUpClosed_everySignUpPage_noticeWithoutForm @production @build-only", async ({ page }) => {
  for (const path of ["/sign-up", "/sign-up/phone", "/sign-up/verify", "/sign-up/details"]) {
    const response = await page.goto(path);

    expect(response?.status(), path).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: CLOSED }), path).toBeVisible();
    await expect(page, path).toHaveURL(path);
    await expect(page.locator("form, input, textarea"), path).toHaveCount(0);
    await expect(page.locator('a[href^="/sign-up"]'), path).toHaveCount(0);
    await expect(page.getByRole("main").getByRole("link", { name: "Log in" }), path).toHaveAttribute("href", "/login");
  }
});

test("signUpClosed_noPageLinksToSignUp_logInKeepsItsForm @production @build-only", async ({ page }) => {
  for (const path of ["/", "/list-with-us", "/login", "/forgot-password", "/reset-password", "/khong-co-trang-nay"]) {
    await page.goto(path);

    await expect(page.getByRole("heading", { level: 1 }).first(), path).toBeVisible();
    await expect(page.locator('a[href^="/sign-up"]'), path).toHaveCount(0);
  }

  await page.goto("/login");
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
});

test("signUpOpen_formAndLinks @sign-up-open-build", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("link", { name: "Create an account" }).click();

  await expect(page).toHaveURL("/sign-up");
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send verification code" })).toBeVisible();
  await expect(page.getByText(CLOSED)).toHaveCount(0);
});
