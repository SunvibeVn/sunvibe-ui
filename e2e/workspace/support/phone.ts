import { expect, type Locator, type Page } from "@playwright/test";

import { DESKTOP, PHONE } from "./staff";

// What a phone-wide staff page must hold (survey-checklist SV-089 a): nothing past the edge of the screen, and a keyboard
// focus that goes down the page and is never under the fixed header. No wait of its own: call it on a loaded page.

const CONTROLS = "a[href], button, input, select, textarea, summary";
/** Enough to walk from the page links into the forms, and well under ten seconds. */
const TAB_STEPS = 25;

/** The page and each control of its main area stay inside the screen; a strip that scrolls by itself may be longer. */
async function expectNothingPastTheEdge(page: Page): Promise<void> {
  const past = await page.evaluate((controls) => {
    const width = document.documentElement.clientWidth;
    const scrollsItself = (start: Element | null) => {
      for (let node = start; node !== null && node.tagName !== "MAIN"; node = node.parentElement) {
        if (["auto", "scroll"].includes(getComputedStyle(node).overflowX)) return true;
      }
      return false;
    };
    const names = [...document.querySelectorAll<HTMLElement>(`main :is(${controls})`)]
      .filter((control) => {
        const box = control.getBoundingClientRect();
        // 1 px wide: only for a screen reader.
        if (!control.checkVisibility() || box.width <= 1) return false;
        return (box.left < -1 || box.right > width + 1) && !scrollsItself(control.parentElement);
      })
      .map((control) => `${control.tagName} ${control.getAttribute("aria-label") ?? control.textContent?.trim() ?? ""}`);
    return document.documentElement.scrollWidth > width + 1 ? [`the page: ${document.documentElement.scrollWidth} px`, ...names] : names;
  }, CONTROLS);
  expect(past).toEqual([]);
}

/** Tab from the first control of `scope`: each stop is on screen, not covered, and not back up the page. */
async function expectFocusGoesDown(page: Page, scope: Locator): Promise<void> {
  const startsHere = await scope.evaluate((root, controls) => {
    const usable = (control: HTMLElement) => control.checkVisibility() && !control.matches(":disabled") && control.tabIndex >= 0;
    // A fixed starting point, in the middle of the screen: the scroll a test left behind does not decide the walk.
    const first = [...root.querySelectorAll<HTMLElement>(controls)].find(usable);
    first?.scrollIntoView({ block: "center" });
    first?.focus({ preventScroll: true });
    return root.contains(document.activeElement);
  }, CONTROLS);
  // Without it a part with no control would be walked from where the last walk ended.
  expect(startsHere, `${scope} has a control to start from`).toBe(true);
  const stop = () =>
    page.evaluate(() => {
      const focused = document.activeElement;
      if (!(focused instanceof HTMLElement) || focused.closest("main") === null) return null;
      const box = focused.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + Math.min(box.height, 24) / 2);
      const said = (element: Element) => {
        const label = element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement ? element.labels?.[0]?.textContent : null;
        const text = (element.getAttribute("aria-label") ?? label ?? element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
        const marks = [...element.attributes].filter((mark) => mark.name.startsWith("data-") || mark.name === "id").map((mark) => `[${mark.name}]`);
        const classes = [...element.classList].slice(0, 3).map((name) => `.${name}`);
        return `${element.tagName.toLowerCase()}${classes.join("")}${marks.join("")} "${text}"`;
      };
      /** The fixed or sticky part drawn over the focus, if one is. */
      let coveredBy: string | null = null;
      for (let node = hit; node !== null; node = node.parentElement) {
        if (["fixed", "sticky"].includes(getComputedStyle(node).position) && !node.contains(focused)) coveredBy = said(node);
      }
      return {
        name: said(focused),
        coveredBy,
        onScreen: box.bottom > 0 && box.top < window.innerHeight,
        top: box.top + window.scrollY,
        bottom: box.bottom + window.scrollY,
        left: box.left,
        // The map orders its own controls: marker first, then the zoom buttons above it.
        map: focused.closest(".leaflet-container") !== null,
      };
    });

  let previous = await stop();
  expect(previous, "a control of the main area takes focus").not.toBeNull();
  let walked = 0;
  for (; walked < TAB_STEPS && previous !== null; walked += 1) {
    await page.keyboard.press("Tab");
    const next = await stop();
    if (next === null) break;
    expect(next, `${next.name}: on screen ${next.onScreen}, under ${next.coveredBy ?? "nothing"}`).toMatchObject({ onScreen: true, coveredBy: null });
    // Up is right only for the next column of a grid.
    const goesUp = !(previous.map && next.map) && next.bottom <= previous.top && next.left <= previous.left;
    expect(goesUp, `${previous.name} → ${next.name} goes back up`).toBe(false);
    previous = next;
  }
  expect(walked).toBeGreaterThan(0);
}

/**
 * Checks the page on screen at phone width, then gives it its desktop size back. The keyboard walks from the top of the
 * main area and from the start of each part in `walkFrom`, `TAB_STEPS` stops each.
 */
export async function expectPhoneReady(page: Page, ...walkFrom: Locator[]): Promise<void> {
  await page.setViewportSize(PHONE);
  await expectNothingPastTheEdge(page);
  for (const scope of [page.getByRole("main"), ...walkFrom]) await expectFocusGoesDown(page, scope);
  await page.setViewportSize(DESKTOP);
}
