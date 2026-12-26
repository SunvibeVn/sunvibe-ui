import { expect, type Locator, type Page } from "@playwright/test";

import { DESKTOP, PHONE } from "./staff";

// What a phone-wide staff page must hold (survey-checklist SV-089 a): nothing past the edge of the screen, and a keyboard
// focus that follows the page, down with Tab and up with Shift+Tab (SV-422), and is never under a fixed or sticky bar, in a
// very low window and at desktop width as well. No wait of its own: call it on a loaded page.
// Every fault of the page is in one message, and the test goes on after it, so one run shows them all.

const CONTROLS = "a[href], button, input, select, textarea, summary";
/** A 1280x1024 window at 400% zoom: the bars scroll with the page there (globals.css, SV-422). */
const LOW = { width: 320, height: 256 } as const;
/** Enough to walk from the page links into the forms. A walk takes a second or two, and a page has several. */
const TAB_STEPS = 25;

/** The page and each control of its main area stay inside the screen; a strip that scrolls by itself may be longer. */
async function pastTheEdge(page: Page): Promise<string[]> {
  return page.evaluate((controls) => {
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
    const past = document.documentElement.scrollWidth > width + 1 ? [`the page: ${document.documentElement.scrollWidth} px`, ...names] : names;
    return past.map((name) => `${name}: past the edge of the screen`);
  }, CONTROLS);
}

type Key = "Tab" | "Shift+Tab";

/**
 * Tab from the first control of `scope`, or Shift+Tab from its last: each stop that is off screen, covered, or against
 * the direction of the walk.
 */
async function faultsOfTheWalk(page: Page, scope: Locator, key: Key): Promise<string[]> {
  const startsHere = await scope.evaluate(
    (root, { controls, back }) => {
      const usable = (control: HTMLElement) => control.checkVisibility() && !control.matches(":disabled") && control.tabIndex >= 0;
      // A fixed starting point, in the middle of the screen: the scroll a test left behind does not decide the walk.
      const all = [...root.querySelectorAll<HTMLElement>(controls)].filter(usable);
      const start = back ? all.at(-1) : all[0];
      start?.scrollIntoView({ block: "center" });
      start?.focus({ preventScroll: true });
      return root.contains(document.activeElement);
    },
    { controls: CONTROLS, back: key === "Shift+Tab" },
  );
  // Without it a part with no control would be walked from where the last walk ended.
  if (!startsHere) return [`${scope}: no control to start from`];
  const stop = () =>
    page.evaluate(() => {
      const focused = document.activeElement;
      if (!(focused instanceof HTMLElement) || focused.closest("main") === null) return null;
      const box = focused.getBoundingClientRect();
      const inset = Math.min(box.height, 24) / 2;
      const said = (element: Element) => {
        const label = element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement ? element.labels?.[0]?.textContent : null;
        const text = (element.getAttribute("aria-label") ?? label ?? element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
        const marks = [...element.attributes].filter((mark) => mark.name.startsWith("data-") || mark.name === "id").map((mark) => `[${mark.name}]`);
        const classes = [...element.classList].slice(0, 3).map((name) => `.${name}`);
        return `${element.tagName.toLowerCase()}${classes.join("")}${marks.join("")} "${text}"`;
      };
      /** The fixed or sticky part drawn over the upper or the lower edge of the focus, if one is. */
      let coveredBy: string | null = null;
      for (const y of [box.top + inset, box.bottom - inset]) {
        for (let node = document.elementFromPoint(box.left + box.width / 2, y); node !== null; node = node.parentElement) {
          if (["fixed", "sticky"].includes(getComputedStyle(node).position) && !node.contains(focused)) coveredBy = said(node);
        }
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

  const faults: string[] = [];
  let previous = await stop();
  let walked = 0;
  for (; walked < TAB_STEPS && previous !== null; walked += 1) {
    await page.keyboard.press(key);
    const next = await stop();
    if (next === null) break;
    if (!next.onScreen) faults.push(`${next.name}: off screen`);
    if (next.coveredBy !== null) faults.push(`${next.name}: under ${next.coveredBy}`);
    // Against the walk is right only for the next column of a grid.
    const [upper, lower] = key === "Tab" ? [next, previous] : [previous, next];
    const turnsBack = !(previous.map && next.map) && upper.bottom <= lower.top && upper.left <= lower.left;
    if (turnsBack) faults.push(`${previous.name} → ${next.name}: goes back ${key === "Tab" ? "up" : "down"}`);
    previous = next;
  }
  if (walked === 0) faults.push(`${scope}: ${key} leaves the main area at once`);
  return faults.map((fault) => `${key}: ${fault}`);
}

/**
 * Shift+Tab from the end of the main area while a strip of notices is on screen: no stop lies under a part that sticks
 * (SV-422), and none is off screen, at phone width and at the desktop size, which the page keeps. The direction of the
 * walk is left out: a strip that sticks has no place of its own in the page.
 */
export async function expectFocusClearOfTheNotice(page: Page): Promise<void> {
  for (const [name, size] of [["phone", PHONE], ["desktop", DESKTOP]] as const) {
    await page.setViewportSize(size);
    const faults = (await faultsOfTheWalk(page, page.getByRole("main"), "Shift+Tab")).filter((fault) => !fault.includes(": goes back "));
    expect.soft(faults, `stops out of sight at ${name} size`).toEqual([]);
  }
}

/** A small phone: with large text its bars leave less room than a text field takes. */
const SMALL_PHONE = { width: 375, height: 667 } as const;

/**
 * The keyboard down and up `group` on a phone and on a small one, with the text at 200%: no stop is off screen or under
 * a part that sticks (SV-422). The bars grow with the text, so this is where they first leave no room for a field.
 */
export async function expectFocusClearWithLargeText(page: Page, group: Locator): Promise<void> {
  const size = page.viewportSize();
  try {
    await page.evaluate(() => void (document.documentElement.style.fontSize = "200%"));
    for (const phone of [PHONE, SMALL_PHONE]) {
      await page.setViewportSize(phone);
      const faults: string[] = [];
      for (const key of ["Tab", "Shift+Tab"] as const) faults.push(...(await faultsOfTheWalk(page, group, key)));
      const outOfSight = [...new Set(faults)].filter((fault) => !fault.includes(": goes back "));
      expect.soft(outOfSight, `stops out of sight with the text at 200%, ${phone.height} px high`).toEqual([]);
    }
  } finally {
    await page.evaluate(() => void document.documentElement.style.removeProperty("font-size"));
    if (size !== null) await page.setViewportSize(size);
  }
}

/**
 * Checks the page on screen at phone width, in a very low window, then at its desktop size, which it keeps. At each the
 * keyboard walks down from the top of the main area and of each part in `walkFrom`, and up from their ends, `TAB_STEPS`
 * stops each.
 */
export async function expectPhoneReady(page: Page, ...walkFrom: Locator[]): Promise<void> {
  for (const [name, size] of [["phone", PHONE], ["low", LOW], ["desktop", DESKTOP]] as const) {
    await page.setViewportSize(size);
    const faults = name === "phone" ? await pastTheEdge(page) : [];
    for (const scope of [page.getByRole("main"), ...walkFrom]) {
      for (const key of ["Tab", "Shift+Tab"] as const) faults.push(...(await faultsOfTheWalk(page, scope, key)));
    }
    // Two walks may pass the same stop. Soft: what the test looks at next is checked too, and the test still fails.
    expect.soft([...new Set(faults)], `faults of the page at ${name} size`).toEqual([]);
  }
}
