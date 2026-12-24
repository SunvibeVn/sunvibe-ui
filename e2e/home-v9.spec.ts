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
      headings: Array.from(main.querySelectorAll("h1, h2, h3, h4")).map((heading) =>
        heading.closest("#home-listings ul") ? `card ${heading.tagName}` : heading.tagName,
      ),
    };
  });
  expect(order.hero && order.search && order.service, "hero, search section and service band").toBe(true);
  expect(order.inOrder, "the prototype's order").toBe(true);
  // h1 first, then one h2 per section (AC-B9).
  expect(order.headings[0]).toBe("H1");
  // listing-search E07-S9 spec 3.8: every heading outside the list of cards is an h2, every one inside it an h3.
  expect(order.headings.slice(1).every((tag) => tag === "H2" || tag === "card H3")).toBe(true);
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

// Replaces homeV9_searchFormOnlyPlaceFields (listing-search E07-S9 spec 3.2, 3.4; S9-AC-28).
test("homeV9_searchFormAreaAndPrice", async ({ page }) => {
  // HOME-V9 AC-B3 as replaced for the home form: in #home-search at most one form, with "Khu vực", "Khoảng giá" and
  // "Tìm kiếm" and no other control; outside it, at most the forms of the block's results row ("Sắp xếp:" and "Xóa bộ
  // lọc"); no search role or combobox role, no link to a search page. The form streams into its hole, and React may
  // show it only after the load event, so the test waits until the hole has settled (the form or nothing, in place of
  // its empty box) before it looks for forms.
  await page.goto("/");
  await expect(page.locator("#home-search > [aria-hidden]"), "the form's hole has settled").toHaveCount(0, { timeout: 20_000 });

  const main = page.locator("main");
  const forms = await main.locator("form").evaluateAll((elements) =>
    elements.map((form) => ({
      inSearchSection: form.closest("#home-search") !== null,
      inBlock: form.closest("#home-listings") !== null,
      selects: Array.from(form.querySelectorAll("select")).map((select) =>
        Array.from(select.labels ?? []).map((label) => label.textContent?.trim() ?? "").join(" "),
      ),
      buttons: Array.from(form.querySelectorAll("button")).map((button) => button.textContent?.trim() ?? ""),
      otherControls: form.querySelectorAll("input:not([type=hidden]), textarea, [contenteditable]").length,
      method: form.getAttribute("method"),
      action: form.getAttribute("action"),
    })),
  );
  const searchForms = forms.filter((form) => form.inSearchSection);
  expect(searchForms.length, "forms in #home-search").toBeLessThanOrEqual(1);
  for (const form of searchForms) {
    expect(form.selects, "the two boxes").toEqual(["Khu vực", "Khoảng giá"]);
    expect(form.buttons, "the one button").toEqual(["Tìm kiếm"]);
    expect(form.otherControls, "no other control").toBe(0);
  }
  // The results row's forms: the order box alone, or "Xóa bộ lọc" alone.
  const rowForms = [JSON.stringify({ selects: ["Sắp xếp:"], buttons: [] }), JSON.stringify({ selects: [], buttons: ["Xóa bộ lọc"] })];
  for (const form of forms.filter((other) => !other.inSearchSection)) {
    expect(form.inBlock, "a form outside #home-search is in the block").toBe(true);
    expect(rowForms, "a form of the results row").toContain(JSON.stringify({ selects: form.selects, buttons: form.buttons }));
    expect(form.otherControls, "no other control in the row").toBe(0);
  }
  for (const form of forms) {
    // No form posts: its action is a function in the browser, for which React writes a `javascript:` placeholder.
    expect.soft(form.method?.toLowerCase(), "the form does not post").not.toBe("post");
    expect.soft(form.action ?? "javascript:", "the form has no address of its own").toMatch(/^javascript:/);
  }
  const strays = await main
    .locator("select")
    .evaluateAll((selects) => selects.filter((select) => !select.closest("#home-search form, #home-listings form")).length);
  expect(strays, "no select outside the forms").toBe(0);
  await expect(main.locator("[role=search], [role=combobox]")).toHaveCount(0);
  await expect(main.locator("a[href^='/rentals']"), "no link to the search page").toHaveCount(0);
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
