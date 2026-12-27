import { type BrowserContext, type Dialog, expect, type Locator, type Page, type Request } from "@playwright/test";

import { expectSignedInAccount } from "../support/auth";
import { test } from "../support/failed-page-report";
import { forwardRequest } from "../support/forward-request";
import {
  assigneeOption,
  byText,
  DESKTOP,
  detailHeader,
  dialog,
  entryActivity,
  entryStatus,
  expectLeadDetail,
  expectListPage,
  fixture,
  historySection,
  mainArea,
  newStaffContext,
  openEntry,
  openLead,
  saveEntry,
  signInAs,
  T,
  uniqueText,
  workspaceE2eReady,
  WORKSPACE_E2E_SKIP_REASON,
} from "./support/staff";
import { expectFocusClearOfTheNotice, expectFocusClearWithLargeText, expectPhoneReady } from "./support/phone";

// Survey checklists in the staff workspace (survey-checklist spec 6.6): W16-25..W16-33, W16-45 and the W16-46 step.
// The SALE works in a browser set to New York time: dates and times still read as Vietnam time (W16-33). Budget: 2
// sign-ins (SALE, SALE_LEADER), full loads: the checklist URL for the leader and for the SALE after the reassignment, and
// two reloads of it for the SALE (survey-checklist AS-1, AS-14).
//
// Fixture L13 (SURVEY_SCHEDULED, long-term rent, E2E Sale, one VISITED appointment the SALE performed yesterday 09:00
// Vietnam time) changes, in this order: the SALE starts checklist #1 and saves G1, G3, G8, G4 and G6; the leader
// reassigns L13 to themselves, takes the draft over, corrects G3 and G8, records an owner statement heard by the SALE,
// removes and puts back the air conditioner (W16-46) and puts L13 on hold. Run both seeds again before every
// `npm run e2e:workspace`. This project runs after survey.spec.ts (playwright.workspace.config.ts).

test.describe.configure({ mode: "serial", timeout: 180_000 });

const L13 = fixture.lead(13);
const LEADER_OPTION = assigneeOption(fixture.leader.name, "Sale leader");

const C = {
  start: "Start checklist (survey #1)",
  open: "Open checklist #1",
  legal: "Site survey record. It is not a legal or safety check.",
  // Submission spec 6.1: the E2E API has uploads and submission on, so the submit panel names its first failing gate.
  firstGate: "Some required items are missing. See the list above.",
  notAssignee: "Only the lead's assignee edits the checklist.",
  leadStatus: "The lead is not in Survey Scheduled.",
  takeoverPrompt: "You are the new assignee. Take over this draft before editing.",
  needed: "Changing it needs a correction: reason, date and basis.",
  seenBySale: `Recorded as seen by ${fixture.sale.name} at survey #1.`,
  phone: "Remove the phone number: it must not be stored here.",
  kitchenGap: "Condition and availability · P1 · Kitchen: Not entered or only partly entered: Kitchen",
  photos: "Photo missing: Asset (whole property) · Exterior and access",
  leaveConfirm: "You have unsaved changes. Leave this page?",
  changedSince: "This group changed since you opened it. Compare and choose.",
  unfinishedNumber: "Not saved yet: a text may hold part of a phone number. Change it, or choose Save to store it as it is.",
  offline: "Not saved: G1 Identification, G3 Size and layout. Keep this page open: what you typed is only here.",
} as const;

/** Vietnam is UTC+7 all year. */
const VIETNAM_MS = 7 * 60 * 60 * 1000;
const vietnamIso = (ms: number): string => new Date(ms + VIETNAM_MS).toISOString().slice(0, 10);
const shown = (iso: string): string => iso.split("-").reverse().join("/");
const vietnamToday = (): string => vietnamIso(Date.now());

const checklistPath = (checklistId: string) => `${L13.path}/survey-checklists/${checklistId}`;
const panel = (page: Page, title: string): Locator => mainArea(page).getByRole("region", { name: title, exact: true });
const group = (scope: Locator, name: string): Locator => scope.getByRole("group", { name, exact: true });
const space = (scope: Locator, code: string): Locator =>
  scope.locator("section").filter({ has: scope.page().getByRole("heading", { name: `Space ${code}`, exact: true }) });
const layoutNote = (g3: Locator, code: string): Locator => space(g3, code).getByRole("textbox", { name: /^Layout/ });
const surveySection = (page: Page): Locator => mainArea(page).getByRole("region", { name: "Survey", exact: true });

async function record(field: Locator): Promise<void> {
  await field.getByRole("radio", { name: "Recorded", exact: true }).check();
}

/** Presses Save, or leaves it to the page: the button is grey once the group went by itself (survey-checklist AS-D1). */
async function save(scope: Locator): Promise<void> {
  await scope
    .getByRole("button", { name: "Save", exact: true })
    .click({ timeout: 1_000 })
    .catch(() => undefined);
  await expect(scope.getByRole("status")).toContainText(/^Saved/, { timeout: 20_000 });
}

/** Presses Save where a refusal or the correction box is expected. */
async function pressSave(scope: Locator): Promise<void> {
  await scope.getByRole("button", { name: "Save", exact: true }).click();
}

async function expectSaved(scope: Locator, name: string, timeout = 20_000): Promise<void> {
  await expect(scope.getByRole("status")).toContainText(`by ${name}`, { timeout });
}

/** A save may start up to 20 s after the one before it (survey-checklist AS-D1). */
const NEXT_SAVE_MS = 30_000;

/** Holds the saves of one group on their way until the returned function is called, so the page surely has something unsaved. */
async function holdSaves(page: Page, groupPath: string): Promise<() => Promise<void>> {
  const url = `**/api/v1/staff/survey-checklists/*/${groupPath}`;
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(url, async (route) => {
    if (route.request().method() === "PUT") await released;
    // The page gives a call up after its own deadline and sends the same body again.
    await route.continue().catch(() => undefined);
  });
  return async () => {
    release();
    await page.unroute(url);
  };
}

/** Fills the open correction box of a panel and saves with it. */
async function correct(scope: Locator, reason: string): Promise<void> {
  const box = scope.getByRole("group", { name: "Correction", exact: true });
  await expect(box).toBeVisible();
  await box.getByRole("textbox", { name: "Reason for the correction" }).fill(reason);
  await box.getByLabel(/^Date of the basis/).fill(vietnamToday());
  await box.getByRole("textbox", { name: "Basis", exact: true }).fill("Remeasured with the owner on the phone");
  await box.getByRole("button", { name: "Save with the correction" }).click();
}

test.describe("Survey checklists (survey-checklist W16b)", () => {
  let saleContext: BrowserContext;
  let sale: Page;
  let leaderContext: BrowserContext;
  let leader: Page;
  let checklistId = "";

  test.beforeAll(async ({ browser }) => {
    test.skip(!(await workspaceE2eReady()), WORKSPACE_E2E_SKIP_REASON);
    const { baseURL } = test.info().project.use;
    saleContext = await browser.newContext({ baseURL, locale: "vi-VN", viewport: DESKTOP, timezoneId: "America/New_York" });
    sale = await saleContext.newPage();
    leaderContext = await newStaffContext(browser);
    leader = await leaderContext.newPage();
  });

  test.afterAll(async () => {
    await saleContext?.close();
    await leaderContext?.close();
  });

  test("W16-25, W16-27, W16-29, W16-30, W16-33: the SALE starts the checklist and saves G1, G3, G8, G4 and G6", async () => {
    await signInAs(sale, "SALE");
    await expectSignedInAccount(sale);
    await sale.getByRole("link", { name: T.openWorkspace }).click();
    await expectListPage(sale);
    await openLead(sale, L13);

    const section = surveySection(sale);
    await section.getByRole("button", { name: C.start, exact: true }).click();
    await expect(sale).toHaveURL(/\/survey-checklists\/[0-9A-Z]{26}$/, { timeout: 20_000 });
    checklistId = new URL(sale.url()).pathname.split("/").at(-1) ?? "";
    await expect(sale.getByRole("heading", { level: 1, name: "Checklist #1" })).toBeVisible({ timeout: 20_000 });
    await expect(byText(sale, C.legal)).toBeVisible();
    await expect(byText(sale, C.firstGate)).toBeVisible();
    // W16-33: arrival yesterday 09:00 Vietnam time, read in Vietnam time in a New York browser.
    await expect(mainArea(sale)).toContainText(`visited ${shown(vietnamIso(Date.now() - 24 * 3600_000))} 09:00 by ${fixture.sale.name}`);

    // G1: the lead address (a WEB lead: the owner's form), type, fit, two spaces in PARTS; a phone number is refused.
    const g1 = panel(sale, "G1 Identification");
    await g1.getByRole("button", { name: "Use the lead address" }).click();
    await expect(group(g1, "Address seen").getByRole("combobox", { name: "Source" })).toHaveValue("OWNER_FORM");
    const type = group(g1, "Property type");
    await record(type);
    await type.getByRole("combobox", { name: "Property type" }).selectOption({ label: "House" });
    const fit = group(g1, "Fit with the rental scope");
    await record(fit);
    await fit.getByRole("combobox", { name: "Fit with the rental scope" }).selectOption({ label: "In scope" });
    await fit.getByRole("textbox", { name: "Why" }).fill("Two rooms for long-term rent");
    await group(g1, "Rental scope").getByRole("radio", { name: "Separate parts" }).check();
    const spaces = group(g1, "Spaces viewed");
    await spaces.getByRole("button", { name: "Add a space" }).click();
    await spaces.getByRole("button", { name: "Add a space" }).click();
    await spaces.getByRole("textbox", { name: "Code" }).nth(0).fill("P1");
    await spaces.getByRole("textbox", { name: "Where it is" }).nth(0).fill("Ground floor, front");
    await spaces.getByRole("textbox", { name: "Code" }).nth(1).fill("P2");
    await spaces.getByRole("textbox", { name: "Where it is" }).nth(1).fill("First floor, back");
    const note = g1.getByRole("textbox", { name: /^General note/ });
    await note.fill("Owner mobile 0905 123 456");
    await pressSave(g1);
    await expect(g1.getByText(C.phone)).toBeVisible();
    await expect(g1.getByRole("status")).toContainText("Not saved");
    await note.fill("Blue gate, ring twice");
    await save(g1);
    await expectSaved(g1, fixture.sale.name);

    // G3: the area of both spaces, measured.
    const g3 = panel(sale, "G3 Size and layout");
    for (const [code, area] of [
      ["P1", "35.5"],
      ["P2", "20"],
    ] as const) {
      const field = group(space(g3, code), "Area (m2)");
      await record(field);
      await field.getByRole("textbox", { name: "Area (m2)" }).fill(area);
      await field.getByRole("combobox", { name: "Source" }).selectOption({ label: "Measured" });
    }
    await save(g3);
    await expectSaved(g3, fixture.sale.name);
    await expect(group(space(g3, "P1"), "Area (m2)")).toContainText(`Measured at survey #1 by ${fixture.sale.name}`);

    // G8: the rent of P1 seen on site.
    const g8 = panel(sale, "G8 Rental terms");
    const rent = group(space(g8, "P1"), "Monthly rent (VND)");
    await record(rent);
    await rent.getByRole("textbox", { name: "Monthly rent (VND)" }).fill("5000000");
    await rent.getByRole("combobox", { name: "Source" }).selectOption({ label: "Seen on site" });
    // An owner statement the SALE heard: the leader's later G8 saves carry it unchanged (review finding 1, A-18).
    const period = group(space(g8, "P1"), "Pay every (months)");
    await record(period);
    await period.getByRole("textbox", { name: "Pay every (months)" }).fill("3");
    await period.getByRole("combobox", { name: "Source" }).selectOption({ label: "Owner said" });
    await period.getByLabel(/^Date the owner said it/).fill(vietnamToday());
    await period.getByRole("combobox", { name: "Who heard it" }).selectOption({ label: "Me" });
    await expect(period.getByRole("textbox", { name: "How it reached you" })).toHaveCount(0);
    await save(g8);
    await expectSaved(g8, fixture.sale.name);

    // G4: the kitchen of P1 not entered.
    const g4 = panel(sale, "G4 Condition and availability");
    const kitchen = group(space(g4, "P1"), "Kitchen");
    await record(kitchen);
    await kitchen.getByRole("combobox", { name: "Check" }).selectOption({ label: "Not entered or only partly entered" });
    await kitchen.getByRole("textbox", { name: "What was not reached and why" }).fill("Door locked, the tenant keeps the key");
    await save(g4);
    await expectSaved(g4, fixture.sale.name);

    // G6: a shared air conditioner seen on site.
    const g6 = panel(sale, "G6 Amenities and furniture");
    await group(g6, "Shared amenities").getByRole("checkbox", { name: "Air conditioner" }).check();
    await save(g6);
    await expectSaved(g6, fixture.sale.name);

    // SV-010 (spec 6.2): with a group unsaved, the browser's Back asks first. "Stay" cancels it and keeps the page and
    // the draft; "leave" goes to the lead and the draft stays in tab memory; once the draft is clean, Back asks nothing.
    // The browser lets a page cancel Back again only after a user action, so the "leave" round types first.
    const asked: string[] = [];
    let answer: "dismiss" | "accept" = "dismiss";
    const onDialog = (prompt: Dialog) => {
      asked.push(prompt.message());
      void (answer === "dismiss" ? prompt.dismiss() : prompt.accept());
    };
    sale.on("dialog", onDialog);
    // The page saves by itself after 5 s, and a cancelled Back takes as long: the save stays on its way until the end.
    const releaseSaves = await holdSaves(sale, "identification");
    await note.fill("Blue gate, ring three times");
    await expect(g1.getByRole("status")).toContainText("Unsaved changes");
    // A cancelled traversal never commits, so this Back has nothing to wait for.
    await sale.goBack({ waitUntil: "commit", timeout: 5_000 }).catch(() => null);
    await expect.poll(() => asked).toEqual([C.leaveConfirm]);
    await expect(sale).toHaveURL(new RegExp(`${checklistPath(checklistId)}$`));
    await expect(note).toHaveValue("Blue gate, ring three times");
    await expect(g1.getByRole("status")).toContainText(/Unsaved changes|Saving…/);

    answer = "accept";
    await note.fill("Blue gate, ring four times");
    await sale.goBack({ waitUntil: "commit" });
    await expect.poll(() => asked).toEqual([C.leaveConfirm, C.leaveConfirm]);
    await expectLeadDetail(sale, L13);
    await sale.goForward({ waitUntil: "commit" });
    await expect(note).toHaveValue("Blue gate, ring four times", { timeout: 20_000 });
    await note.fill("Blue gate, ring twice");
    await releaseSaves();
    await expectSaved(g1, fixture.sale.name, NEXT_SAVE_MS);
    await sale.goBack({ waitUntil: "commit" });
    await expectLeadDetail(sale, L13);
    await sale.goForward({ waitUntil: "commit" });
    await expect(sale.getByRole("heading", { level: 1, name: "Checklist #1" })).toBeVisible({ timeout: 20_000 });
    sale.off("dialog", onDialog);
    expect(asked).toHaveLength(2);
  });

  test("W16-31, W16-26: the preview lists the gaps; the submit panel names the first gate; History collapses the saves", async () => {
    await mainArea(sale).getByRole("navigation", { name: "Checklist views" }).getByRole("link", { name: "Preview" }).click();
    await expect(sale).toHaveURL(/\?tab=preview$/);
    await expect(mainArea(sale).getByRole("link", { name: C.kitchenGap })).toBeVisible();
    await expect(mainArea(sale).getByRole("link", { name: C.photos })).toBeVisible();
    await expect(byText(sale, C.legal)).toBeVisible();
    // SV-116: L13 is a house in separate parts, which the inventory intake refuses later; the saves above went through.
    await expect(mainArea(sale)).toContainText("House: the inventory intake takes this type only as the whole property.");
    await expect(mainArea(sale).getByRole("button", { name: /submit/i })).toHaveCount(0);
    await expect(mainArea(sale)).toContainText("Terms as offered or seen; not agreed lease terms.");

    await mainArea(sale).getByRole("link", { name: "Back to the lead" }).click();
    await expectLeadDetail(sale, L13);
    await expect(surveySection(sale).getByRole("link", { name: C.open })).toBeVisible({ timeout: 20_000 });
    const history = historySection(sale);
    await expect(history).toContainText("Checklist #1 started");
    // The page saves by itself too, so there may be more than the five groups (survey-checklist AS-D9).
    await expect(history).toContainText(`saves by ${fixture.sale.name}`);
    expect(Number(/(\d+) saves by/.exec(await history.innerText())?.[1])).toBeGreaterThanOrEqual(5);
    await history.getByRole("button", { name: /^Show the \d+ saves$/ }).click();
    await expect(history).toContainText("Checklist #1: Identification saved");
    await expect(history).toContainText("Checklist #1: Amenities and furniture saved");
  });

  test("autosave: a typed note is there after a reload", async () => {
    await surveySection(sale).getByRole("link", { name: C.open }).click();
    const g3 = panel(sale, "G3 Size and layout");
    const note = layoutNote(g3, "P1");
    await expect(note).toBeVisible({ timeout: 20_000 });
    await note.fill("One room with a loft");
    const scrolled = await sale.evaluate(() => window.scrollY);
    await expect(g3.getByRole("status")).toContainText("Unsaved changes");
    await expectSaved(g3, fixture.sale.name, NEXT_SAVE_MS);
    // AS-4: the page stays where the person reads and types.
    expect(await sale.evaluate(() => window.scrollY)).toBe(scrolled);
    await expect(note).toBeFocused();

    await sale.reload();
    await expect(note).toHaveValue("One room with a loft", { timeout: 20_000 });
  });

  test("autosave: offline, two groups, online again", async () => {
    const g1 = panel(sale, "G1 Identification");
    const g3 = panel(sale, "G3 Size and layout");
    await saleContext.setOffline(true);
    await layoutNote(g3, "P2").fill("Two small rooms");
    await g1.getByRole("textbox", { name: /^General note/ }).fill("Blue gate, ring once");
    await expect(byText(sale, C.offline)).toBeVisible({ timeout: 20_000 });
    await expectFocusClearOfTheNotice(sale);
    await expectFocusClearWithLargeText(sale, g3);
    await saleContext.setOffline(false);
    await expectSaved(g1, fixture.sale.name, NEXT_SAVE_MS);
    await expectSaved(g3, fixture.sale.name, NEXT_SAVE_MS);
    await expect(byText(sale, C.offline)).toHaveCount(0);
  });

  test("autosave: a lost answer", async () => {
    const g3 = panel(sale, "G3 Size and layout");
    const note = layoutNote(g3, "P1");
    let lost = false;
    await sale.route(
      `**/api/v1/staff/survey-checklists/${checklistId}/dimensions`,
      async (route) => {
        // The API stores the save; the page never hears of it.
        await forwardRequest(route);
        await route.abort();
        lost = true;
      },
      { times: 1 },
    );
    await note.fill("One room with a loft, stairs");
    await expect.poll(() => lost, { timeout: NEXT_SAVE_MS }).toBe(true);
    await note.fill("One room with a loft, stairs in the hall");
    await expectSaved(g3, fixture.sale.name, NEXT_SAVE_MS);
    await expect(g3.getByText(C.changedSince)).toHaveCount(0);
    await sale.reload();
    await expect(note).toHaveValue("One room with a loft, stairs in the hall", { timeout: 20_000 });
  });

  test("autosave: an unfinished number waits, the other note goes (AS-7c)", async () => {
    const bodies: string[] = [];
    const onRequest = (request: Request) => {
      if (request.method() === "PUT") bodies.push(request.postData() ?? "");
    };
    sale.on("request", onRequest);
    const g3 = panel(sale, "G3 Size and layout");
    const note = layoutNote(g3, "P1");
    await note.fill("Ask first: call 0900 000 00");
    await layoutNote(g3, "P2").fill("Two small rooms, one window");
    await expect.poll(() => bodies.length, { timeout: NEXT_SAVE_MS }).toBe(1);
    await expect(g3.getByRole("status")).toContainText(C.unfinishedNumber, { timeout: 20_000 });
    // A leaving moment does not send it either.
    const views = mainArea(sale).getByRole("navigation", { name: "Checklist views" });
    await views.getByRole("link", { name: "Preview" }).click();
    await expect(sale).toHaveURL(/\?tab=preview$/);
    await views.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(note).toHaveValue("Ask first: call 0900 000 00");
    expect(bodies).toHaveLength(1);

    await note.fill("One room with a loft, ask first");
    await expectSaved(g3, fixture.sale.name, NEXT_SAVE_MS);
    expect(bodies).toHaveLength(2);
    expect(bodies.join()).not.toContain("0900 000 00");
    sale.off("request", onRequest);
  });

  test("autosave: the code of a space waits for its field, a press on Preview sends it (AS-7d)", async () => {
    const saves: { at: number; body: string }[] = [];
    const onRequest = (request: Request) => {
      if (request.method() === "PUT") saves.push({ at: Date.now(), body: request.postData() ?? "" });
    };
    sale.on("request", onRequest);
    const g1 = panel(sale, "G1 Identification");
    const code = group(g1, "Spaces viewed").getByRole("textbox", { name: "Code" }).nth(1);
    const views = mainArea(sale).getByRole("navigation", { name: "Checklist views" });
    await expect(code).toHaveValue("P2");
    await g1.getByRole("textbox", { name: /^General note/ }).fill("Blue gate, ring and wait");
    await code.fill("0900 000 00");
    // The pause of AS-1 with the focus in the field: the note goes, the code does not.
    await expect.poll(() => saves.length, { timeout: NEXT_SAVE_MS }).toBe(1);
    expect(saves[0].body).toContain("Blue gate, ring and wait");
    expect(saves[0].body).not.toContain("0900 000 00");
    await expect(g1.getByRole("status")).toContainText(C.unfinishedNumber, { timeout: 20_000 });
    await expect(code).toBeFocused();

    // Back takes the field away while the person is in it: that is no leaving, and the code is there on return.
    await sale.goBack({ waitUntil: "commit" });
    await expect(sale).toHaveURL(/\?tab=preview$/);
    await expect(code).toHaveCount(0);
    await views.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(code).toHaveValue("0900 000 00");
    await expect(g1.getByRole("status")).toContainText(C.unfinishedNumber);
    expect(saves).toHaveLength(1);

    // A press takes the focus out of the field before the tab changes, so the code goes with it. By its clock alone the
    // page would wait for the pause of 5 s after the press (AS-D1).
    await code.click();
    const pressed = Date.now();
    await views.getByRole("link", { name: "Preview" }).click();
    await expect.poll(() => saves.length, { timeout: NEXT_SAVE_MS }).toBe(2);
    expect(saves[1].body).toContain('"code":"0900 000 00"');
    expect(saves[1].at - pressed).toBeLessThan(5_000);
    await expect(sale).toHaveURL(/\?tab=preview$/);

    // A short code goes with the focus in its field.
    await views.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(code).toHaveValue("0900 000 00");
    await code.fill("P2");
    await expect.poll(() => saves.length, { timeout: NEXT_SAVE_MS }).toBe(3);
    expect(saves[2].body).toContain('"code":"P2"');
    await expect(code).toBeFocused();
    await expectSaved(g1, fixture.sale.name);
    expect(saves).toHaveLength(3);
    sale.off("request", onRequest);
  });

  test("W16-32, W16-28: the leader reads it read-only, takes L13 over, the SALE loses it, the leader takes the draft over", async () => {
    await signInAs(leader, "SALE_LEADER");
    await expectSignedInAccount(leader);
    await leader.goto(checklistPath(checklistId));
    await expect(leader.getByRole("heading", { level: 1, name: "Checklist #1" })).toBeVisible({ timeout: 20_000 });
    await expect(byText(leader, C.notAssignee)).toBeVisible();
    await expect(mainArea(leader).getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
    await expect(mainArea(leader).getByRole("textbox")).toHaveCount(0);

    await mainArea(leader).getByRole("link", { name: "Back to the lead" }).click();
    await expectLeadDetail(leader, L13);
    await leader.getByRole("button", { name: T.reassign }).click();
    const assign = dialog(leader, "Reassign lead");
    await assign.getByRole("combobox").selectOption({ label: LEADER_OPTION });
    await assign.getByRole("button", { name: "Assign", exact: true }).click();
    await expect(byText(leader, T.assignSaved)).toBeVisible();

    // W16-32: the former assignee gets "not found"; nothing of the checklist stays.
    await sale.goto(checklistPath(checklistId));
    await expect(byText(sale, T.leadNotFoundNotice)).toBeVisible({ timeout: 20_000 });

    await surveySection(leader).getByRole("link", { name: C.open }).click();
    await expect(byText(leader, C.takeoverPrompt)).toBeVisible({ timeout: 20_000 });
    await mainArea(leader).getByRole("button", { name: "Take over", exact: true }).click();
    const takeover = dialog(leader, "Take over this draft");
    await takeover.getByRole("textbox", { name: "Reason", exact: true }).fill("Lead reassigned to me");
    await takeover.getByLabel(/^Date of the basis/).fill(vietnamToday());
    await takeover.getByRole("textbox", { name: "Basis", exact: true }).fill("Handover call with the sale");
    await takeover.getByRole("button", { name: "Take over", exact: true }).click();
    await expect(takeover).toHaveCount(0, { timeout: 20_000 });
    await expect(panel(leader, "G1 Identification").getByRole("button", { name: "Save", exact: true })).toBeVisible();
  });

  test("W16-29, W16-45, W16-46: corrections in G3 and G8, an owner statement heard by the SALE, the air conditioner put back", async () => {
    // G3: the area the SALE measured needs a correction; the line keeps the SALE as observer.
    const g3 = panel(leader, "G3 Size and layout");
    const area = group(space(g3, "P1"), "Area (m2)");
    await area.getByRole("textbox", { name: "Area (m2)" }).fill("36");
    await pressSave(g3);
    await expect(g3.getByText(C.seenBySale)).toBeVisible();
    await correct(g3, "Remeasured the room");
    await expectSaved(g3, fixture.leader.name);
    await expect(area).toContainText(`Measured at survey #1 by ${fixture.sale.name}`);
    await expect(area).toContainText(`entered by ${fixture.leader.name}`);
    await expect(area).toContainText(`Corrected by ${fixture.leader.name}: Remeasured the room`);

    // G8: the rent the SALE saw on site needs a correction too.
    const g8 = panel(leader, "G8 Rental terms");
    const rent = group(space(g8, "P1"), "Monthly rent (VND)");
    await rent.getByRole("textbox", { name: "Monthly rent (VND)" }).fill("5500000");
    await pressSave(g8);
    await expect(g8.getByText(C.seenBySale)).toBeVisible();
    await correct(g8, "Owner raised the rent");
    await expectSaved(g8, fixture.leader.name);

    // An owner statement the SALE heard: "How it reached you" is asked, the line names the SALE as receiver.
    const deposit = group(space(g8, "P1"), "Deposit");
    await record(deposit);
    await deposit.getByRole("combobox", { name: "Deposit" }).selectOption({ label: "Months of rent" });
    await deposit.getByRole("textbox", { name: "Months of rent" }).fill("2");
    await deposit.getByRole("combobox", { name: "Source" }).selectOption({ label: "Owner said" });
    await deposit.getByLabel(/^Date the owner said it/).fill(vietnamToday());
    const receiver = deposit.getByRole("combobox", { name: "Who heard it" });
    await expect(receiver).toHaveValue("");
    await receiver.selectOption({ label: fixture.sale.name });
    await deposit.getByRole("textbox", { name: "How it reached you" }).fill("Sale's handover note");
    await save(g8);
    await expectSaved(g8, fixture.leader.name);
    await expect(deposit).toContainText(
      `Owner said on ${shown(vietnamToday())} (heard by ${fixture.sale.name}; passed on: Sale's handover note)`,
    );
    // The leader entered it, so the box stays open for them to go on (W16-45).
    await expect(deposit.getByRole("textbox", { name: "How it reached you" })).toHaveValue("Sale's handover note");

    // W16-46: the SALE's air conditioner removed with a correction, ticked again: the server asks again.
    const g6 = panel(leader, "G6 Amenities and furniture");
    const shared = group(g6, "Shared amenities");
    await shared.getByRole("checkbox", { name: "Air conditioner" }).uncheck();
    await pressSave(g6);
    await correct(g6, "The unit was removed by the owner");
    await expectSaved(g6, fixture.leader.name);
    await shared.getByRole("checkbox", { name: "Air conditioner" }).check();
    await pressSave(g6);
    await expect(g6.getByText(C.needed)).toBeVisible({ timeout: 20_000 });
    await expect(shared.getByRole("checkbox", { name: "Air conditioner" })).toBeChecked();
    await correct(g6, "The owner put it back");
    await expectSaved(g6, fixture.leader.name);
    await expect(shared).toContainText(`Seen on site at survey #1 by ${fixture.sale.name}`);
  });

  test("autosave: a value recorded as the Sale's sighting waits for the focus", async () => {
    const saves: string[] = [];
    leader.on("request", (request) => {
      if (request.method() === "PUT") saves.push(request.url());
    });
    const g2 = panel(leader, "G2 Private and shared parts");
    const wayIn = group(g2, "Way in");
    await record(wayIn);
    await wayIn.getByRole("textbox", { name: "Way in" }).fill("Through the front ga");
    await expect(g2.getByRole("status")).toContainText("it is saved when you leave this group", { timeout: 20_000 });
    // A fixed wait: that nothing leaves can only be seen by waiting longer than the 5 s after which a change is due.
    await leader.waitForTimeout(8_000);
    expect(saves).toEqual([]);

    await wayIn.getByRole("textbox", { name: "Way in" }).fill("Through the front gate");
    await layoutNote(panel(leader, "G3 Size and layout"), "P1").focus();
    await expectSaved(g2, fixture.leader.name, NEXT_SAVE_MS);
    expect(saves).toHaveLength(1);
    await expect(group(g2, "Correction")).toHaveCount(0);
    await expect(wayIn).toContainText(`Seen on site at survey #1 by ${fixture.sale.name}`);
  });

  test("W16-28, W16-27, W16-33: the snapshot view, leaving with unsaved changes asks first, phone width", async () => {
    await mainArea(leader).getByRole("button", { name: "View snapshot" }).click();
    await expect(mainArea(leader).getByRole("heading", { name: "Snapshot before takeover #1" })).toBeVisible({ timeout: 20_000 });
    await expect(byText(leader, C.legal)).toBeVisible();
    await expect(mainArea(leader)).toContainText("35.5 m2");
    await mainArea(leader).getByRole("button", { name: "Back to the checklist" }).click();

    const note = panel(leader, "G1 Identification").getByRole("textbox", { name: /^General note/ });
    const before = await note.inputValue();
    const releaseSaves = await holdSaves(leader, "identification");
    await note.fill(`${before} (draft)`);
    leader.once("dialog", (prompt) => void prompt.dismiss());
    await mainArea(leader).getByRole("link", { name: "Back to the lead" }).click();
    await expect(leader).toHaveURL(new RegExp(`/survey-checklists/${checklistId}`));
    await note.fill(before);
    await releaseSaves();
    // Whose name stands there depends on whether the note left before it was put back.
    await expect(panel(leader, "G1 Identification").getByRole("status")).toContainText(/^Saved/, { timeout: NEXT_SAVE_MS });

    await leader.setViewportSize({ width: 375, height: 800 });
    const nav = mainArea(leader).getByRole("navigation", { name: "Groups" });
    await expect(nav).toBeVisible();
    await expect(nav.getByRole("link", { name: "G3 Size and layout" })).toBeVisible();
    expect(await leader.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    // SV-527: on the narrowest phone with the text at 200 % the fields of G1 to G6 and G8 stay inside their group.
    await leader.setViewportSize({ width: 320, height: 800 });
    const tooWide = await leader.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
      const groups = [...document.querySelectorAll('section[id^="cl-group-"]:not(#cl-group-evidence)')];
      const wide = groups.filter((each) => each.scrollWidth > each.clientWidth + 1).map((each) => each.id);
      document.documentElement.style.fontSize = "";
      return { groups: groups.length, wide };
    });
    expect(tooWide).toEqual({ groups: 7, wide: [] });
    await leader.setViewportSize(DESKTOP);

    // SV-089 (a): the draft and its preview at phone width, with the keyboard.
    await expect(panel(leader, "G7 Photos").getByRole("combobox").first()).toBeVisible({ timeout: 20_000 });
    await expectPhoneReady(leader, panel(leader, "G3 Size and layout"), panel(leader, "G7 Photos"), panel(leader, "G8 Rental terms"));
    const tabs = mainArea(leader).getByRole("navigation", { name: "Checklist views" });
    await tabs.getByRole("link", { name: "Preview", exact: true }).click();
    await expect(mainArea(leader).getByRole("heading", { name: "Warnings", exact: true })).toBeVisible({ timeout: 20_000 });
    await expectPhoneReady(leader);
    await tabs.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(note).toBeVisible({ timeout: 20_000 });
  });

  test("W16-32: on hold, the checklist is read-only with the reason", async () => {
    await mainArea(leader).getByRole("link", { name: "Back to the lead" }).click();
    await expectLeadDetail(leader, L13);
    // L13 has a visit and nothing scheduled, so On Hold is sent at once; while the survey still loads it would be asked
    // about first (SV-197).
    await expect(surveySection(leader).getByRole("link", { name: C.open })).toBeVisible({ timeout: 20_000 });
    // SV-422: the lead page as well, whose only sticky part is the workspace bar. Its other sections have loaded first, so
    // that nothing moves between two stops.
    await expect(mainArea(leader).getByRole("region", { name: "Inventory intake", exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(mainArea(leader).getByText("Loading the agreement eligibility…")).toHaveCount(0, { timeout: 20_000 });
    await expectPhoneReady(leader, surveySection(leader));
    await openEntry(leader);
    await entryStatus(leader).selectOption({ label: T.status.ON_HOLD });
    await entryActivity(leader).fill(uniqueText("owner travels"));
    await saveEntry(leader);
    await expect(detailHeader(leader)).toContainText(T.status.ON_HOLD, { timeout: 20_000 });
    await surveySection(leader).getByRole("link", { name: C.open }).click();
    await expect(byText(leader, C.leadStatus)).toBeVisible({ timeout: 20_000 });
    await expect(mainArea(leader).getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  });
});
