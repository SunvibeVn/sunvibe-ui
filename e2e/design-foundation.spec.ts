import { expect, type Locator, test, type Page } from "@playwright/test";

import { ACTION_BUTTON_CLASS } from "./fixtures/action-button-class";
import { minimumWhiteTextContrast } from "./support/gradient-contrast";
import { API_UNAVAILABLE_REASON, isApiAvailable } from "./support/api";
import { PATH as LIST_WITH_US, submitButton } from "./support/owner-intake-page";

// design-system-foundation (spec 6.4, the main suite): the 43Space frame, keyboard focus, phone widths, 200% zoom,
// targets, forced colours and fonts on the public pages.
// Proves: UF-1, UF-2 (header_logoLinkNamed43Space, header_phoneTargets), UF-4 (phoneWidths_noSidewaysScroll), UF-5 and
// UF-10 (keyboard_focusVisibleAndNotHidden, keyboard_focusFromAboveClearsHeader, focus_forcedColors_outlineStays),
// UF-11 (controls_phone16px), UF-17 (home_answers200), UF-30 (fonts_vietnameseSubsetLoaded), UF-38
// (zoom200_noSidewaysScrollNoCutText, zoom200_focusVisibleAndNotHidden), UF-41 (targets_atLeast24pxOrSpaced), V9-19
// AC-A7 and SV-382 (header_actionsInsetMatchesPrototype), SV-383 (authSwitch_clearOfThePanelCopy), SV-422
// (zoom400_barsScrollWithThePage).
// Like every suite it runs as www, so no case sees the test banner (spec R-7).
//
// No sign-in, no seed, no POST: it reads rendered pages only. The /list-with-us cases that need the province and ward
// catalogs wait for them and skip without the API, as e2e/list-with-us.spec.ts does. Rate-limited calls: none.

test.use({ trace: "off" });

/** The throwaway sign-in hint cookie (browser-cookies.ts): `__Host-` only on a production build; never checked. */
const HINT_COOKIE = `${process.env.E2E_SERVER === "production" ? "__Host-" : ""}sv_signed_in=throwaway-generation`;
const NOT_FOUND = "/khong-co-trang-nay";
const DESKTOP = { width: 1280, height: 720 };
const ZOOM_200 = { width: 640, height: 360 };
/** 1280x1024 at 400% zoom. */
const ZOOM_400 = { width: 320, height: 256 };
const PHONE = { width: 390, height: 844 };
const TOLERANCE = 1;

const header = (page: Page) => page.locator("header[data-site-header]");

async function noSidewaysScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
}

type Focused = {
  description: string;
  outline: string;
  top: number;
  bottom: number;
  inHeader: boolean;
  headerBottom: number;
  windowHeight: number;
};

/** The focused element: its outline (a visually hidden radio's on its visible label) and its box against the header. */
async function focused(page: Page): Promise<Focused | null> {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    if (!element || element === document.body) return null;
    const hiddenRadio =
      element instanceof HTMLInputElement && element.type === "radio" && element.getBoundingClientRect().width <= 1;
    const shown = hiddenRadio ? ((element.nextElementSibling as HTMLElement | null) ?? element) : element;
    const style = getComputedStyle(shown);
    const box = shown.getBoundingClientRect();
    const siteHeader = document.querySelector("header[data-site-header]");
    return {
      description: `${element.tagName.toLowerCase()}#${element.id} "${(element.getAttribute("aria-label") ?? element.textContent ?? "").trim().slice(0, 40)}"`,
      outline: style.outlineStyle === "none" || Number.parseFloat(style.outlineWidth) === 0 ? "none" : style.outlineStyle,
      top: box.top,
      bottom: box.bottom,
      inHeader: siteHeader?.contains(element) ?? false,
      headerBottom: siteHeader?.getBoundingClientRect().bottom ?? 0,
      windowHeight: window.innerHeight,
    };
  });
}

/** Each focused element shows an outline and, outside the header, lies below the header and inside the window. */
function expectVisibleAndNotHidden(state: Focused | null) {
  expect(state, "an element has focus").not.toBeNull();
  const current = state as Focused;
  expect(current.outline, `outline of ${current.description}`).not.toBe("none");
  if (!current.inHeader) {
    expect(current.top, `top of ${current.description}`).toBeGreaterThanOrEqual(current.headerBottom - TOLERANCE);
    expect(current.bottom, `bottom of ${current.description}`).toBeLessThanOrEqual(current.windowHeight + TOLERANCE);
  }
}

/** Presses Tab (or Shift+Tab) and checks each focused element, until `done` says the walk has arrived. */
async function walk(page: Page, done: (state: Focused) => boolean, { key = "Tab", limit = 60 } = {}) {
  for (let press = 0; press < limit; press += 1) {
    await page.keyboard.press(key);
    const state = await focused(page);
    expectVisibleAndNotHidden(state);
    if (state && done(state)) return;
  }
  throw new Error(`the walk did not arrive after ${limit} presses`);
}

/** Presses Tab until `target` has focus, checking each focused element on the way. */
async function walkTo(page: Page, target: Locator, limit: number) {
  const hasFocus = () => target.evaluate((element) => element === document.activeElement);
  for (let press = 0; press < limit && !(await hasFocus()); press += 1) {
    await page.keyboard.press("Tab");
    expectVisibleAndNotHidden(await focused(page));
  }
  expect(await hasFocus(), `Tab reached the target within ${limit} presses`).toBe(true);
}

/** The scroll handler updates the header on the next animation frame. */
async function settledHeaderBottom(page: Page) {
  await expect(header(page)).toHaveAttribute("data-header-hidden", /^(true|false)$/);
  return header(page).evaluate((element) => new Promise<number>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(element.getBoundingClientRect().bottom)));
  }));
}

/** /list-with-us with its catalogs loaded: the submit button is enabled only then. */
async function openListWithUs(page: Page) {
  await page.goto(LIST_WITH_US);
  await expect(submitButton(page)).toBeEnabled({ timeout: 15_000 });
}

test("home_answers200", async ({ page }) => {
  const response = await page.goto("/");

  expect(response?.status()).toBe(200);
});

test("header_logoLinkNamed43Space", async ({ page }) => {
  await page.goto("/");

  const logoLink = header(page).getByRole("link", { name: "43space home", exact: true });
  await expect(logoLink).toBeVisible();
  await expect(logoLink).toHaveAttribute("href", "/");
  await expect(logoLink.getByRole("img", { name: "43space", exact: true })).toBeVisible();
});

// V9-19 spec 2.1, revision 4 (SV-382): the actions sit at the prototype's inline padding from the right edge. Measured
// against clientWidth, so that a classic scrollbar does not shift the result.
test("header_actionsInsetMatchesPrototype", async ({ page }) => {
  for (const [width, inset] of [[375, 12], [820, 24], [1440, 40]]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const actions = page.locator("header[data-site-header] nav > :last-child");
    await expect(actions).toBeVisible();
    // Polled: the first read of a page compiled on demand can come before its styles apply.
    await expect
      .poll(() => actions.evaluate((element) => document.documentElement.clientWidth - element.getBoundingClientRect().right), {
        message: `actions inset at ${width}px (expected ${inset}px)`,
      })
      .toBeGreaterThanOrEqual(inset - TOLERANCE);
    const measured = await actions.evaluate((element) => document.documentElement.clientWidth - element.getBoundingClientRect().right);
    expect(Math.abs(measured - inset), `inset ${measured}px at ${width}px (expected ${inset}px)`).toBeLessThanOrEqual(TOLERANCE);
  }
});

test("authSwitch_clearOfThePanelCopy", async ({ page }) => {
  for (const width of [1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/login", "/sign-up"]) {
      await page.goto(path);
      const floating = page.getByRole("navigation", { name: "Choose log in or sign up" });
      await expect(floating).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      // The text itself, not its box, which may be wider.
      const copyRight = await page.locator("aside h2, aside p").evaluateAll((parts) =>
        Math.max(
          ...parts.flatMap((part) => {
            const text = document.createRange();
            text.selectNodeContents(part);
            return [...text.getClientRects()].map((line) => line.right);
          }),
        ),
      );
      expect(((await floating.boundingBox())?.x ?? 0) - copyRight, `${path} at ${width}px`).toBeGreaterThanOrEqual(16);
    }
  }
});

test("phoneWidths_noSidewaysScroll", async ({ page }) => {
  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ["/", LIST_WITH_US, "/login", NOT_FOUND]) {
      await page.goto(path);
      expect(await noSidewaysScroll(page), `${path} at ${width}px`).toBe(true);
    }
  }
});

test("header_phoneTargets", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/");

  for (const name of ["Features", "Contact", "Get early access"]) {
    await expect(header(page).getByRole("link", { name })).toHaveCount(0);
  }
  const sizes = await header(page)
    .locator("a, button")
    .evaluateAll((elements) =>
      elements
        .filter((element) => element.getClientRects().length > 0)
        .map((element) => {
          const box = element.getBoundingClientRect();
          return { name: element.getAttribute("aria-label") ?? element.textContent?.trim(), width: box.width, height: box.height };
        }),
    );
  expect(sizes.length).toBeGreaterThan(0);
  for (const size of sizes) {
    expect(size.height, `height of ${size.name}`).toBeGreaterThanOrEqual(44 - TOLERANCE);
    expect(size.width, `width of ${size.name}`).toBeGreaterThanOrEqual(44 - TOLERANCE);
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(header(page).getByRole("link", { name: /43space home/i })).toBeVisible();
});

test.describe("header scroll and focus", () => {
  test.use({ viewport: DESKTOP, reducedMotion: "reduce" });

  test("header_hidesOnScrollDownShowsOnScrollUp", async ({ page }) => {
    await page.goto("/");
    await expect(header(page)).toHaveAttribute("data-header-hidden", "false");
    await page.evaluate(() => window.scrollTo(0, 300));
    await expect(header(page)).toHaveAttribute("data-header-hidden", "true");
    expect(await settledHeaderBottom(page)).toBeLessThanOrEqual(TOLERANCE);
    await page.evaluate(() => window.scrollTo(0, 270));
    await expect(header(page)).toHaveAttribute("data-header-hidden", "false");
    expect(await settledHeaderBottom(page)).toBeGreaterThan(0);
  });

  test("header_staysWithFocusInside", async ({ page }) => {
    await page.goto("/");
    const logo = header(page).getByRole("link", { name: /43space home/i });
    await logo.focus();
    await page.evaluate(() => window.scrollTo(0, 300));
    expect(await settledHeaderBottom(page)).toBeGreaterThan(0);
    await expect(logo).toBeFocused();
    await expect(header(page)).toHaveAttribute("data-header-hidden", "false");
  });

  test("header_shiftTabUpNeverUnderHeader", async ({ page }) => {
    await page.goto("/");
    // The hero renders this button only once hydrated. Inserted earlier, the fixture is a hydration mismatch inside <main>:
    // React renders the page again, and the header may never hide.
    await expect(page.getByRole("button", { name: "Ảnh sau" })).toBeVisible();
    await page.locator("main").evaluate((main) => {
      const create = (text: string, gap: number) => {
        const button = document.createElement("button");
        button.textContent = text;
        Object.assign(button.style, { display: "block", marginTop: `${gap}px`, height: "32px" });
        return button;
      };
      const fixture = document.createElement("div");
      fixture.style.display = "flow-root";
      fixture.append(create("First focus target", 180), create("Second focus target", 400));
      main.prepend(fixture);
    });
    const first = page.getByRole("button", { name: "First focus target" });
    await page.getByRole("button", { name: "Second focus target" }).focus();
    await first.evaluate((element) => {
      const top = element.getBoundingClientRect().top + window.scrollY;
      window.scrollTo(0, top + 40);
    });
    await expect(header(page)).toHaveAttribute("data-header-hidden", "true");
    await page.keyboard.press("Shift+Tab");
    await expect(first).toBeFocused();
    await expect(header(page)).toHaveAttribute("data-header-hidden", "false");
    const headerBottom = await settledHeaderBottom(page);
    expect((await first.boundingBox())?.y ?? 0).toBeGreaterThanOrEqual(headerBottom - TOLERANCE);
  });
});

test("header_focusReturnsWithoutAnimation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await page.evaluate(() => window.scrollTo(0, 300));
  await expect(header(page)).toHaveAttribute("data-header-hidden", "true");
  await expect.poll(() => settledHeaderBottom(page)).toBeLessThanOrEqual(TOLERANCE);

  const logo = header(page).getByRole("link", { name: /43space home/i });
  await logo.evaluate((element) => {
    element.addEventListener("focusin", () => {
      element.setAttribute("data-top-on-focus", String(element.getBoundingClientRect().top));
    }, { once: true });
  });
  await page.keyboard.press("Tab");
  await expect(logo).toBeFocused();
  expect(Number.parseFloat((await logo.getAttribute("data-top-on-focus")) ?? "")).toBeGreaterThanOrEqual(0);
});

test.describe("keyboard", () => {
  test.use({ viewport: DESKTOP });

  test("keyboard_focusVisibleAndNotHidden", async ({ page }) => {
    // The /list-with-us walk needs the catalogs: without the API the case skips, as e2e/list-with-us.spec.ts does.
    test.skip(!(await isApiAvailable()), API_UNAVAILABLE_REASON);

    // The V9-19 home has no search form (OP-1 a): the walk goes to the hero's photo button, rendered after hydration.
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Ảnh sau" })).toBeVisible();
    await walk(page, (state) => state.description.startsWith("button#") && state.description.includes("Ảnh sau"));

    await page.goto("/login");
    await page.locator("main form input").first().focus();
    expectVisibleAndNotHidden(await focused(page));
    await walkTo(page, page.locator("main form button[type=submit]").first(), 30);

    await openListWithUs(page);
    await page.locator("#contactName").focus();
    expectVisibleAndNotHidden(await focused(page));
    await walkTo(page, submitButton(page), 60);
  });

  test("keyboard_focusFromAboveClearsHeader", async ({ page }) => {
    test.skip(!(await isApiAvailable()), API_UNAVAILABLE_REASON);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openListWithUs(page);
    await submitButton(page).focus();
    const first = page.locator("#contactName");
    const initialHeaderBottom = await settledHeaderBottom(page);
    const headerHeight = await page.evaluate(() =>
      Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--site-header-height")),
    );
    // Precondition: from the submit button the first field lies above the header's bottom edge.
    expect((await first.boundingBox())?.y ?? 0).toBeLessThan(initialHeaderBottom);

    for (let press = 0; press < 60; press += 1) {
      if (await first.evaluate((element) => element === document.activeElement)) return;
      const headerBottom = await settledHeaderBottom(page);
      // Bring the focused element's top to the header's bottom edge, so the next one starts above the visible area.
      await page.evaluate((bottom) => {
        const element = document.activeElement as HTMLElement;
        window.scrollBy({ top: element.getBoundingClientRect().top - bottom, behavior: "instant" });
      }, headerBottom);
      await settledHeaderBottom(page);
      if ((await focused(page))?.description.startsWith("input#phone")) {
        // Check the obstruction that will exist when the header comes back on the upward scroll.
        const box = await first.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return { top: rect.top, bottom: rect.bottom };
        });
        expect(box.top, "the first field starts above the window").toBeLessThan(0);
        expect(box.bottom, "the first field ends under the header").toBeGreaterThan(0);
        expect(box.bottom, "the first field ends under the header").toBeLessThanOrEqual(headerHeight);
      }
      await page.keyboard.press("Shift+Tab");
      const headerBottomAfterTab = await settledHeaderBottom(page);
      const state = await focused(page);
      expect(state).not.toBeNull();
      if (!state?.inHeader) expect(state?.top ?? 0, `top of ${state?.description}`).toBeGreaterThanOrEqual(headerBottomAfterTab - TOLERANCE);
    }
    expect(await first.evaluate((element) => element === document.activeElement), "Shift+Tab reached the first field").toBe(true);
  });
});

/** Overflow and position of the elements a selector finds; names those that cut their text or leave a container. */
async function cutElements(page: Page, selector: string, container?: string) {
  return page.evaluate(
    ({ selector: query, container: within, tolerance }) => {
      const box = within ? document.querySelector(within)?.getBoundingClientRect() : undefined;
      return Array.from(document.querySelectorAll<HTMLElement>(query))
        .filter((element) => element.getClientRects().length > 0)
        .flatMap((element) => {
          const rect = element.getBoundingClientRect();
          const cut =
            element.scrollWidth > element.clientWidth + tolerance ||
            element.scrollHeight > element.clientHeight + tolerance ||
            (box !== undefined &&
              (rect.left < box.left - tolerance ||
                rect.right > box.right + tolerance ||
                rect.top < box.top - tolerance ||
                rect.bottom > box.bottom + tolerance));
          return cut ? [`${element.tagName.toLowerCase()} "${element.textContent?.trim().slice(0, 30)}"`] : [];
        });
    },
    { selector, container, tolerance: TOLERANCE },
  );
}

async function expectHeaderFits(page: Page) {
  expect(await cutElements(page, "header[data-site-header] a, header[data-site-header] button", "header[data-site-header]")).toEqual([]);
  await expect(header(page).getByRole("link", { name: /43space home/i })).toBeVisible();
  for (const action of await header(page).getByRole("link", { name: /^(log in|account|khu làm việc)$/i }).all()) {
    await expect(action).toBeVisible();
  }
}

test.describe("200% zoom", () => {
  test.use({ viewport: ZOOM_200 });

  test("zoom200_noSidewaysScrollNoCutText", async ({ page, browser, baseURL }) => {
    await page.goto("/");
    expect(await noSidewaysScroll(page), "/ as a guest").toBe(true);
    await expectHeaderFits(page);
    // The V9-19 home's texts (no search form or select there, OP-1 a): the h1, the account line and the service band.
    expect(await cutElements(page, "main h1, #home-search p, #home-service h2, #home-service strong")).toEqual([]);

    // A signed-in visitor's header ("Account"), from the hint cookie only, on a page of its own.
    const signedIn = await browser.newContext({ baseURL, viewport: ZOOM_200 });
    try {
      const account = await signedIn.newPage();
      await account.setExtraHTTPHeaders({ cookie: HINT_COOKIE });
      await account.goto("/");
      await account.waitForLoadState("networkidle");
      expect(await noSidewaysScroll(account), "/ with the hint cookie").toBe(true);
      await expectHeaderFits(account);
    } finally {
      await signedIn.close();
    }

    await page.goto(LIST_WITH_US);
    expect(await noSidewaysScroll(page), LIST_WITH_US).toBe(true);
    await expectHeaderFits(page);
    expect(await cutElements(page, "main form label")).toEqual([]);

    await page.goto("/login");
    expect(await noSidewaysScroll(page), "/login").toBe(true);
    await expectHeaderFits(page);

    await page.goto(NOT_FOUND);
    expect(await noSidewaysScroll(page), NOT_FOUND).toBe(true);
    expect(await cutElements(page, "main div[lang], main h1, main h1 + p, main a[href='/']")).toEqual([]);
  });

  test("zoom200_focusVisibleAndNotHidden", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Ảnh sau" })).toBeVisible();
    await walk(page, (state) => state.description.startsWith("button#") && state.description.includes("Ảnh sau"));

    await page.goto(NOT_FOUND);
    await walk(page, (state) => state.description.startsWith("a#") && state.description.includes("Về trang chủ"));
  });
});

test("zoom400_barsScrollWithThePage", async ({ page }) => {
  await page.setViewportSize(ZOOM_400);
  await page.goto("/login");
  // The suite runs as www, which has no test banner: a bar with its class and mark stands in for it.
  await page.evaluate(() => {
    const strip = document.createElement("p");
    strip.className = "sticky bottom-0";
    strip.dataset.testEnvironmentNotice = "";
    strip.textContent = "Strip";
    document.body.append(strip);
  });
  const password = page.getByRole("textbox", { name: "Password" });
  await password.evaluate((field) => field.scrollIntoView({ block: "center" }));
  // Its position, not its place: a sticky header that hides on scroll is above the window too.
  await expect(header(page)).toHaveCSS("position", "relative");
  expect((await page.locator("[data-test-environment-notice]").boundingBox())?.y ?? 0, "the strip is below it").toBeGreaterThan(ZOOM_400.height);
  await password.focus();
  await walk(page, (state) => state.description.includes("Create an account"));
});

/** Targets under 24px that are neither inside a line of text nor spaced (WCAG 2.2 SC 2.5.8). */
async function undersizedTargets(page: Page, scope = "body") {
  return page.evaluate((root) => {
    const container = document.querySelector(root) ?? document.body;
    const candidates = Array.from(
      container.querySelectorAll<HTMLElement>(
        "a[href], button, select, textarea, input:not([type=hidden]), [tabindex]:not([tabindex^='-'])",
      ),
    ).filter((element) => element.getClientRects().length > 0);
    const boxes = candidates
      .map((element) => {
        const isBox = element instanceof HTMLInputElement && (element.type === "checkbox" || element.type === "radio");
        const target = (isBox ? element.closest("label") : null) ?? element;
        const rect = target.getBoundingClientRect();
        return { element, target, rect };
      })
      .filter(({ rect }) => rect.width > 1 && rect.height > 1);
    const small = boxes.filter(({ rect }) => rect.width < 24 || rect.height < 24);
    const inLine = (element: HTMLElement) =>
      element.tagName === "A" &&
      Array.from(element.parentElement?.childNodes ?? []).some(
        (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "",
      );
    const centre = (rect: DOMRect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    const circleMeetsBox = (c: { x: number; y: number }, rect: DOMRect) => {
      const dx = Math.max(rect.left - c.x, 0, c.x - rect.right);
      const dy = Math.max(rect.top - c.y, 0, c.y - rect.bottom);
      return dx * dx + dy * dy < 12 * 12;
    };
    return small
      .filter(({ element, target, rect }) => {
        if (inLine(element)) return false;
        const c = centre(rect);
        const meetsBox = boxes.some((other) => other.target !== target && circleMeetsBox(c, other.rect));
        const meetsCircle = small.some((other) => {
          if (other.target === target) return false;
          const o = centre(other.rect);
          return Math.hypot(o.x - c.x, o.y - c.y) < 24;
        });
        return meetsBox || meetsCircle;
      })
      .map(({ element, rect }) => `${element.tagName.toLowerCase()} "${element.textContent?.trim().slice(0, 30)}" ${Math.round(rect.width)}x${Math.round(rect.height)}`);
  }, scope);
}

test("targets_atLeast24pxOrSpaced", async ({ page }) => {
  test.skip(!(await isApiAvailable()), API_UNAVAILABLE_REASON);
  for (const viewport of [PHONE, ZOOM_200]) {
    await page.setViewportSize(viewport);
    await page.goto("/");
    expect(await undersizedTargets(page), `/ at ${viewport.width}px`).toEqual([]);
    await openListWithUs(page);
    expect(await undersizedTargets(page), `${LIST_WITH_US} at ${viewport.width}px`).toEqual([]);
    await page.goto(NOT_FOUND);
    expect(await undersizedTargets(page), `${NOT_FOUND} at ${viewport.width}px`).toEqual([]);
    await page.goto("/login");
    expect(await undersizedTargets(page, "header[data-site-header]"), `/login header at ${viewport.width}px`).toEqual([]);
  }
});

test("focus_forcedColors_outlineStays", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/");

  // In forced colours the white image would vanish on the replaced background: the name shows as text instead.
  await expect(header(page).getByText("43space", { exact: true })).toBeVisible();
  await walk(page, (state) => state.inHeader, { limit: 10 });
  const nextPhoto = page.getByRole("button", { name: "Ảnh sau" });
  await expect(nextPhoto).toBeVisible();
  await nextPhoto.focus();
  expectVisibleAndNotHidden(await focused(page));
});

test("controls_phone16px", async ({ page }) => {
  // iOS Safari zooms a control under 16px: the shared controls are 16px below `sm` (UF-11).
  await page.setViewportSize(PHONE);
  const fontSize = (selector: string) =>
    page.locator(selector).first().evaluate((element) => getComputedStyle(element).fontSize);

  await page.goto(LIST_WITH_US);
  expect(await fontSize("#contactName")).toBe("16px");
  // The shared Select, which the removed home search form held before V9-19 (code review of HOME-V9, Minor 2).
  expect(await fontSize("main form select")).toBe("16px");
  // The V9-19 home has no control (OP-1 a): the shared input of /login stands in for it.
  await page.goto("/login");
  expect(await fontSize("main form input")).toBe("16px");
});

test("fonts_vietnameseSubsetLoaded", async ({ page }) => {
  // The Vietnamese 404 uses both families, including Serif for its title.
  await page.goto(NOT_FOUND);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  await expect.poll(() => page.evaluate(() => {
    const faces = Array.from(document.fonts).filter(
      (face) => face.status === "loaded" && face.unicodeRange.includes("U+1EA0"),
    );
    return ["noto sans", "noto serif"].filter((family) =>
      faces.some((face) => face.family.toLowerCase().replaceAll("_", " ").includes(family)),
    );
  })).toEqual(["noto sans", "noto serif"]);
});

test("actionGradient_labelContrastAtLeast45", async ({ page }) => {
  // Button widths measured on the V9-19 prototype. Its search icon is 19 px and precedes the label.
  const examples = [
    { viewport: 375, width: 317, height: 52 },
    { viewport: 820, width: 699, height: 56 },
    { viewport: 1440, width: 198, height: 56 },
  ];
  for (const { viewport, width, height } of examples) {
    await page.setViewportSize({ width: viewport, height: 812 });
    await page.goto("/");
    await page.evaluate(({ className, width }) => {
      const button = document.createElement("button");
      // Located by its test id: the home form's own "Tìm kiếm" button shares its name (listing-search E07-S8 U30).
      button.dataset.testid = "action-contrast-fixture";
      button.className = className;
      Object.assign(button.style, { position: "fixed", top: "8px", left: "8px", zIndex: "100", width: `${width}px` });
      const icon = document.createElement("span");
      icon.style.width = "19px";
      icon.setAttribute("aria-hidden", "true");
      const label = document.createElement("span");
      label.textContent = "Tìm kiếm";
      button.append(icon, label);
      document.body.append(button);
    }, { className: ACTION_BUTTON_CLASS, width });

    const button = page.getByTestId("action-contrast-fixture");
    const label = button.getByText("Tìm kiếm", { exact: true });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    expect((await button.boundingBox())?.height).toBe(height);
    expect(await minimumWhiteTextContrast(label), `search label at ${viewport}px`).toBeGreaterThanOrEqual(4.5);

    await button.hover();
    await expect.poll(() => button.evaluate((element) => {
      const filter = getComputedStyle(element).filter;
      const match = /^brightness\(([\d.]+)(%)?\)$/.exec(filter);
      return match ? Number(match[1]) / (match[2] ? 100 : 1) : null;
    }), { message: `settled hover brightness at ${viewport}px` }).toBe(1.05);
    expect(await minimumWhiteTextContrast(label), `hovered search label at ${viewport}px`).toBeGreaterThanOrEqual(4.5);
    await page.mouse.move(0, 0);
  }

  const button = page.getByTestId("action-contrast-fixture");
  await expect.poll(() => button.evaluate((element) => getComputedStyle(element).filter)).toBe("none");
  await button.evaluate((element) => {
    Object.assign(element.style, { width: "184px", height: "44px", fontSize: "13px" });
    const label = element.lastElementChild;
    if (!label) throw new Error("The contrast fixture has no label.");
    label.textContent = "Gửi nhu cầu tìm nhà";
    // The support button's arrow comes after its label.
    element.append(element.firstElementChild!);
  });
  const label = page.getByText("Gửi nhu cầu tìm nhà", { exact: true });
  expect(await minimumWhiteTextContrast(label)).toBeLessThan(4.5);
});
