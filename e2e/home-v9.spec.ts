import { expect, type Page, test } from "@playwright/test";

// marketing-landing HOME-V9 (home V9-19 spec 2, AC-B2, AC-B3, AC-B8, AC-B9, AC-B10): the V9-19 home page in a browser.
// Main suite; needs no API and no data: it reads the hero, the search section and the service band, which do not read
// the API, and leaves the shown listings' cards out of its text checks (their texts are listing data).

test.use({ trace: "off" });

const OLD_ENGLISH = ["Find the right home faster", "Explore features", "Join the Waitlist", "Sunvibe AI is matching"];

/** The text of `main` without the listing cards. */
function mainText(page: Page) {
  return page.locator("main").evaluate((main) => {
    const copy = main.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("#home-listings ul").forEach((list) => list.remove());
    return copy.textContent ?? "";
  });
}

test("homeV9_sectionsInOrderOneH1", async ({ page }) => {
  await page.goto("/");

  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.locator("main h1")).toHaveText("Tìm không gian phù hợp tại Đà Nẵng nhanh chóng và dễ dàng");
  const order = await page.locator("main").evaluate((main) => {
    const hero = main.querySelector("section[aria-label='Khám phá không gian sống']");
    const ids = ["home-search", "home-service", "home-listings"].map((id) => main.querySelector(`#${id}`));
    const present = [hero, ...ids].filter((section): section is Element => section !== null);
    return {
      hero: hero !== null,
      search: ids[0] !== null,
      service: ids[1] !== null,
      inOrder: present.every(
        (section, index) => index === 0 || Boolean(present[index - 1].compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING),
      ),
      headings: Array.from(main.querySelectorAll("h1, h2, h3, h4")).map((heading) => heading.tagName),
    };
  });
  expect(order.hero && order.search && order.service, "hero, search section and service band").toBe(true);
  expect(order.inOrder, "the prototype's order").toBe(true);
  // h1 first, then one h2 per section (AC-B9).
  expect(order.headings[0]).toBe("H1");
  expect(order.headings.slice(1).every((tag) => tag === "H2")).toBe(true);
});

test("homeV9_photoButtonsAndLiveRegion", async ({ page }) => {
  await page.goto("/");
  const hero = page.getByRole("region", { name: "Khám phá không gian sống" });
  const next = hero.getByRole("button", { name: "Ảnh sau" });
  const previous = hero.getByRole("button", { name: "Ảnh trước" });
  const live = hero.locator("[aria-live=polite]");

  await expect(next).toBeVisible();
  await expect(live).toHaveText("01 / 03");
  for (const button of [next, previous]) {
    const box = await button.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
  await next.click();
  await expect(live).toHaveText("02 / 03");
  await expect(hero.getByRole("img")).toHaveAttribute("alt", "Không gian phòng khách sáng và ấm áp");
  await previous.click();
  await previous.click();
  await expect(live).toHaveText("03 / 03");
  await expect(hero.getByRole("img")).toHaveAttribute("alt", "Căn hộ với cửa kính và ban công");
});

test("homeV9_noSearchFormOrSort", async ({ page }) => {
  await page.goto("/");

  const main = page.locator("main");
  await expect(main.locator("form, select, [role=search], [role=combobox]")).toHaveCount(0);
  expect(await mainText(page)).not.toMatch(/Sắp xếp:|Tìm kiếm/);
  await expect(main.locator("a[href^='/search'], a[href*='/tim-kiem']")).toHaveCount(0);
});

test("homeV9_noSidewaysScrollAtSixWidths", async ({ page }) => {
  for (const width of [320, 375, 414, 820, 1000, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Ảnh sau" })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `sideways scroll at ${width}px`).toBeLessThanOrEqual(0);
  }
});

test("homeV9_mainHasNoSunvibeOrOldEnglish", async ({ page }) => {
  await page.goto("/");

  const text = await mainText(page);
  expect(text).not.toMatch(/sunvibe/i);
  for (const old of OLD_ENGLISH) expect(text, old).not.toContain(old);
});
