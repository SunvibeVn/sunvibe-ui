import { type Locator, expect } from "@playwright/test";

/** A script of the page itself; the inline scripts that place streamed content are not requests. */
export const isPageScript = (url: URL): boolean => /^\/_next\/static\/.*\.js$/.test(url.pathname);

/** Waits until React has hydrated `control`, then for the end of what that commit started. */
export async function expectHydrated(control: Locator): Promise<void> {
  await expect
    .poll(() => control.evaluate((element) => Object.keys(element).some((key) => key.startsWith("__reactProps"))).catch(() => false), {
      message: "the control is hydrated",
      timeout: 15_000,
    })
    .toBe(true);
  await control.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))));
}
