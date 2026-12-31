import path from "node:path";

import { type BrowserContext, expect, type Locator, type Page, request } from "@playwright/test";

import { API_URL } from "../support/api";
import { CUSTOMER, expectSignedInAccount, fillSeedPassword, MOVE_ON_TIMEOUT_MS } from "../support/auth";
import { test } from "../support/failed-page-report";
import { forwardRequest } from "../support/forward-request";
import {
  DESKTOP,
  detailHeader,
  expectListPage,
  fixture,
  historySection,
  mainArea,
  newStaffContext,
  openLead,
  PHONE,
  recordApiCalls,
  signInAs,
  T,
  workspaceE2eReady,
  WORKSPACE_E2E_SKIP_REASON,
} from "./support/staff";

// Inventory intake from a surveyed lead (property-create intake spec 6; U-1..U-10). The flow in one line: the SALE selects
// the parts and asks for the owner, the owner confirms on their own account page, E2E Admin starts the check and the owner
// enters the phrase, then the SALE creates the property, records availability, reads the preview and completes. Answers
// changed in the browser: a stale previewHash. Budget: 4 logins (SALE, CUSTOMER, ADMIN, and SALE_LEADER in the agreement list
// test), and 5 of the 10 owner POSTs to the property confirmations (/api/v1/me/property-confirmations/**) an IP may
// send in 15 minutes, which only a restart of the API resets: a second run in a row can meet the limit. No trace, video or screenshot in
// this project (playwright.workspace.config.ts): the code, the phrase and the password must not land in a file.
// The anonymous report POSTs (/api/v1/public/listing-reports) count in their own bucket, 5 an hour per address: 1 of them
// per run (W-2'), so five runs an hour fit.
//
// Runs after survey-checklist-review, from L15's end state: QUALIFIED with a real PASSED. `requalification` runs after it,
// on the same lead. A re-run of the lead seed clears what an intake left, the property included.

test.describe.configure({ mode: "serial", timeout: 120_000 });

const L15 = fixture.lead(15);
const ACCOUNT_PAGE = "/account/property-confirmations";
const INTAKE_PAGE = `/workspace/owner-leads/${L15.id}/inventory-intake`;

const NOTE = "The owner said it is vacant";

const I = {
  section: "Inventory intake",
  open: "Open the intake",
  parts: "Parts",
  saveParts: "Save the selection",
  ownerEmail: "Owner's email",
  ask: "Create the request",
  waiting: "Waiting for the owner, until the request ends.",
  read: "I've read it out",
  checkPanel: "Owner check by a manager",
  checkWaits: "A manager has to call the owner before this goes on.",
  create: "Create a new property",
  saveTarget: "Save the target",
  saveAvailability: "Save availability",
  complete: "Complete the intake",
  stale: "The preview was out of date. Read the new one before completing.",
  moved: "Something changed on this intake. The page has been reloaded.",
  result: "Result",
} as const;

/** Crockford base32, as the server draws them. */
const CODE = /^[0-9A-Z]{8}$/;
const PHRASE = /^[0-9A-Z]{6}$/;

const BLOCK_READ = /\/inventory-intake$/;
const AVAILABILITY_SAVE = /\/inventory-intake\/availability$/;
const PREVIEW_READ = /\/inventory-intake\/preview$/;
const COMPLETION = /\/inventory-intake\/completion$/;
const OWNER_CHECK_CONTEXT = /\/inventory-intake\/owner-check-context$/;
const SURVEY_TERMS = /\/brokerage-agreements\/[0-9A-Z]{26}\/survey-terms$/;

const step = (page: Page, name: string): Locator => mainArea(page).getByRole("region", { name, exact: true });
const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });

/** Records the same answer for every part. */
async function fillAvailability(availability: Locator): Promise<void> {
  const states = availability.getByLabel("State");
  const notes = availability.getByLabel("Note");
  for (let index = 0; index < (await states.count()); index += 1) {
    await states.nth(index).selectOption("VACANT");
    await notes.nth(index).fill(NOTE);
  }
}

/** On a phone the page must not scroll sideways: a long code, address or button stays inside it. */
async function expectNoSidewaysScroll(page: Page): Promise<void> {
  await page.setViewportSize(PHONE);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.setViewportSize(DESKTOP);
  expect(overflow).toBeLessThanOrEqual(0);
}

/** Everything this tab keeps in storage, as one string. */
const storedText = (page: Page): Promise<string> =>
  page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));

test.describe("Inventory intake from a surveyed lead (property-create intake W21b)", () => {
  let saleContext: BrowserContext;
  let sale: Page;
  let ownerContext: BrowserContext;
  let owner: Page;
  let adminContext: BrowserContext;
  let admin: Page;
  let code = "";
  let phrase = "";

  test.beforeAll(async ({ browser }) => {
    test.skip(!(await workspaceE2eReady()), WORKSPACE_E2E_SKIP_REASON);
    const { baseURL } = test.info().project.use;
    saleContext = await browser.newContext({ baseURL, locale: "vi-VN", viewport: DESKTOP });
    sale = await saleContext.newPage();
    ownerContext = await browser.newContext({ baseURL, locale: "vi-VN", viewport: DESKTOP });
    owner = await ownerContext.newPage();
    adminContext = await newStaffContext(browser);
    admin = await adminContext.newPage();
  });

  test.afterAll(async () => {
    await saleContext?.close();
    await ownerContext?.close();
    await adminContext?.close();
  });

  test("U-7, U-1: the lead shows the section, and the page offers the parts of a passed survey", async () => {
    await signInAs(sale, "SALE");
    await expectSignedInAccount(sale);
    await sale.getByRole("link", { name: T.openWorkspace }).click();
    await expectListPage(sale);
    await openLead(sale, L15);
    await expect(detailHeader(sale)).toContainText("Qualified", { timeout: 20_000 });

    const section = step(sale, I.section);
    await expect(section).toContainText("Not started");
    await section.getByRole("link", { name: I.open, exact: true }).click();
    await expect(sale.getByRole("heading", { level: 1, name: "Inventory intake" })).toBeVisible();
    await expect(step(sale, I.parts).getByRole("checkbox").first()).toBeVisible();
  });

  test("selection: a whole selection saves, and the owner step follows", async () => {
    const parts = step(sale, I.parts);
    const boxes = parts.getByRole("checkbox");
    for (let index = 0; index < (await boxes.count()); index += 1) {
      const box = boxes.nth(index);
      if ((await box.isEnabled()) && !(await box.isChecked())) await box.check();
    }
    await button(parts, I.saveParts).click();
    await expect(step(sale, "Owner confirmation").getByLabel(I.ownerEmail)).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });
  });

  test("U-2: the code shows once, sits in no storage, and is gone on reload", async () => {
    const ownerStep = step(sale, "Owner confirmation");
    await ownerStep.getByLabel(I.ownerEmail).fill(CUSTOMER.email);
    await button(ownerStep, I.ask).click();

    const shown = ownerStep.getByText(CODE);
    await expect(shown).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });
    code = (await shown.textContent()) ?? "";
    await expect(ownerStep).toContainText(I.waiting);
    expect(await storedText(sale)).not.toContain(code);
    expect(sale.url()).not.toContain(code);

    // Leaving for another site can keep the page whole for Back: the code goes in that same moment, not later.
    const onScreen = await sale.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
      return document.body.innerText;
    });
    expect(onScreen).not.toContain(code);

    await sale.reload();
    await expect(sale.getByRole("heading", { level: 1, name: "Inventory intake" })).toBeVisible({ timeout: 20_000 });
    await expect(step(sale, "Owner confirmation")).toContainText(I.waiting);
    await expect(step(sale, "Owner confirmation").getByText(CODE)).toHaveCount(0);
  });

  test("U-8, U-9: before the code the owner sees only the request; a wrong password says so; the right one confirms", async () => {
    await signInAs(owner, "CUSTOMER");
    await expectSignedInAccount(owner);
    await owner.getByRole("link", { name: "Open your requests", exact: true }).click();
    await expect(owner).toHaveURL(new RegExp(`${ACCOUNT_PAGE}$`));

    const request = owner.getByRole("listitem").filter({ hasText: "A request to confirm a property" });
    await expect(request).toContainText("It ends", { timeout: MOVE_ON_TIMEOUT_MS });
    await expect(request.getByText("Address", { exact: true })).toHaveCount(0);

    await request.getByLabel("Confirmation code").fill(code);
    await button(request, "See the details").click();
    await expect(request.getByText("What you confirm", { exact: true })).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });
    await expect(request.getByText("Address", { exact: true })).toBeVisible();
    await expectNoSidewaysScroll(owner);

    await request.getByLabel("Your password").fill("not-the-password");
    await button(request, "Confirm").click();
    await expect(request.getByText("That password isn't right.", { exact: true })).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });

    // A password manager submits with no button: the form must still stay out of a native GET.
    await request.getByLabel("Your password").fill("not-the-password");
    await request.getByLabel("Your password").evaluate((field: HTMLInputElement) => field.form?.requestSubmit());
    await expect(request.getByText("That password isn't right.", { exact: true })).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });
    expect(owner.url()).not.toContain("not-the-password");

    await fillSeedPassword(request.getByLabel("Your password"), CUSTOMER.password ?? "");
    await button(request, "Confirm").click();
    await expect(owner.getByText("Thank you. Your confirmation is saved.", { exact: true })).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });
    await expect(owner.getByRole("heading", { name: "A property you confirmed", exact: true })).toBeVisible();
    await expect(owner.getByLabel("Phrase")).toHaveCount(0);
    expect(await storedText(owner)).not.toContain(code);
  });

  test("U-6: the SALE waits for the check and never reads its context", async () => {
    const calls = recordApiCalls(sale);
    await sale.reload();
    await expect(step(sale, "Owner check")).toContainText(I.checkWaits, { timeout: 20_000 });
    await expect(step(sale, I.checkPanel)).toHaveCount(0);
    expect(calls.some((call) => OWNER_CHECK_CONTEXT.test(call.url.pathname))).toBe(false);
  });

  test("U-6: the manager reads the context and gets the phrase once, with the meaning of the script", async () => {
    await signInAs(admin, "ADMIN");
    await expectSignedInAccount(admin);
    await admin.goto(INTAKE_PAGE);

    const panel = step(admin, I.checkPanel);
    await expect(panel.getByText("Signals", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(panel).toContainText("e***");
    await panel.getByLabel("Basis").fill("The lead's phone is the owner's, checked against the survey");
    await button(panel, "Start the check").click();

    const shown = panel.getByText(PHRASE);
    await expect(shown).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });
    phrase = (await shown.textContent()) ?? "";
    await expect(panel).toContainText("Please enter this code yourself on your 43space account page.");
    expect(await storedText(admin)).not.toContain(phrase);

    await button(panel, I.read).click();
    await expect(panel.getByText(PHRASE)).toHaveCount(0);
  });

  test("U-10: the owner enters the phrase the caller read out; no screen shows it", async () => {
    await button(owner, "Check again").click();
    const field = owner.getByLabel("Phrase");
    await expect(field).toBeVisible({ timeout: 20_000 });
    await expect(mainArea(owner)).not.toContainText(phrase);
    await field.fill(phrase);
    await button(owner, "Enter the phrase").click();
    await expect(owner.getByText("Thank you. The phrase is saved.", { exact: true })).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });
    await expect(owner.getByLabel("Phrase")).toHaveCount(0);
    expect(await storedText(owner)).not.toContain(phrase);
  });

  test("target: the SALE creates a new property", async () => {
    await sale.reload();
    const target = step(sale, "Target");
    await expect(target).toBeVisible({ timeout: 20_000 });
    await target.getByRole("radio", { name: I.create, exact: true }).check();
    const main = target.getByLabel("Main part");
    if ((await main.count()) > 0) await main.selectOption({ index: 1 });
    await button(target, I.saveTarget).click();
    await expect(step(sale, "Availability")).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });
  });

  test("a save refused as stale keeps what was typed and says why, though the block moved on", async () => {
    const availability = step(sale, "Availability");
    await fillAvailability(availability);
    await sale.route(
      AVAILABILITY_SAVE,
      (route) =>
        route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({ code: "CONCURRENT_MODIFICATION", message: "x", errors: [] }),
        }),
      { times: 1 },
    );
    await sale.route(
      BLOCK_READ,
      async (route) => {
        const response = await forwardRequest(route);
        const block = (await response.json()) as { version: number };
        await route.fulfill({ response, json: { ...block, version: block.version + 1 } });
      },
      { times: 1 },
    );
    await button(availability, I.saveAvailability).click();
    await expect(mainArea(sale).getByText(I.moved, { exact: true })).toBeVisible();
    await expect(availability.getByLabel("Note").first()).toHaveValue(NOTE);
    await expect(availability.getByLabel("State").first()).toHaveValue("VACANT");
    await sale.reload();
    await expect(step(sale, "Availability")).toBeVisible({ timeout: 20_000 });
  });

  test("availability: the SALE records what the owner said", async () => {
    const availability = step(sale, "Availability");
    await fillAvailability(availability);
    await button(availability, I.saveAvailability).click();
    await expect(step(sale, "Preview").getByRole("button", { name: I.complete, exact: true })).toBeVisible({ timeout: 20_000 });
  });

  test("U-4: the preview shows the owner, the sources and what is not carried", async () => {
    const preview = step(sale, "Preview");
    await expect(preview).toContainText("Confirmed and checked");
    await expect(preview).toContainText("e***");
    await expect(preview).toContainText("Set at completion");
    await expect(preview.getByText("Not carried into inventory", { exact: true })).toBeVisible();
    await expect(preview).toContainText("Photos");
    await expectNoSidewaysScroll(sale);
  });

  test("U-3: a failed previewHash reads the preview again and keeps the form usable", async () => {
    let reads = 0;
    await sale.route(PREVIEW_READ, async (route) => {
      reads += 1;
      await route.continue();
    });
    await sale.route(
      COMPLETION,
      (route) =>
        route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({ code: "INTAKE_PREVIEW_STALE", message: "x", errors: [] }),
        }),
      { times: 1 },
    );
    const preview = step(sale, "Preview");
    await button(preview, I.complete).click();
    await expect(mainArea(sale).getByText(I.stale, { exact: true })).toBeVisible();
    await expect(button(preview, I.complete)).toBeEnabled();
    expect(reads).toBeGreaterThan(0);
    await sale.unroute(PREVIEW_READ);
  });

  test("U-5: a double click completes once, and the result reads as usable inventory", async () => {
    const calls = recordApiCalls(sale);
    await button(step(sale, "Preview"), I.complete).dblclick();

    const result = step(sale, I.result);
    await expect(result).toBeVisible({ timeout: 20_000 });
    await expect(mainArea(sale).getByText("The intake is completed.", { exact: true })).toBeVisible();
    await expect(result).toContainText("Usable");
    await expect(result).toContainText("Brokerage agreement");
    expect(calls.filter((call) => call.method === "POST" && COMPLETION.test(call.url.pathname))).toHaveLength(1);
  });

  test("the lead stays Qualified, and History names the event only", async () => {
    await sale.getByRole("link", { name: "Back to the lead", exact: true }).click();
    await expect(detailHeader(sale)).toContainText("Qualified", { timeout: 20_000 });
    await expect(step(sale, I.section)).toContainText("Completed");
    await expect(historySection(sale)).toContainText("Intake #1 completed");
  });

  test("eligibility_afterCompletion_unitCanGetAnAgreement (UI-5, brokerage-agreement US-1 AC-1)", async () => {
    // The fixture's Sale is the assignee; the owner is a non-staff account with the OWNER/UNVERIFIED row the completion writes.
    const eligibility = mainArea(sale).getByRole("region", { name: "Agreement eligibility", exact: true });
    await expect(eligibility).toBeVisible({ timeout: 20_000 });
    await expect(eligibility.getByRole("listitem")).toHaveCount(1, { timeout: 20_000 });
    await expect(eligibility.getByRole("listitem")).toContainText("Can get an agreement");
    await expect(eligibility).not.toContainText("Only the Sale assigned to this lead drafts an agreement.");
  });

  test("agreementDraft_fromTheLeadPage_opensItsPage (UI-7, brokerage-agreement US-1 AC-3, AC-4)", async () => {
    // On the lead page the previous test leaves open. The lead seed deletes the agreements of its leads, so this runs again
    // after a re-seed (brokerage-agreement S2-D16).
    const eligibility = mainArea(sale).getByRole("region", { name: "Agreement eligibility", exact: true });
    const unit = eligibility.getByRole("listitem");
    await button(unit, "Draft an agreement").click();
    const dialog = sale.getByRole("dialog", { name: "Draft an agreement", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Transaction type: Long-term rental");

    // A 13-month period is refused in the browser: nothing is sent.
    const calls = recordApiCalls(sale);
    const drafts = () => calls.filter((call) => call.method === "POST" && call.url.pathname === "/api/v1/staff/brokerage-agreements");
    await dialog.getByLabel("Start date", { exact: true }).fill("2027-01-01");
    await dialog.getByLabel("End date", { exact: true }).fill("2028-02-01");
    await button(dialog, "Create the draft").click();
    await expect(dialog.getByText("The end date is more than 12 months after the start date.", { exact: true })).toBeVisible();
    expect(drafts()).toHaveLength(0);

    // A double click creates one draft and lands on its page.
    await dialog.getByLabel("End date", { exact: true }).fill("2027-12-31");
    await button(dialog, "Create the draft").dblclick();
    await expect(sale).toHaveURL(/\/workspace\/brokerage-agreements\/[0-9A-Z]{26}$/, { timeout: 20_000 });
    const agreementPath = new URL(sale.url()).pathname;

    const agreement = mainArea(sale);
    await expect(agreement.getByRole("heading", { level: 1, name: "Brokerage agreement", exact: true })).toBeVisible({
      timeout: 20_000,
    });
    for (const text of ["Drafting", "Long-term rental", "Version 1", "Draft", "1 Jan 2027", "31 Dec 2027"]) {
      await expect(agreement.getByText(text, { exact: true })).toBeVisible();
    }
    expect(drafts()).toHaveLength(1);

    // Back on the lead, the unit has its agreement in progress and offers no second draft.
    await agreement.getByRole("link", { name: "Open the lead", exact: true }).click();
    await expect(sale).toHaveURL(new RegExp(`/workspace/owner-leads/${L15.id}$`), { timeout: 20_000 });
    await expect(unit).toContainText("Agreement in progress", { timeout: 20_000 });
    await expect(unit.getByRole("link", { name: "Open the agreement", exact: true })).toBeVisible();
    await expect(button(unit, "Draft an agreement")).toHaveCount(0);

    // A manager who may see the lead opens the same agreement from it (no new sign-in: the admin context of this spec).
    await admin.goto(`/workspace/owner-leads/${L15.id}`);
    const adminUnit = mainArea(admin).getByRole("region", { name: "Agreement eligibility", exact: true }).getByRole("listitem");
    await adminUnit.getByRole("link", { name: "Open the agreement", exact: true }).click({ timeout: 20_000 });
    await expect(admin).toHaveURL(new RegExp(`${agreementPath}$`), { timeout: 20_000 });
    await expect(mainArea(admin).getByText("Drafting", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(mainArea(admin).getByText("Version 1", { exact: true })).toBeVisible();
  });

  // Brief E-1, stated in the eligibility region in every state it shows (brokerage-agreement S3-D19).
  const E1 =
    "Units created by the old direct property form, and survey parts left out of an intake, are not listed here. They need an intake or unit management first.";

  test("agreementTerms_editWithSurveyValues_savedAndReadOnly (UD-8, brokerage-agreement US-1 AC-1, AC-3, AC-5, E-1)", async () => {
    // On the lead page the previous test leaves open.
    const eligibility = mainArea(sale).getByRole("region", { name: "Agreement eligibility", exact: true });
    await expect(eligibility.getByText(E1, { exact: true })).toBeVisible({ timeout: 20_000 });
    await eligibility.getByRole("listitem").getByRole("link", { name: "Open the agreement", exact: true }).click();
    await expect(sale).toHaveURL(/\/workspace\/brokerage-agreements\/[0-9A-Z]{26}$/, { timeout: 20_000 });
    const agreementPath = new URL(sale.url()).pathname;
    const agreement = mainArea(sale);

    // L15's PASSED revision holds no G8 value at this point of the chain (spec A-2, E05S3-P8), so every answer of the
    // survey reference is stubbed for this test: `next dev` mounts the panel twice (Strict Mode), and the first read is
    // dropped. ED-9 holds the server mapping on PostgreSQL.
    const proposal = {
      terms: {
        monthlyRent: { amount: 8000000, currency: "VND", unit: "MONTH" },
        deposit: null,
        minimumTermMonths: 12,
        paymentPeriodMonths: 1,
        mandatoryFees: [{ name: "Điện", basis: "AMOUNT", amount: 3500, currency: "VND", chargeUnit: "PER_KWH" }],
      },
      sources: [
        { field: "monthlyRent", source: "OWNER_STATED", date: "2026-11-10" },
        { field: "minimumTermMonths", source: "OBSERVED_ON_SITE", date: "2026-11-09" },
        { field: "paymentPeriodMonths", source: "OBSERVED_ON_SITE", date: "2026-11-09" },
        { field: "mandatoryFees[0]", source: "OBSERVED_ON_SITE", date: "2026-11-09" },
      ],
    };
    await sale.route(SURVEY_TERMS, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(proposal) }),
    );
    await button(agreement, "Edit the draft").click({ timeout: 20_000 });

    const survey = agreement.getByRole("region", { name: "Survey reference", exact: true });
    await expect(survey.getByText("Said by the owner", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(survey.getByText("10 Nov 2026", { exact: true })).toBeVisible();
    await button(survey, "Use the survey values").click();
    await expect(agreement.getByLabel("Monthly rent (VND)", { exact: true })).toHaveValue("8000000");
    await expect(agreement.getByText("From the survey: Said by the owner, 10 Nov 2026", { exact: true })).toBeVisible();
    await sale.unrouteAll({ behavior: "wait" });

    await agreement.getByLabel("Interior and common areas", { exact: true }).selectOption({ label: "Yes" });
    await expect(agreement.getByLabel("Exterior (front, entrance, street view)", { exact: true })).not.toBeChecked();
    await agreement.getByLabel("Deposit", { exact: true }).selectOption({ label: "Months of rent" });
    await agreement.getByLabel("Value", { exact: true }).fill("2");
    await button(agreement, "Add a fee").click();
    await agreement.getByLabel("Fee name", { exact: true }).nth(1).fill("Nước");
    await agreement.getByLabel("Basis", { exact: true }).nth(1).selectOption({ label: "Provider's rate" });

    // A double click saves once, leaves edit mode and reads the agreement again.
    const calls = recordApiCalls(sale);
    await button(agreement, "Save the draft").dblclick();
    await expect(agreement.getByRole("heading", { name: "Editing the draft", exact: true })).toHaveCount(0, { timeout: 20_000 });
    const saved = [
      "Proposed terms: not confirmed by the owner yet.",
      "8,000,000 VND per month",
      "2 months' rent",
      "12 months",
      "Điện: 3,500 VND per kWh",
      "Nước: provider's rate",
    ];
    for (const text of saved) await expect(agreement.getByText(text, { exact: true })).toBeVisible({ timeout: 20_000 });
    expect(calls.filter((call) => call.method === "PUT" && call.url.pathname.endsWith("/draft"))).toHaveLength(1);

    // A manager reads the same content at the same address, and is offered no edit (brokerage-agreement BR-16).
    await admin.goto(agreementPath);
    for (const text of saved) await expect(mainArea(admin).getByText(text, { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(button(mainArea(admin), "Edit the draft")).toHaveCount(0);
  });

  test("agreementLock_feePolicyThenLock_awaitingTheSignedAgreement (UF-6, E2E-1, brokerage-agreement US-1 AC-3, AC-5, BR-7, S4-D15, S11-D2, S11-D13)", async () => {
    // On the agreement page the previous test leaves open: its terms and consent are complete, its fee policy is not.
    // The BR-19 switch is on in the dev profile; no notice is written, D9-25.
    const agreementPath = new URL(sale.url()).pathname;
    const agreement = mainArea(sale);
    const sendDialog = sale.getByRole("dialog", { name: "Lock this version for signing", exact: true });
    const submissions = (calls: { method: string; url: URL }[]) =>
      calls.filter((call) => call.method === "POST" && call.url.pathname.endsWith("/draft/submission"));

    // Locking a version without its fee policy is refused with the five missing parts, in order; it stays a draft.
    await expect(button(agreement, "Lock for signing")).toBeVisible({ timeout: 20_000 });
    await button(agreement, "Lock for signing").click();
    await expect(button(sendDialog, "Lock")).toBeVisible();
    await button(sendDialog, "Lock").click();
    await expect(sendDialog.getByText("This version cannot be locked yet. Missing:", { exact: true })).toBeVisible({
      timeout: 20_000,
    });
    await expect(sendDialog.getByRole("listitem")).toHaveText([
      "How the fee is set",
      "Payment due",
      "Lease renewed with the same tenant",
      "If the lease ends early",
      "Protection period",
    ]);
    await button(sendDialog, "Keep editing").click();
    await expect(sendDialog).toHaveCount(0);
    await expect(agreement.getByText("Drafting", { exact: true })).toBeVisible();
    await expect(agreement.getByText("Draft", { exact: true })).toBeVisible();

    // The Sale enters the fee policy: 50% from 1 month, 100% from 12 months, due 7 days, no renewal fee, no refund,
    // protection 90 days. One save.
    await button(agreement, "Edit the draft").click();
    await agreement.getByLabel("How the fee is set", { exact: true }).selectOption({ label: "Percentage of one month's rent" });
    await expect(agreement.getByLabel("Lease term from (months)", { exact: true })).toHaveValue("1");
    await agreement.getByLabel("Percentage of one month's rent (%)", { exact: true }).fill("50");
    await button(agreement, "Add a tier").click();
    await agreement.getByLabel("Lease term from (months)", { exact: true }).nth(1).fill("12");
    await agreement.getByLabel("Percentage of one month's rent (%)", { exact: true }).nth(1).fill("100");
    await agreement.getByLabel("Payment due (days after the lease is signed)", { exact: true }).fill("7");
    await agreement.getByLabel("Lease renewed with the same tenant", { exact: true }).selectOption({ label: "No fee" });
    await agreement.getByLabel("If the lease ends early", { exact: true }).selectOption({ label: "No refund" });
    await agreement.getByLabel("Protection period (days after this agreement ends)", { exact: true }).fill("90");
    const saves = recordApiCalls(sale);
    await button(agreement, "Save the draft").click();
    await expect(agreement.getByRole("heading", { name: "Editing the draft", exact: true })).toHaveCount(0, { timeout: 20_000 });
    const feeLines = [
      "Proposed fee policy: not confirmed by the owner yet.",
      "The owner",
      "When a lease is signed",
      "From a lease term of 1 month: 50% of one month's rent",
      "From a lease term of 12 months: 100% of one month's rent",
      "7 days after the lease is signed",
      "No fee",
      "No refund",
      "90 days after this agreement ends",
    ];
    for (const text of feeLines) await expect(agreement.getByText(text, { exact: true })).toBeVisible({ timeout: 20_000 });
    expect(saves.filter((call) => call.method === "PUT" && call.url.pathname.endsWith("/draft"))).toHaveLength(1);

    // A double click on Lock sends one request, with the data version of the read after the save (Review Focus 4).
    const sends = recordApiCalls(sale);
    await expect(button(agreement, "Lock for signing")).toBeVisible();
    await button(agreement, "Lock for signing").click();
    await expect(sendDialog).toContainText(
      "Version 1 is locked to be signed on paper with the owner of this unit. After locking, it can no longer be edited. Record the signed agreement within 7 days. Sunvibe sends the owner nothing.",
    );
    await expect(button(sendDialog, "Lock")).toBeVisible();
    await button(sendDialog, "Lock").dblclick();
    await expect(sendDialog).toHaveCount(0, { timeout: 20_000 });
    const sentPage = [
      "Awaiting confirmation",
      "Awaiting the signed agreement",
      "Proposed terms: not confirmed by the owner yet.",
      "Proposed fee policy: not confirmed by the owner yet.",
      "From a lease term of 12 months: 100% of one month's rent",
    ];
    for (const text of sentPage) await expect(agreement.getByText(text, { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(agreement.getByText(/^Locked for signing: /)).toBeVisible();
    await expect(button(agreement, "Edit the draft")).toHaveCount(0);
    await expect(button(agreement, "Lock for signing")).toHaveCount(0);
    expect(submissions(sends)).toHaveLength(1);
    // The Sale, the lead's assignee, is offered the record of the signed agreement or that the owner did not sign (UF-1).
    const signed = agreement.getByRole("region", { name: "Signed agreement", exact: true });
    await expect(signed).toBeVisible();
    await expect(button(signed, "Record the signed agreement")).toBeVisible();
    await expect(button(signed, "Owner did not sign")).toBeVisible();

    // A manager reads the same at the same address, with no action (brokerage-agreement BR-16).
    await admin.goto(agreementPath);
    for (const text of sentPage) await expect(mainArea(admin).getByText(text, { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(mainArea(admin).getByText(/^Locked for signing: /)).toBeVisible();
    await expect(button(mainArea(admin), "Edit the draft")).toHaveCount(0);
    await expect(button(mainArea(admin), "Lock for signing")).toHaveCount(0);
    await expect(mainArea(admin).getByRole("region", { name: "Signed agreement", exact: true })).toHaveCount(0);
  });

  test("agreementPaper_notSignedNewDraftRecorded_awaitingActivation (E2E-2, brokerage-agreement US-2 AC-1, AC-3, AC-5, E-6, BR-17)", async () => {
    // The agreement page the previous test leaves open on the Sale's side, version 1 locked for signing. The Sale, the
    // lead's assignee, records that the owner did not sign it, opens version 2, locks it and records its signed agreement.
    const agreementPath = new URL(sale.url()).pathname;
    const agreement = mainArea(sale);
    const signed = agreement.getByRole("region", { name: "Signed agreement", exact: true });
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());

    // The Sale records that the owner did not sign version 1, with a reason.
    await sale.goto(agreementPath);
    await expect(signed).toBeVisible({ timeout: 20_000 });
    await expect(button(signed, "Owner did not sign")).toBeVisible();
    await button(signed, "Owner did not sign").click();
    const notSignedDialog = sale.getByRole("dialog", { name: "Owner did not sign version 1", exact: true });
    await expect(notSignedDialog).toBeVisible();
    await notSignedDialog.getByLabel(/^Reason/).fill("The rent is too low.");
    await expect(button(notSignedDialog, "Record")).toBeVisible();
    await button(notSignedDialog, "Record").click();
    await expect(notSignedDialog).toHaveCount(0, { timeout: 20_000 });

    // The Sale reads the record, opens a new draft, a copy of version 1, and locks it.
    await expect(agreement.getByText("Owner declined", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(agreement.getByText(/^Recorded as not signed by the owner on /)).toBeVisible();
    await expect(agreement.getByText("Reason: The rent is too low.", { exact: true })).toBeVisible();
    await expect(agreement.getByText("Drafting", { exact: true })).toBeVisible();
    const newDrafts = recordApiCalls(sale);
    await button(agreement, "Open a new draft").dblclick();
    await expect(agreement.getByText("Version 2", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(agreement.getByText("Draft", { exact: true })).toBeVisible();
    await expect(button(agreement, "Edit the draft")).toBeVisible();
    expect(newDrafts.filter((call) => call.method === "POST" && call.url.pathname.endsWith("/draft"))).toHaveLength(1);

    const sendDialog = sale.getByRole("dialog", { name: "Lock this version for signing", exact: true });
    await expect(button(agreement, "Lock for signing")).toBeVisible();
    await button(agreement, "Lock for signing").click();
    await expect(sendDialog).toContainText("Version 2 is locked to be signed on paper with the owner of this unit.");
    await expect(button(sendDialog, "Lock")).toBeVisible();
    await button(sendDialog, "Lock").click();
    await expect(sendDialog).toHaveCount(0, { timeout: 20_000 });
    await expect(agreement.getByText("Awaiting the signed agreement", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(agreement.getByText(/^The signed agreement may be recorded until /)).toBeVisible();

    // The Sale records the signed agreement of version 2: the document, version 2 shown in full and its statement ticked;
    // a double click sends one request.
    await expect(signed).toBeVisible();
    await expect(button(signed, "Record the signed agreement")).toBeVisible();
    await button(signed, "Record the signed agreement").click();
    const recordDialog = sale.getByRole("dialog", { name: "Record the signed agreement", exact: true });
    await expect(recordDialog).toBeVisible();
    await expect(recordDialog.getByRole("radio", { name: "Contract", exact: true })).toBeChecked();
    await recordDialog.getByLabel("Document number", { exact: true }).fill("HDMG-E2E/001");
    await recordDialog.getByLabel("Signing date", { exact: true }).fill(today);
    await recordDialog.getByLabel("Owner's signatory", { exact: true }).fill("E2E Owner");
    await recordDialog.getByLabel("Sunvibe's signatory: name", { exact: true }).fill("E2E Signatory");
    await recordDialog.getByLabel("Sunvibe's signatory: title", { exact: true }).fill("Director");
    for (const text of ["8,000,000 VND per month", "From a lease term of 12 months: 100% of one month's rent"]) {
      await expect(recordDialog.getByText(text, { exact: true })).toBeVisible();
    }
    await expect(button(recordDialog, "Record")).toBeDisabled();
    await recordDialog.getByRole("checkbox", { name: "I make the statement above for version 2.", exact: true }).check();
    await expect(button(recordDialog, "Record")).toBeEnabled();
    const records = recordApiCalls(sale);
    await button(recordDialog, "Record").dblclick();
    await expect(recordDialog).toHaveCount(0, { timeout: 20_000 });
    expect(records.filter((call) => call.method === "POST" && call.url.pathname.endsWith("/paper-records"))).toHaveLength(1);

    // Version 2 awaits a manager's activation (the next test, E05-S6), with its signed document.
    await expect(agreement.getByText("Awaiting activation", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(agreement.getByText(/^Signed agreement recorded on /)).toBeVisible();
    const signedDocument = agreement.getByRole("group", { name: "The signed document", exact: true });
    await expect(signedDocument).toHaveCount(1);
    for (const text of ["Contract", "HDMG-E2E/001", "E2E Owner", "E2E Signatory, Director"]) {
      await expect(signedDocument.getByText(text, { exact: true })).toBeVisible();
    }
    await expect(signed).toHaveCount(0);
    await expect(agreement.getByText("Awaiting confirmation", { exact: true })).toBeVisible();
    await expect(button(agreement, "Open a new draft")).toHaveCount(0);
  });

  test("agreementActivation_managerActivates_advertisingAnswer (E2E-1, brokerage-agreement US-3 AC-1, AC-2, AC-5, US-4 AC-1)", async () => {
    // The agreement page the previous test leaves open on the Sale's side, version 2's signed agreement recorded by the
    // Sale. The manager is the chain's admin page (E2E Admin, seed ADMIN): it may see L15 and is neither its assignee (E2E
    // Sale, never reassigned in the chain) nor an author of a version nor its recorder (every draft, edit, new draft, lock
    // and record above is the Sale's), so it may decide (brokerage-agreement S6-D2, A-4, E05S6-P10, S11-D6). Version 2 is a copy of version 1, whose period is fixed
    // in agreementDraft_fromTheLeadPage_opensItsPage (1 Jan 2027 to 31 Dec 2027): the outcome follows today's date in
    // Vietnam, and once that period has passed the test fails before it activates, never skips. No login, no owner POST.
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
    if (today > "2027-12-31") {
      throw new Error(
        "The chain's fixed agreement period (1 Jan 2027 to 31 Dec 2027, set in agreementDraft_fromTheLeadPage_opensItsPage) has passed: move those dates forward before this test can activate the agreement.",
      );
    }
    const beforeStart = today < "2027-01-01";
    const agreementPath = new URL(sale.url()).pathname;
    const agreement = mainArea(sale);
    /** The record's panel: the signed document as the Sale recorded it (brokerage-agreement S11-D6, S11-D12). */
    const DOCUMENT = (scope: Locator): Locator =>
      scope.getByRole("group", { name: "The signed document", exact: true }).getByText("HDMG-E2E/001", { exact: true });
    /** The time of the call: the Vietnam wall time to the minute (A-2), not before the record and not after now. */
    const calledAt = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 16);

    // The Sale, the lead's assignee, sees until when the version waits and no activation section.
    await expect(agreement.getByText(/^Waiting for a manager's activation until /)).toBeVisible({ timeout: 20_000 });
    await expect(agreement.getByRole("region", { name: "Activation", exact: true })).toHaveCount(0);
    await expect(
      agreement.getByRole("region", { name: "Advertising", exact: true }).getByText("The agreement is not in effect yet.", { exact: true }),
    ).toBeVisible();

    // The manager opens the agreement, reads when the signed agreement of version 2 was recorded and its document, enters
    // the time of the call, makes the statement and activates once.
    await admin.goto(agreementPath);
    const page = mainArea(admin);
    const section = page.getByRole("region", { name: "Activation", exact: true });
    await expect(section).toBeVisible({ timeout: 20_000 });
    await expect(section.getByText(/^The signed agreement of version 2 was recorded on .+\. Activate it by .+\.$/)).toBeVisible();
    await expect(DOCUMENT(section)).toBeVisible();
    await section.getByLabel("Time of the call", { exact: true }).fill(calledAt);
    await expect(button(section, "Activate")).toBeDisabled();
    await section.getByRole("checkbox", { name: "I make the statement above.", exact: true }).check();
    const activations = recordApiCalls(admin);
    await button(section, "Activate").dblclick();
    await expect(section).toHaveCount(0, { timeout: 20_000 });
    expect(activations.filter((call) => call.method === "POST" && call.url.pathname.endsWith("/activation"))).toHaveLength(1);

    await expect(page.getByText("Active", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(DOCUMENT(page)).toBeVisible();
    await expect(page.getByText(/^The owner was called at .+\.$/)).toBeVisible();
    const panel = page.getByRole("region", { name: "Advertising", exact: true });
    if (beforeStart) {
      await expect(page.getByText("Activated", { exact: true })).toBeVisible();
      await expect(page.getByText(/^Activated on .+; takes effect on 1 Jan 2027\.$/)).toBeVisible();
      // Not started yet is the only group: the panel holds its heading, the refusal line and that one line.
      await expect(panel).toHaveText(
        ["Advertising", "Sunvibe may not advertise this unit now:", "Advertising starts on 1 Jan 2027."].join(""),
      );
    } else {
      await expect(page.getByText("In effect", { exact: true })).toBeVisible();
      await expect(page.getByText("In effect.", { exact: true })).toBeVisible();
      await expect(panel.getByText("Sunvibe may advertise this unit until the end of 31 Dec 2027.", { exact: true })).toBeVisible();
    }
  });

  test("agreementList_activeRowAndHistory_saleAndLeader (E2E-1, brokerage-agreement US-4 AC-3, AC-4)", async ({ browser }) => {
    // The agreement the chain activated above (version 2, 1 Jan 2027 to 31 Dec 2027, set in
    // agreementDraft_fromTheLeadPage_opensItsPage), still open on the Sale's side. Its unit code comes from the chain's
    // intake, so its row is found by the link to its page. The lines follow today's date in Vietnam, as the activation
    // test reads it; once that period has passed the test fails with the same message, never skips. One login: the
    // leader, in a context of this test (E05S7-P9).
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
    if (today > "2027-12-31") {
      throw new Error(
        "The chain's fixed agreement period (1 Jan 2027 to 31 Dec 2027, set in agreementDraft_fromTheLeadPage_opensItsPage) has passed: move those dates forward before this test can activate the agreement.",
      );
    }
    const beforeStart = today < "2027-01-01";
    // "Ends within the next 30 days": an end date from today to today + 29 days, Vietnam calendar (S7-D4).
    const endsSoon = today >= "2027-12-02";
    const agreementPath = new URL(sale.url()).pathname;
    const LIST = /\/workspace\/brokerage-agreements(\?.*)?$/;
    /** The answer of the list read of "Active", with or without the ending filter. */
    const listRead = (page: Page, endingFilter: boolean) =>
      page.waitForResponse((response) => {
        const url = new URL(response.url());
        return (
          response.request().method() === "GET" &&
          url.pathname.endsWith("/api/v1/staff/brokerage-agreements") &&
          url.searchParams.getAll("status").join() === "ACTIVE" &&
          url.searchParams.has("endsWithin30Days") === endingFilter
        );
      });
    const rowOf = (page: Page): Locator =>
      mainArea(page).getByRole("listitem").filter({ has: page.locator(`a[href="${agreementPath}"]`) });

    /** Opens AGREEMENTS from the menu, chooses "Active" and waits for that list. */
    async function activeAgreements(page: Page): Promise<Locator> {
      await page.getByRole("navigation", { name: T.menuLabel }).getByRole("link", { name: T.menuAgreements, exact: true }).click();
      await expect(page).toHaveURL(LIST);
      await expect(mainArea(page).getByRole("heading", { level: 1, name: "Brokerage agreements", exact: true })).toBeVisible({
        timeout: 20_000,
      });
      const read = listRead(page, false);
      await mainArea(page).getByLabel("State", { exact: true }).selectOption({ label: "Active" });
      await read;
      await expect(page).toHaveURL(/\/workspace\/brokerage-agreements\?status=ACTIVE$/);
      const row = rowOf(page);
      await expect(row).toHaveCount(1, { timeout: 20_000 });
      return row;
    }

    // The assigned Sale lists the active agreements and reads the chain's row with its answer at the read.
    const row = await activeAgreements(sale);
    await expect(row.getByRole("link")).toHaveText(/^.+$/);
    await expect(row.getByText("Active", { exact: true })).toBeVisible();
    if (beforeStart) {
      await expect(row.getByText("Version 2: Activated", { exact: true })).toBeVisible();
      await expect(row.getByText("Sunvibe may not advertise this unit now:", { exact: true })).toBeVisible();
      await expect(row.getByText("Advertising starts on 1 Jan 2027.", { exact: true })).toBeVisible();
    } else {
      await expect(row.getByText("Version 2: In effect", { exact: true })).toBeVisible();
      await expect(row.getByText("Sunvibe may advertise this unit until the end of 31 Dec 2027.", { exact: true })).toBeVisible();
    }

    // "Ends within the next 30 days" keeps the row only in the last 30 days of its period. The box mirrors the address, so
    // it changes only once the new address is in place: it is clicked and the address awaited, as clickStatusBox does for
    // the lead list; check() and uncheck() read it right after the click and fail.
    const ending = mainArea(sale).getByRole("checkbox", { name: "Ends within the next 30 days", exact: true });
    const endingRead = listRead(sale, true);
    await ending.click();
    await endingRead;
    await expect(sale).toHaveURL(/\?status=ACTIVE&ending=1$/);
    await expect(ending).toBeChecked();
    await expect(mainArea(sale).getByText("Loading agreements…", { exact: true })).toHaveCount(0, { timeout: 20_000 });
    await expect(rowOf(sale)).toHaveCount(endsSoon ? 1 : 0);

    // Unticked again, the row opens the agreement page; its history names who acted, the owner never by name.
    const allRead = listRead(sale, false);
    await ending.click();
    await allRead;
    await expect(sale).toHaveURL(/\/workspace\/brokerage-agreements\?status=ACTIVE$/);
    await expect(ending).not.toBeChecked();
    await expect(rowOf(sale)).toHaveCount(1, { timeout: 20_000 });
    await rowOf(sale).getByRole("link").click();
    await expect(sale).toHaveURL(new RegExp(`${agreementPath}$`), { timeout: 20_000 });
    const history = mainArea(sale).getByRole("region", { name: "History", exact: true });
    await button(history, "Show history").click({ timeout: 20_000 });
    const event = (text: string): Locator => history.getByRole("listitem").filter({ has: sale.getByText(text, { exact: true }) });
    await expect(event("Activated")).toHaveCount(1, { timeout: 20_000 });
    await expect(event("Activated").getByText(fixture.admin.name, { exact: true })).toBeVisible();
    await expect(event("Signed agreement recorded")).toHaveCount(1);
    await expect(event("Signed agreement recorded").getByText(fixture.sale.name, { exact: true })).toBeVisible();
    await expect(event("Agreement drafted")).toHaveCount(1);
    await expect(history.getByText("The rent is too low.")).toHaveCount(0);
    // The owner's signatory on the paper is not named either (BR-17).
    await expect(history.getByText("E2E Owner")).toHaveCount(0);
    await expect(button(history, "Hide history")).toBeVisible();

    // A manager (the leader account) sees the same row.
    const leaderContext = await newStaffContext(browser);
    try {
      const leader = await leaderContext.newPage();
      await signInAs(leader, "SALE_LEADER");
      await expectSignedInAccount(leader);
      await leader.getByRole("link", { name: T.openWorkspace }).click();
      await expectListPage(leader);
      const leaderRow = await activeAgreements(leader);
      await expect(leaderRow.getByText("Active", { exact: true })).toBeVisible();
      await expect(leaderRow.getByText(beforeStart ? "Version 2: Activated" : "Version 2: In effect", { exact: true })).toBeVisible();
    } finally {
      await leaderContext.close();
    }
  });

  test("agreementPhotoConsent_saleRecordsInteriorWithdrawal_sectionAndHistory (PE-1, brokerage-agreement US-7 AC-1, AC-3, AC-4, BR-17)", async () => {
    // The agreement the chain activated above (version 2, signed today, its interior photos allowed and its exterior ones
    // not), open on the Sale's side with its history shown. The owner said by phone, today, that the interior photos must
    // go. What the page shows follows today's date in Vietnam as the tests above read it; once the period has passed the
    // test fails with the same message, never skips. No login, no owner POST: the header's budget is unchanged. It leaves
    // the Sale on this page, where the stop test starts.
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
    if (today > "2027-12-31") {
      throw new Error(
        "The chain's fixed agreement period (1 Jan 2027 to 31 Dec 2027, set in agreementDraft_fromTheLeadPage_opensItsPage) has passed: move those dates forward before this test can activate the agreement.",
      );
    }
    const beforeStart = today < "2027-01-01";
    const agreement = mainArea(sale);
    const section = agreement.getByRole("region", { name: "Photo permission", exact: true });
    const source = "The owner called the office.";

    // The assigned Sale records it: only the interior and common areas, today, by phone. A double click sends one request.
    await expect(section.getByText("No withdrawal recorded.", { exact: true })).toBeVisible({ timeout: 20_000 });
    await button(section, "Record a withdrawal").click();
    const dialog = sale.getByRole("dialog", { name: "Record a photo withdrawal", exact: true });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("radio", { name: "Interior and common areas", exact: true }).check();
    await expect(dialog.getByLabel("Reported on", { exact: true })).toHaveValue(today);
    await dialog.getByLabel("How the owner said it", { exact: true }).selectOption({ label: "Phone call" });
    await dialog.getByLabel("Source (who reported it and how)", { exact: true }).fill(source);
    const calls = recordApiCalls(sale);
    await button(dialog, "Record the withdrawal").dblclick();
    await expect(dialog).toHaveCount(0, { timeout: 20_000 });

    // The page read again: the record with its source, and the agreement still active.
    await expect(
      section.getByText(/^Interior and common areas withdrawn \(told by a phone call on .+\)\. Recorded on .+\.$/),
    ).toBeVisible({ timeout: 20_000 });
    await expect(section.getByText(`Source: ${source}`, { exact: true })).toBeVisible();
    await expect(section.getByRole("listitem")).toHaveCount(1);
    expect(calls.filter((call) => call.method === "POST" && call.url.pathname.endsWith("/photo-consent-withdrawals"))).toHaveLength(1);
    await expect(agreement.locator("dl").first().getByRole("definition").first()).toHaveText("Active");

    // Before its start the unit may not be advertised for the same one reason as before; once in effect, with no photo.
    const panel = agreement.getByRole("region", { name: "Advertising", exact: true });
    if (beforeStart) {
      await expect(panel).toHaveText(
        ["Advertising", "Sunvibe may not advertise this unit now:", "Advertising starts on 1 Jan 2027."].join(""),
      );
    } else {
      await expect(panel.getByText("No public photos", { exact: true })).toBeVisible();
    }

    // The history stayed open over the read: one row with the Sale's name, and no source in it (BR-17).
    const history = agreement.getByRole("region", { name: "History", exact: true });
    const event = history
      .getByRole("listitem")
      .filter({ has: sale.getByText("Photo permission withdrawn or narrowed", { exact: true }) });
    await expect(event).toHaveCount(1, { timeout: 20_000 });
    await expect(event.getByText(fixture.sale.name, { exact: true })).toBeVisible();
    await expect(history.getByText(source)).toHaveCount(0);
  });

  test("agreementStop_suspendLiftTerminateCancel_staff (E2E-5, brokerage-agreement US-5 AC-2, AC-4, AC-5, US-1 AC-5)", async () => {
    // The agreement the chain activated above (version 2, 1 Jan 2027 to 31 Dec 2027, set in
    // agreementDraft_fromTheLeadPage_opensItsPage), open on the Sale's side. The manager is the chain's admin page (E2E
    // Admin: a manager who is not the lead's assignee, so it may suspend and lift, brokerage-agreement S8-D6); the Sale
    // (the assignee) ends it as a let unit and cancels a new draft (S8-D5, S8-D7). The lines
    // follow today's date in Vietnam as the tests above read it; once that period has passed the test fails with the same
    // message, never skips. No login, no owner POST (E05S8-P14): the header's budget is unchanged.
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
    if (today > "2027-12-31") {
      throw new Error(
        "The chain's fixed agreement period (1 Jan 2027 to 31 Dec 2027, set in agreementDraft_fromTheLeadPage_opensItsPage) has passed: move those dates forward before this test can activate the agreement.",
      );
    }
    const beforeStart = today < "2027-01-01";
    const agreementPath = new URL(sale.url()).pathname;
    /** The agreement's state: the first value of the page's header. */
    const status = (page: Page): Locator => mainArea(page).locator("dl").first().getByRole("definition").first();
    const panel = (page: Page): Locator => mainArea(page).getByRole("region", { name: "Advertising", exact: true });
    const stopSection = (page: Page): Locator => mainArea(page).getByRole("region", { name: "Agreement state", exact: true });
    const versionItem = (page: Page, number: number): Locator =>
      mainArea(page)
        .getByRole("region", { name: "Versions", exact: true })
        .getByRole("listitem")
        .filter({ has: page.getByRole("heading", { level: 3, name: `Version ${number}`, exact: true }) });

    // 1. The manager suspends it for a complaint: the header, the advertising answer and the stop line say so.
    await admin.goto(agreementPath);
    await expect(status(admin)).toHaveText("Active", { timeout: 20_000 });
    await expect(button(stopSection(admin), "Suspend")).toBeVisible();
    await button(stopSection(admin), "Suspend").click();
    const suspendDialog = admin.getByRole("dialog", { name: "Suspend the agreement", exact: true });
    await expect(suspendDialog).toBeVisible();
    await suspendDialog.getByLabel("Reason", { exact: true }).selectOption({ label: "A complaint" });
    await expect(button(suspendDialog, "Suspend")).toBeVisible();
    await button(suspendDialog, "Suspend").click();
    await expect(suspendDialog).toHaveCount(0, { timeout: 20_000 });
    await expect(status(admin)).toHaveText("Suspended", { timeout: 20_000 });
    await expect(panel(admin).getByText("Sunvibe may not advertise this unit now:", { exact: true })).toBeVisible();
    await expect(panel(admin).getByText("The agreement is suspended.", { exact: true })).toBeVisible();
    await expect(stopSection(admin).getByText(/^Suspended since .+: a complaint\.$/)).toBeVisible();

    // 2. The same manager, still not the assignee, lifts it with a reason: active again, with the answer of its period.
    await expect(button(stopSection(admin), "Lift the suspension")).toBeVisible();
    await button(stopSection(admin), "Lift the suspension").click();
    const releaseDialog = admin.getByRole("dialog", { name: "Lift the suspension", exact: true });
    await expect(releaseDialog).toBeVisible();
    await releaseDialog.getByLabel("Reason for lifting it", { exact: true }).fill("The complaint was checked with the owner.");
    await expect(button(releaseDialog, "Lift")).toBeVisible();
    await button(releaseDialog, "Lift").click();
    await expect(releaseDialog).toHaveCount(0, { timeout: 20_000 });
    await expect(status(admin)).toHaveText("Active", { timeout: 20_000 });
    await expect(
      panel(admin).getByText(
        beforeStart ? "Advertising starts on 1 Jan 2027." : "Sunvibe may advertise this unit until the end of 31 Dec 2027.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(stopSection(admin).getByText(/^Suspended .+ to .+: a complaint\. Lifted: The complaint was checked with the owner\.$/)).toBeVisible();

    // 3. The Sale ends it: the unit is let, reported today, the tenant's introducer not known.
    await sale.goto(agreementPath);
    await expect(status(sale)).toHaveText("Active", { timeout: 20_000 });
    await expect(button(stopSection(sale), "End the agreement")).toBeVisible();
    await button(stopSection(sale), "End the agreement").click();
    const endDialog = sale.getByRole("dialog", { name: "End the agreement", exact: true });
    await expect(endDialog).toBeVisible();
    await endDialog.getByRole("radio", { name: "The unit is let", exact: true }).check();
    await expect(endDialog.getByLabel("Reported on", { exact: true })).toHaveValue(today);
    await endDialog.getByLabel("Tenant introduced by Sunvibe", { exact: true }).selectOption({ label: "Not known" });
    await expect(button(endDialog, "End the agreement")).toBeVisible();
    await button(endDialog, "End the agreement").click();
    await expect(endDialog).toHaveCount(0, { timeout: 20_000 });
    await expect(status(sale)).toHaveText("Terminated", { timeout: 20_000 });
    await expect(panel(sale).getByText("The agreement has ended.", { exact: true })).toBeVisible();
    // Before its start the activated version is cancelled with the agreement; once in effect it ended with it (S8-D3).
    await expect(versionItem(sale, 2).getByText(beforeStart ? "Cancelled" : "Ended with the agreement", { exact: true })).toBeVisible();
    await expect(
      stopSection(sale).getByText(/^Ended on .+: the unit is let \(reported on .+; tenant introduced by Sunvibe: not known\)\.$/),
    ).toBeVisible();
    await expect(stopSection(sale).getByRole("button")).toHaveCount(0);

    const history = mainArea(sale).getByRole("region", { name: "History", exact: true });
    await button(history, "Show history").click({ timeout: 20_000 });
    const event = (text: string): Locator => history.getByRole("listitem").filter({ has: sale.getByText(text, { exact: true }) });
    for (const text of ["Suspended", "Suspension lifted", "Terminated"]) await expect(event(text)).toHaveCount(1, { timeout: 20_000 });
    // A history row holds no reason (brokerage-agreement BR-17, S8-D10).
    await expect(history.getByText(/complaint|not known/i)).toHaveCount(0);

    // 5. The unit's slot is free (BR-1): the Sale drafts a new agreement from the lead page and cancels it.
    await sale.goto(`/workspace/owner-leads/${L15.id}`);
    const unit = mainArea(sale).getByRole("region", { name: "Agreement eligibility", exact: true }).getByRole("listitem");
    await expect(button(unit, "Draft an agreement")).toBeVisible({ timeout: 20_000 });
    await button(unit, "Draft an agreement").click();
    const draftDialog = sale.getByRole("dialog", { name: "Draft an agreement", exact: true });
    await expect(draftDialog).toBeVisible();
    await draftDialog.getByLabel("Start date", { exact: true }).fill("2027-01-01");
    await draftDialog.getByLabel("End date", { exact: true }).fill("2027-12-31");
    await expect(button(draftDialog, "Create the draft")).toBeVisible();
    await button(draftDialog, "Create the draft").click();
    await expect(sale).toHaveURL(/\/workspace\/brokerage-agreements\/[0-9A-Z]{26}$/, { timeout: 20_000 });
    expect(new URL(sale.url()).pathname).not.toBe(agreementPath);
    await expect(status(sale)).toHaveText("Drafting", { timeout: 20_000 });
    await expect(button(stopSection(sale), "Cancel the agreement")).toBeVisible();
    await button(stopSection(sale), "Cancel the agreement").click();
    const cancelDialog = sale.getByRole("dialog", { name: "Cancel the agreement", exact: true });
    await expect(cancelDialog.getByText("Cancel this agreement? It never took effect; this cannot be undone.", { exact: true })).toBeVisible();
    await expect(button(cancelDialog, "Cancel the agreement")).toBeVisible();
    await button(cancelDialog, "Cancel the agreement").click();
    await expect(cancelDialog).toHaveCount(0, { timeout: 20_000 });
    await expect(status(sale)).toHaveText("Cancelled", { timeout: 20_000 });
    await expect(stopSection(sale).getByText(/^Cancelled on .+\.$/)).toBeVisible();
  });

  test("eligibility_leadWithoutIntake_noneAndE1Lines (UD-8, UD-1, brokerage-agreement US-1 AC-1, E-1)", async () => {
    // L1: the seed completes no intake, and no spec of the chain completes one on it.
    await admin.goto(fixture.lead(1).path);
    const eligibility = mainArea(admin).getByRole("region", { name: "Agreement eligibility", exact: true });
    await expect(eligibility.getByText("This lead has no completed intake yet.", { exact: true })).toBeVisible({
      timeout: 20_000,
    });
    await expect(eligibility.getByText(E1, { exact: true })).toBeVisible();
    await expect(eligibility.getByRole("listitem")).toHaveCount(0);
  });

  // Listing publication (listing-publish E06-S1, E2E-1 and E2E-2): an agreement in effect on the run date, then its listing.
  // Its dates follow the run date in Vietnam (E06S1-D13, SV-326 (2)), so these tests never meet a passed period. No login:
  // the chain's three pages. No owner POST: the Sale records the signed paper of E2E-1 (brokerage-agreement S11-D3).

  /** `date` (yyyy-mm-dd) plus `months` calendar months, the day clamped to the last day of the month it lands in. */
  function plusMonths(date: string, months: number): string {
    const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
    const first = new Date(Date.UTC(year, month - 1 + months, 1));
    const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    first.setUTCDate(Math.min(day, lastDay));
    return first.toISOString().slice(0, 10);
  }

  /** The page of the agreement E2E-1 activates; E2E-2 creates its listing. */
  let listingAgreementPath = "";

  test("listingAgreement_inEffectFromToday_activated (E2E-1, PLAN8-D3 (2), SV-326 (2))", async () => {
    // L15's unit is free again: the chain's agreement ended and its next draft was cancelled (the stop test above). The Sale
    // drafts from today to today + 6 months, completes the terms and the fee policy, locks version 1 with the chain's
    // inputs and records its signed paper, signed today; no owner POST is made. The chain's admin (not the assignee,
    // author of no version, not its recorder) activates it, so it is in effect at once.
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
    const start = today;
    const end = plusMonths(today, 6);

    // The draft, from the lead page.
    await sale.goto(`/workspace/owner-leads/${L15.id}`);
    const unit = mainArea(sale).getByRole("region", { name: "Agreement eligibility", exact: true }).getByRole("listitem");
    await expect(button(unit, "Draft an agreement")).toBeVisible({ timeout: 20_000 });
    await button(unit, "Draft an agreement").click();
    const draftDialog = sale.getByRole("dialog", { name: "Draft an agreement", exact: true });
    await expect(draftDialog).toBeVisible();
    await draftDialog.getByLabel("Start date", { exact: true }).fill(start);
    await draftDialog.getByLabel("End date", { exact: true }).fill(end);
    await expect(button(draftDialog, "Create the draft")).toBeVisible();
    await button(draftDialog, "Create the draft").click();
    await expect(sale).toHaveURL(/\/workspace\/brokerage-agreements\/[0-9A-Z]{26}$/, { timeout: 20_000 });
    listingAgreementPath = new URL(sale.url()).pathname;
    const agreement = mainArea(sale);
    await expect(agreement.getByText("Drafting", { exact: true })).toBeVisible({ timeout: 20_000 });

    // The terms and the consent, from the survey values as agreementTerms_editWithSurveyValues_savedAndReadOnly enters them.
    const proposal = {
      terms: {
        monthlyRent: { amount: 8000000, currency: "VND", unit: "MONTH" },
        deposit: null,
        minimumTermMonths: 12,
        paymentPeriodMonths: 1,
        mandatoryFees: [{ name: "Điện", basis: "AMOUNT", amount: 3500, currency: "VND", chargeUnit: "PER_KWH" }],
      },
      sources: [
        { field: "monthlyRent", source: "OWNER_STATED", date: "2026-11-10" },
        { field: "minimumTermMonths", source: "OBSERVED_ON_SITE", date: "2026-11-09" },
        { field: "paymentPeriodMonths", source: "OBSERVED_ON_SITE", date: "2026-11-09" },
        { field: "mandatoryFees[0]", source: "OBSERVED_ON_SITE", date: "2026-11-09" },
      ],
    };
    await sale.route(SURVEY_TERMS, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(proposal) }),
    );
    await button(agreement, "Edit the draft").click({ timeout: 20_000 });
    const survey = agreement.getByRole("region", { name: "Survey reference", exact: true });
    await expect(survey.getByText("Said by the owner", { exact: true })).toBeVisible({ timeout: 20_000 });
    await button(survey, "Use the survey values").click();
    await expect(agreement.getByLabel("Monthly rent (VND)", { exact: true })).toHaveValue("8000000");
    await sale.unrouteAll({ behavior: "wait" });
    await agreement.getByLabel("Interior and common areas", { exact: true }).selectOption({ label: "Yes" });
    await agreement.getByLabel("Deposit", { exact: true }).selectOption({ label: "Months of rent" });
    await agreement.getByLabel("Value", { exact: true }).fill("2");
    await button(agreement, "Add a fee").click();
    await agreement.getByLabel("Fee name", { exact: true }).nth(1).fill("Nước");
    await agreement.getByLabel("Basis", { exact: true }).nth(1).selectOption({ label: "Provider's rate" });
    await button(agreement, "Save the draft").click();
    await expect(agreement.getByRole("heading", { name: "Editing the draft", exact: true })).toHaveCount(0, { timeout: 20_000 });
    await expect(agreement.getByText("8,000,000 VND per month", { exact: true })).toBeVisible({ timeout: 20_000 });

    // The fee policy, as agreementLock_feePolicyThenLock_awaitingTheSignedAgreement enters it.
    await button(agreement, "Edit the draft").click();
    await agreement.getByLabel("How the fee is set", { exact: true }).selectOption({ label: "Percentage of one month's rent" });
    await expect(agreement.getByLabel("Lease term from (months)", { exact: true })).toHaveValue("1");
    await agreement.getByLabel("Percentage of one month's rent (%)", { exact: true }).fill("50");
    await button(agreement, "Add a tier").click();
    await agreement.getByLabel("Lease term from (months)", { exact: true }).nth(1).fill("12");
    await agreement.getByLabel("Percentage of one month's rent (%)", { exact: true }).nth(1).fill("100");
    await agreement.getByLabel("Payment due (days after the lease is signed)", { exact: true }).fill("7");
    await agreement.getByLabel("Lease renewed with the same tenant", { exact: true }).selectOption({ label: "No fee" });
    await agreement.getByLabel("If the lease ends early", { exact: true }).selectOption({ label: "No refund" });
    await agreement.getByLabel("Protection period (days after this agreement ends)", { exact: true }).fill("90");
    await button(agreement, "Save the draft").click();
    await expect(agreement.getByRole("heading", { name: "Editing the draft", exact: true })).toHaveCount(0, { timeout: 20_000 });
    await expect(
      agreement.getByText("From a lease term of 12 months: 100% of one month's rent", { exact: true }),
    ).toBeVisible({ timeout: 20_000 });

    // Locked for signing.
    const sendDialog = sale.getByRole("dialog", { name: "Lock this version for signing", exact: true });
    await expect(button(agreement, "Lock for signing")).toBeVisible();
    await button(agreement, "Lock for signing").click();
    await expect(sendDialog).toContainText("Version 1 is locked to be signed on paper with the owner of this unit.");
    await expect(button(sendDialog, "Lock")).toBeVisible();
    await button(sendDialog, "Lock").click();
    await expect(sendDialog).toHaveCount(0, { timeout: 20_000 });
    await expect(agreement.getByText("Awaiting the signed agreement", { exact: true })).toBeVisible({ timeout: 20_000 });

    // The Sale records the signed paper, signed today (the steps of agreementPaper_notSignedNewDraftRecorded_awaitingActivation).
    const signed = agreement.getByRole("region", { name: "Signed agreement", exact: true });
    await expect(signed).toBeVisible();
    await expect(button(signed, "Record the signed agreement")).toBeVisible();
    await button(signed, "Record the signed agreement").click();
    const recordDialog = sale.getByRole("dialog", { name: "Record the signed agreement", exact: true });
    await expect(recordDialog).toBeVisible();
    await recordDialog.getByLabel("Document number", { exact: true }).fill("HDMG-E2E/002");
    await recordDialog.getByLabel("Signing date", { exact: true }).fill(today);
    await recordDialog.getByLabel("Owner's signatory", { exact: true }).fill("E2E Owner");
    await recordDialog.getByLabel("Sunvibe's signatory: name", { exact: true }).fill("E2E Signatory");
    await recordDialog.getByLabel("Sunvibe's signatory: title", { exact: true }).fill("Director");
    await recordDialog.getByRole("checkbox", { name: "I make the statement above for version 1.", exact: true }).check();
    await expect(button(recordDialog, "Record")).toBeEnabled();
    await button(recordDialog, "Record").click();
    await expect(recordDialog).toHaveCount(0, { timeout: 20_000 });
    await expect(agreement.getByText("Awaiting activation", { exact: true })).toBeVisible({ timeout: 20_000 });

    // The admin activates it, with the time of the call, as agreementActivation_managerActivates_advertisingAnswer does.
    await admin.goto(listingAgreementPath);
    const page = mainArea(admin);
    const section = page.getByRole("region", { name: "Activation", exact: true });
    await expect(section).toBeVisible({ timeout: 20_000 });
    await section
      .getByLabel("Time of the call", { exact: true })
      .fill(new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 16));
    await section.getByRole("checkbox", { name: "I make the statement above.", exact: true }).check();
    await expect(button(section, "Activate")).toBeEnabled();
    await button(section, "Activate").click();
    await expect(section).toHaveCount(0, { timeout: 20_000 });

    // Active and in effect from today: Sunvibe may advertise the unit until the end date.
    await expect(page.getByText("Active", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("In effect", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Advertising", exact: true }).getByText(/^Sunvibe may advertise this unit until the end of .+\.$/),
    ).toBeVisible();
  });

  test("listingCreate_fromTheAgreementPage_unpublishedWithDraft (E2E-2, listing-publish US-1 AC-1 to AC-4, E-2)", async () => {
    // The agreement E2E-1 activated: the Sale, the lead's assignee, creates its listing from the agreement page.
    expect(listingAgreementPath).toMatch(/^\/workspace\/brokerage-agreements\/[0-9A-Z]{26}$/);
    const LISTING_PAGE = /\/workspace\/listings\/[0-9A-Z]{26}$/;
    const CODE_HEADING = /^Listing TD-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/;
    const listingSection = (page: Page): Locator => mainArea(page).getByRole("region", { name: "Listing", exact: true });

    await sale.goto(listingAgreementPath);
    const section = listingSection(sale);
    await expect(section.getByText("No listing for this agreement yet.", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(button(section, "Create a listing")).toBeVisible();

    // A double click sends one create and lands on the listing's page.
    const calls = recordApiCalls(sale);
    await button(section, "Create a listing").dblclick();
    await expect(sale).toHaveURL(LISTING_PAGE, { timeout: 20_000 });
    const listingUrl = new URL(sale.url()).pathname;
    expect(calls.filter((call) => call.method === "POST" && call.url.pathname === "/api/v1/staff/listings")).toHaveLength(1);

    const listing = mainArea(sale);
    const heading = listing.getByRole("heading", { level: 1 });
    await expect(heading).toHaveText(CODE_HEADING, { timeout: 20_000 });
    const title = (await heading.textContent()) ?? "";
    await expect(listing.getByText("Unpublished", { exact: true })).toBeVisible();
    const revisions = listing.getByRole("region", { name: "Revisions", exact: true });
    await expect(revisions.getByText("Revision 1", { exact: true })).toBeVisible();
    await expect(revisions.getByText("Draft", { exact: true })).toBeVisible();
    await expect(listing.getByText("Only the live revision can be public, and only while every display condition holds.", { exact: true })).toBeVisible();

    // Back on the agreement, the section lists the listing and offers no create.
    await listing.getByRole("link", { name: "Open the agreement", exact: true }).click();
    await expect(sale).toHaveURL(new RegExp(`${listingAgreementPath}$`), { timeout: 20_000 });
    const row = listingSection(sale).getByRole("listitem").filter({ has: sale.getByText(title, { exact: true }) });
    await expect(row).toHaveCount(1, { timeout: 20_000 });
    await expect(row.getByRole("link", { name: "Open", exact: true })).toBeVisible();
    await expect(button(listingSection(sale), "Create a listing")).toHaveCount(0);

    // The admin's page of the agreement lists the same listing with no create, and opens the same page.
    await admin.goto(listingAgreementPath);
    const adminRow = listingSection(admin).getByRole("listitem").filter({ has: admin.getByText(title, { exact: true }) });
    await expect(adminRow).toHaveCount(1, { timeout: 20_000 });
    await expect(button(listingSection(admin), "Create a listing")).toHaveCount(0);
    await adminRow.getByRole("link", { name: "Open", exact: true }).click();
    await expect(admin).toHaveURL(new RegExp(`${listingUrl}$`), { timeout: 20_000 });
    await expect(mainArea(admin).getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible({ timeout: 20_000 });
  });

  // Drafting a listing revision (listing-publish E06-S2, RD-14), on the listing E2E-2 created: its Draft 1 is filled, refused
  // for a phone number, submitted, withdrawn, and a new Draft 2 is started. The Sale is already signed in; no owner POST and
  // no rate-limited path (E06S2-P13), so the header's counts are unchanged. The texts hold no digits but the refused phone
  // number, and none of listing BR-11's words.
  const REVISION_TITLE = "Phòng trọ gần trường";
  const REVISION_DESCRIPTION =
    "Phòng rộng rãi, thoáng mát, có cửa sổ lớn nhìn ra vườn cây. Gần chợ, trường học và bến xe buýt. Khu phố yên tĩnh, sạch sẽ.";
  const PROBLEMS = "What still stops a submission:";

  /** The "Current revision" region of the listing E2E-2 created, reached from its agreement's page (E06S2-P13). */
  async function openRevisionPanel(page: Page): Promise<Locator> {
    expect(listingAgreementPath).toMatch(/^\/workspace\/brokerage-agreements\/[0-9A-Z]{26}$/);
    await page.goto(listingAgreementPath);
    const row = mainArea(page).getByRole("region", { name: "Listing", exact: true }).getByRole("listitem");
    await expect(row).toHaveCount(1, { timeout: 20_000 });
    await row.getByRole("link", { name: "Open", exact: true }).click();
    await expect(page).toHaveURL(/\/workspace\/listings\/[0-9A-Z]{26}$/, { timeout: 20_000 });
    return mainArea(page).getByRole("region", { name: "Current revision", exact: true });
  }

  /**
   * Ticks every box of "Confirm each check": the seven of checklist version 2 (listing-publish E06-S13, BR-6).
   * `beforeEachTick` runs before each box.
   */
  async function tickEveryCheck(decision: Locator, beforeEachTick?: () => Promise<void>): Promise<void> {
    const checks = decision.getByRole("group", { name: "Confirm each check", exact: true }).getByRole("checkbox");
    await expect(checks).toHaveCount(7);
    for (const check of await checks.all()) {
      await beforeEachTick?.();
      await check.check();
    }
  }

  test("revisionDraft_partialSaveAndTerms_keptOnReload (RD-14, RD-1, RD-3, listing-publish US-2 AC-1 to AC-3)", async () => {
    expect(REVISION_TITLE).toHaveLength(20);
    const panel = await openRevisionPanel(sale);
    const titleField = panel.getByLabel("Title", { exact: true });
    await expect(titleField).toHaveValue("", { timeout: 20_000 });
    const problems = panel.getByRole("list", { name: PROBLEMS, exact: true });
    await expect(problems.getByText("Add a title.", { exact: true })).toBeVisible();

    // A partial save: the title only.
    await titleField.fill(REVISION_TITLE);
    await button(panel, "Save draft").click();
    await expect(problems.getByText("Add a title.", { exact: true })).toHaveCount(0, { timeout: 20_000 });

    // Kept on reload, with what still stops a submission.
    await sale.reload();
    await expect(panel.getByLabel("Title", { exact: true })).toHaveValue(REVISION_TITLE, { timeout: 20_000 });
    await expect(problems.getByRole("listitem")).toHaveCount(2);
    await expect(problems.getByText("Add a description.", { exact: true })).toBeVisible();
    await expect(problems.getByText("Take a terms snapshot.", { exact: true })).toBeVisible();

    // The terms snapshot of the version in effect, shown read-only.
    const terms = panel.getByRole("region", { name: "Terms", exact: true });
    await expect(terms.getByText("No terms snapshot yet.", { exact: true })).toBeVisible();
    const inEffect = terms.getByRole("radio", { name: "Terms in effect", exact: true });
    await expect(inEffect).toBeVisible({ timeout: 20_000 });
    await inEffect.check();
    await button(terms, "Take this snapshot").click();
    const snapshot = terms.getByRole("list", { name: "Terms in effect", exact: true });
    await expect(snapshot).toBeVisible({ timeout: 20_000 });
    await expect(snapshot.getByText(/^Rent: /)).toBeVisible();
    await expect(terms.getByText("No terms snapshot yet.", { exact: true })).toHaveCount(0);
    await expect(problems.getByRole("listitem")).toHaveCount(1);
  });

  // The photos of a Draft (listing-publish E06-S11, E06-S13, spec 9.5), on that Draft and E2E-1's agreement (interior Yes,
  // exterior No): the Sale uploads an interior photo, which is checked, becomes ready (E06-S12) and shows its image, is
  // refused an exterior one, makes the first the cover and removes it, then is refused a survey photo, so the submissions
  // below meet no photo. The listing photos are drawn in the page; the survey photo is the file survey-media.spec.ts uploaded
  // earlier in the same run. No owner POST, so the header's counts are unchanged. The API of this suite runs with listing
  // uploads and their processing on; it serves the images unless told otherwise.
  const COVER_PROBLEM = "Choose a cover photo.";
  const SURVEY_PHOTO = path.join(__dirname, "..", "fixtures", "media", "gps-exif.jpg");

  type DrawnPhoto = { name: string; mimeType: string; buffer: Buffer };

  /** A JPEG of one colour, drawn in the page. */
  async function drawnPhoto(page: Page, color: string): Promise<DrawnPhoto> {
    const dataUrl = await page.evaluate((fill) => {
      const canvas = document.createElement("canvas");
      canvas.width = 960;
      canvas.height = 720;
      const context = canvas.getContext("2d");
      if (context === null) return "";
      context.fillStyle = fill;
      context.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.9);
    }, color);
    expect(dataUrl).toMatch(/^data:image\/jpeg;base64,/);
    return { name: "drawn.jpg", mimeType: "image/jpeg", buffer: Buffer.from(dataUrl.split(",")[1] ?? "", "base64") };
  }

  /** Fills the open "Add photo" form with a file, drawn or by its path, taken today by the signed-in Sale, and sends it. */
  async function uploadPhoto(photos: Locator, space: string, file: DrawnPhoto | string): Promise<void> {
    await photos.getByLabel("Photo file", { exact: true }).setInputFiles(file);
    // The caller is the photographer unless they choose someone else.
    await expect(photos.getByRole("combobox", { name: "Photographer", exact: true })).toHaveValue(fixture.sale.id, { timeout: 20_000 });
    await photos.getByLabel("Capture date", { exact: true }).fill(vietnamToday());
    await photos.getByRole("combobox", { name: "Space", exact: true }).selectOption({ label: space });
    for (const statement of [
      "The photo was taken at this unit.",
      "The unit was empty when the photo was taken.",
      "The photo was taken while the photo permission was on.",
    ]) {
      await photos.getByRole("checkbox", { name: statement, exact: true }).check();
    }
    await button(photos, "Upload photo").click();
  }

  /**
   * Opens the "Add photo" form, the page loaded again until the button shows (SV-413, E06-S13 spec 9.5). A page that shows
   * it already is not loaded again: a load spends a refresh of the session.
   */
  async function openAddPhoto(page: Page, photos: Locator): Promise<void> {
    const add = button(photos, "Add photo");
    await expect(async () => {
      if (!(await add.isVisible())) await page.reload();
      await expect(add).toBeVisible({ timeout: 10_000 });
    }).toPass({ intervals: [5_000], timeout: 60_000 });
    await add.click();
  }

  test("revisionPhotos_interiorReceivedExteriorRefusedRemoved (listing-publish US-3 AC-1, AC-2, AC-4, S11-AC-17, E06S11-D17, S13-AC-20, S14-AC-23)", async () => {
    // The intake may open only after a minute of reloads and the photo's check may take another: more than the file's limit.
    test.setTimeout(240_000);
    const panel = await openRevisionPanel(sale);
    const problems = panel.getByRole("list", { name: PROBLEMS, exact: true });
    await expect(problems.getByText("Add a description.", { exact: true })).toBeVisible({ timeout: 20_000 });
    // The description is the only problem: without photos nothing is asked of them (S13-AC-3).
    await expect(problems.getByRole("listitem")).toHaveCount(1);
    const photos = mainArea(sale).getByRole("region", { name: "Photos", exact: true });
    await expect(photos.getByText("This revision has no photos yet.", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(photos.getByText("Interior photos: allowed", { exact: true })).toBeVisible();
    await expect(photos.getByText("Exterior photos: not allowed", { exact: true })).toBeVisible();

    // An interior photo is received, checked and ready without a reload. The revision's problems follow the end of its check
    // by themselves: the missing cover beside the missing description, and no longer that a photo is not ready.
    await openAddPhoto(sale, photos);
    await uploadPhoto(photos, "Living room", await drawnPhoto(sale, "#336699"));
    const photo = photos.getByRole("listitem");
    await expect(photo).toHaveCount(1, { timeout: 20_000 });
    await expect(photo.getByText("Ready", { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(photo.getByText("Living room", { exact: true })).toBeVisible();
    await expect(photo.getByText(`Photographer: ${fixture.sale.name}`, { exact: true })).toBeVisible();
    await expect(photos.getByText("1 of 20 photos", { exact: true })).toBeVisible();
    await expect(problems.getByRole("listitem")).toHaveCount(2, { timeout: 20_000 });
    await expect(problems.getByText(COVER_PROBLEM, { exact: true })).toBeVisible();
    await expect(problems.getByText("Add a description.", { exact: true })).toBeVisible();

    // The tile shows the photo itself, read into the page: a broken or blocked image would have no width of its own.
    const image = photo.getByRole("img", { name: "Living room, photo 1", exact: true });
    await expect(image).toBeVisible({ timeout: 20_000 });
    await expect(image).not.toHaveJSProperty("naturalWidth", 0);

    // An exterior photo is refused with the agreement's reason, and none is added.
    await openAddPhoto(sale, photos);
    await uploadPhoto(photos, "Exterior", await drawnPhoto(sale, "#996633"));
    await expect(photos.getByRole("alert").getByText("The agreement does not allow exterior photos.", { exact: true })).toBeVisible({
      timeout: 20_000,
    });
    await button(photos, "Cancel").click();
    await expect(button(photos, "Upload photo")).toHaveCount(0);
    await expect(photo).toHaveCount(1);

    // The photo becomes the cover, so only the description is still missing. The button is back once the form is closed.
    await button(photos, "Cover and order").click();
    await photos.getByRole("radio", { name: "Cover: Living room, photo 1", exact: true }).check();
    await button(photos, "Save").click();
    await expect(button(photos, "Cover and order")).toBeVisible({ timeout: 20_000 });
    await expect(photo.getByText("Cover", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(problems.getByRole("listitem")).toHaveText(["Add a description."], { timeout: 20_000 });

    // The public preview shows the photo the revision would show, as its cover, by the same image of the page.
    const preview = mainArea(sale).getByRole("region", { name: "Public preview", exact: true });
    await button(preview, "Show the public preview").click();
    const previewImage = preview.getByRole("img", { name: "Photo 1", exact: true });
    await expect(previewImage).toBeVisible({ timeout: 20_000 });
    await expect(previewImage).not.toHaveJSProperty("naturalWidth", 0);
    await expect(preview.getByText("Cover", { exact: true })).toHaveCount(1);
    await expect(preview.getByText("Cover", { exact: true })).toBeVisible();

    // Removed, not as one that breaks the photo rules: no photo is left, and still only the description is missing.
    await button(photos, "Remove photo 1").click();
    await expect(photos.getByText("This revision has no photos yet.", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(problems.getByRole("listitem")).toHaveText(["Add a description."], { timeout: 20_000 });

    // Read again, the preview has no photo either.
    await button(preview, "Read again").click();
    await expect(preview.getByText("No photo of this revision can be shown now.", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(preview.getByRole("img")).toHaveCount(0);
  });

  test("revisionPhotos_surveyPhotoFile_refused (listing-publish E06-S12, spec 9.5)", async () => {
    await openRevisionPanel(sale);
    const photos = mainArea(sale).getByRole("region", { name: "Photos", exact: true });
    await expect(photos.getByText("This revision has no photos yet.", { exact: true })).toBeVisible({ timeout: 20_000 });

    await button(photos, "Add photo").click();
    await uploadPhoto(photos, "Living room", SURVEY_PHOTO);
    await expect(
      photos.getByRole("alert").getByText("This file is a survey photo. Survey photos cannot be used in a listing.", { exact: true }),
    ).toBeVisible({ timeout: 20_000 });

    // None is added.
    await button(photos, "Cancel").click();
    await expect(button(photos, "Upload photo")).toHaveCount(0);
    await expect(photos.getByText("This revision has no photos yet.", { exact: true })).toBeVisible();
    await expect(photos.getByRole("listitem")).toHaveCount(0);
  });

  test("revisionSubmit_phoneInDescription_refusedWithItsRule (RD-14, RD-4, RD-5, listing-publish US-2 AC-4, E-4)", async () => {
    const panel = await openRevisionPanel(sale);
    const descriptionField = panel.getByLabel("Description", { exact: true });
    await expect(panel.getByLabel("Title", { exact: true })).toHaveValue(REVISION_TITLE, { timeout: 20_000 });

    // A description of more than 100 characters holding a dotted phone number, saved: a save checks no machine rule.
    await descriptionField.fill(`${REVISION_DESCRIPTION} Liên hệ 0905.123.456 để xem phòng.`);
    await button(panel, "Save draft").click();
    const problems = panel.getByRole("list", { name: PROBLEMS, exact: true });
    await expect(problems.getByText("The description holds what reads as a phone number.", { exact: true })).toBeVisible({
      timeout: 20_000,
    });

    // The submission is refused with its rule, never quoting the number, and the revision stays a Draft.
    await button(panel, "Submit for review").click();
    const alert = panel.getByRole("alert");
    await expect(alert.getByText("This revision cannot be submitted yet:", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(alert.getByText("The description holds what reads as a phone number.", { exact: true })).toBeVisible();
    await expect(alert).not.toContainText("0905");
    const revisions = mainArea(sale).getByRole("region", { name: "Revisions", exact: true });
    await expect(revisions.getByText("Draft", { exact: true })).toBeVisible();
    await expect(button(panel, "Save draft")).toBeVisible();
  });

  test("revisionSubmit_complete_pendingLockedThenWithdrawn (RD-14, RD-6 to RD-8, listing-publish US-2 AC-4 to AC-6)", async () => {
    const panel = await openRevisionPanel(sale);
    const descriptionField = panel.getByLabel("Description", { exact: true });
    await expect(descriptionField).toHaveValue(/0905\.123\.456/, { timeout: 20_000 });

    // The description without the number, saved: nothing stops the submission.
    await descriptionField.fill(REVISION_DESCRIPTION);
    await button(panel, "Save draft").click();
    await expect(panel.getByRole("list", { name: PROBLEMS, exact: true })).toHaveCount(0, { timeout: 20_000 });

    // Submitted: locked, with no form, and the assigned Sale may withdraw it.
    await button(panel, "Submit for review").click();
    await expect(panel.getByText(/^Submitted .+; the content is locked\.$/)).toBeVisible({ timeout: 20_000 });
    await expect(button(panel, "Save draft")).toHaveCount(0);
    await expect(panel.getByText(REVISION_DESCRIPTION, { exact: true })).toBeVisible();
    const revisions = mainArea(sale).getByRole("region", { name: "Revisions", exact: true });
    await expect(revisions.getByText("Pending review", { exact: true })).toBeVisible({ timeout: 20_000 });

    // Withdrawn after the question: no draft is open.
    await button(panel, "Withdraw").click();
    await expect(panel.getByText("Withdraw this revision? It will be cancelled.", { exact: true })).toBeVisible();
    await button(panel, "Withdraw revision").click();
    await expect(panel.getByText("No draft is open.", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(revisions.getByText("Cancelled", { exact: true })).toBeVisible({ timeout: 20_000 });

    // A new empty Draft 2.
    await button(panel, "Start a new draft").click();
    await expect(revisions.getByText("Revision 2", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(panel.getByLabel("Title", { exact: true })).toHaveValue("", { timeout: 20_000 });
    await expect(panel.getByText("Revision 2: Draft", { exact: true })).toBeVisible();
  });

  // Recording the freshness confirmation (listing-publish E06-S3, US-6 AC-1 to AC-3, AC-6; E06S3-P9, D14), on the listing
  // E2E-2 created: the assigned Sale records contacts on its page, the Draft typed before a record is saved after it, and
  // the list of listings to reconfirm opens from the menu. No owner POST and no rate-limited path, so the header's counts
  // are unchanged. Every recorded date is today in Vietnam, read just before and just after its step, either accepted.
  const FRESHNESS_NONE = "No contact recorded yet. A listing is shown only after a valid confirmation.";
  const PROMPT = /^If the unit has been let, record the termination "The unit is let" on the agreement\./;
  /** Today's Vietnam calendar date (`YYYY-MM-DD`). */
  const vietnamToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  /** A calendar date moved by whole days. */
  const plusDays = (date: string, days: number) => {
    const moved = new Date(`${date}T00:00:00Z`);
    moved.setUTCDate(moved.getUTCDate() + days);
    return moved.toISOString().slice(0, 10);
  };
  /** A calendar date as the page shows it ("Mar 1, 2027"). */
  const shownDate = (date: string) => new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
  let listingCode = "";

  /** Records one contact in the open "Freshness" region and waits until the form has closed. */
  async function recordContact(freshness: Locator, channel: string, outcome: string, answers?: { terms: string; unit: string }) {
    await button(freshness, "Record a contact").click();
    await freshness.getByRole("group", { name: "Channel", exact: true }).getByRole("radio", { name: channel, exact: true }).check();
    await freshness.getByRole("group", { name: "Result", exact: true }).getByRole("radio", { name: outcome, exact: true }).check();
    if (answers !== undefined) {
      await freshness.getByRole("group", { name: /^Does the person letting the unit still let it/ }).getByRole("radio", { name: answers.terms, exact: true }).check();
      await freshness.getByRole("group", { name: /^Did they report no significant change/ }).getByRole("radio", { name: answers.unit, exact: true }).check();
    }
    await button(freshness, "Save contact").click();
    await expect(button(freshness, "Save contact")).toHaveCount(0, { timeout: 20_000 });
  }

  /** Records a valid contact and answers the Vietnam date the page shows for it, read before and after the step. */
  async function recordValidContact(freshness: Locator): Promise<string> {
    const before = vietnamToday();
    await recordContact(freshness, "In person", "Still available", { terms: "Yes", unit: "Yes, no change" });
    const line = freshness.getByText(/^Last valid confirmation: /);
    await expect(line).toBeVisible({ timeout: 20_000 });
    const after = vietnamToday();
    const text = await line.textContent();
    const confirmedOn = [before, after].find((date) => text === `Last valid confirmation: ${shownDate(date)}`);
    expect(confirmedOn, `${text} is today in Vietnam`).toBeDefined();
    return confirmedOn as string;
  }

  test("freshnessRecord_contactsDatesAndPrompt (listing-publish US-6 AC-1, AC-2, AC-6, E06S3-D11, FR-6, FR-15)", async () => {
    await openRevisionPanel(sale);
    const listing = mainArea(sale);
    listingCode = ((await listing.getByRole("heading", { level: 1 }).textContent()) ?? "").replace(/^Listing /, "");
    expect(listingCode).toMatch(/^TD-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    const freshness = listing.getByRole("region", { name: "Freshness", exact: true });
    await expect(freshness.getByText(FRESHNESS_NONE, { exact: true })).toBeVisible({ timeout: 20_000 });

    // "No longer available": the form shows the prompt before saving; after it the panel says the contact is not valid.
    await button(freshness, "Record a contact").click();
    await freshness.getByRole("group", { name: "Channel", exact: true }).getByRole("radio", { name: "Phone call", exact: true }).check();
    await freshness.getByRole("group", { name: "Result", exact: true }).getByRole("radio", { name: "No longer available", exact: true }).check();
    await expect(freshness.getByText(PROMPT)).toBeVisible();
    await button(freshness, "Save contact").click();
    await expect(button(freshness, "Save contact")).toHaveCount(0, { timeout: 20_000 });
    await expect(freshness.getByText("This contact is not a valid confirmation.", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(freshness.getByText(PROMPT)).toBeVisible();
    await expect(freshness.getByRole("link", { name: "Go to the agreement", exact: true })).toHaveAttribute("href", listingAgreementPath);

    // "Still available" with both answers yes: a valid confirmation today, reconfirm from +10 days, valid through +14.
    const confirmedOn = await recordValidContact(freshness);
    await expect(freshness.getByText(`Reconfirm from: ${shownDate(plusDays(confirmedOn, 10))}`, { exact: true })).toBeVisible();
    await expect(freshness.getByText(`Valid through: ${shownDate(plusDays(confirmedOn, 14))}`, { exact: true })).toBeVisible();
    await expect(freshness.getByText("Reconfirmation due", { exact: true })).toHaveCount(0);
    await expect(freshness.getByText("Expired", { exact: true })).toHaveCount(0);
  });

  test("freshnessRecord_draftTypedBeforeRecord_savedAfter (listing-publish E06S3-D12, FR-12)", async () => {
    const panel = await openRevisionPanel(sale);
    const freshness = mainArea(sale).getByRole("region", { name: "Freshness", exact: true });
    const titleField = panel.getByLabel("Title", { exact: true });
    await expect(titleField.or(button(panel, "Start a new draft"))).toBeVisible({ timeout: 20_000 });
    if (await button(panel, "Start a new draft").isVisible()) {
      await button(panel, "Start a new draft").click();
      await expect(titleField).toBeVisible({ timeout: 20_000 });
    }

    // A title typed in the Draft, then a valid contact recorded: the record moves the listing's data version.
    const typed = "Phòng trọ yên tĩnh gần chợ";
    await titleField.fill(typed);
    await recordValidContact(freshness);

    // The save after the record sends the new data version: 200, the panel unlocked again, no 409 sentence.
    const save = sale.waitForResponse(
      (response) =>
        response.request().method() === "PUT" &&
        /^\/api\/v1\/staff\/listings\/[0-9A-Z]{26}\/revisions\/\d+\/content$/.test(new URL(response.url()).pathname),
    );
    await button(panel, "Save draft").click();
    expect((await save).status()).toBe(200);
    await expect(button(panel, "Save draft")).toBeEnabled({ timeout: 20_000 });
    await expect(panel.getByText("Someone changed this listing. It has been reloaded.", { exact: true })).toHaveCount(0);

    await sale.reload();
    await expect(panel.getByLabel("Title", { exact: true })).toHaveValue(typed, { timeout: 20_000 });
  });

  test("reconfirmations_menuAndListPage_withoutThisListing (listing-publish US-6 AC-3, E06S3-D13)", async () => {
    // The menu item leads to the list; this listing was validly confirmed today, so it is not listed.
    expect(listingCode).toMatch(/^TD-/);
    await sale.goto("/workspace/owner-leads");
    const menu = sale.getByRole("navigation", { name: T.menuLabel });
    const item = menu.getByRole("link", { name: T.menuReconfirmations, exact: true });
    await expect(item).toBeVisible({ timeout: 20_000 });
    await item.click();
    await expect(sale).toHaveURL(/\/workspace\/listings\/reconfirmations$/, { timeout: 20_000 });
    const list = mainArea(sale);
    await expect(list.getByRole("heading", { level: 1, name: "Listings to reconfirm", exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(list.getByText("No listing needs reconfirmation.", { exact: true }).or(list.getByRole("list")).first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(list.getByRole("link", { name: listingCode, exact: true })).toHaveCount(0);
  });

  test("listings_menuFilterAndHistoryLink_historyFocused (listing-publish US-7 AC-5, US-10 AC-1, E06S16a-D11, D13)", async () => {
    // The menu item leads to the list, the current link; this listing was validly confirmed today, so "Not due" keeps it.
    expect(listingCode).toMatch(/^TD-/);
    await sale.goto("/workspace/owner-leads");
    const menu = sale.getByRole("navigation", { name: T.menuLabel });
    const item = menu.getByRole("link", { name: T.menuListings, exact: true });
    await expect(item).toBeVisible({ timeout: 20_000 });
    await item.click();
    await expect(sale).toHaveURL(/\/workspace\/listings$/, { timeout: 20_000 });
    await expect(item).toHaveAttribute("aria-current", "page");
    const list = mainArea(sale);
    await expect(list.getByRole("heading", { level: 1, name: "Listings", exact: true })).toBeVisible({ timeout: 20_000 });
    const code = list.getByRole("link", { name: listingCode, exact: true });
    await expect(code).toBeVisible({ timeout: 20_000 });

    // The row on screen must be the filtered read's, not the one that was there before it.
    const filtered = sale.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        response.request().method() === "GET" &&
        url.pathname.endsWith("/api/v1/staff/listings") &&
        url.searchParams.get("reconfirmationDue") === "false"
      );
    });
    await list.getByRole("combobox", { name: "Reconfirmation", exact: true }).selectOption({ label: "Not due" });
    await expect(sale).toHaveURL(/[?&]reconfirmationDue=false(&|$)/, { timeout: 20_000 });
    await filtered;
    await expect(code).toBeVisible({ timeout: 20_000 });
    const listingHref = await code.getAttribute("href");
    expect(listingHref).toMatch(/^\/workspace\/listings\/[0-9A-Z]{26}$/);
    const historyAddress = new RegExp(`${listingHref}#history$`);

    // The History link promises the address and the focus on the History heading, not a place on the screen.
    await list.getByRole("link", { name: `History of ${listingCode}`, exact: true }).click();
    await expect(sale).toHaveURL(historyAddress, { timeout: 20_000 });
    const history = mainArea(sale).getByRole("region", { name: "History", exact: true });
    const heading = history.getByRole("heading", { level: 2, name: "History", exact: true });
    await expect(heading).toBeFocused({ timeout: 20_000 });
    await expect(history.getByText("Listing created", { exact: true })).toBeVisible({ timeout: 20_000 });
    // Every section above "History" has answered: no loading line is left on the page.
    await expect(sale.getByRole("status").filter({ hasText: /^Loading/ })).toHaveCount(0, { timeout: 20_000 });
    await expect(heading).toBeFocused();
    await expect(sale).toHaveURL(historyAddress);
  });

  // The independent review of a submitted revision (listing-publish E06-S4, RV-18, E06S4-P15), on the listing E2E-2
  // created: the SALE completes and submits the open Draft, E2E Admin (neither an author nor the assigned Sale) returns
  // it from "LISTING REVIEWS" after opening the real location, the SALE copies it into a new Draft and submits the copy,
  // and the ADMIN approves it with every check: nothing goes live. Both are already signed in; no owner POST and no
  // rate-limited path, so the header's counts are unchanged. The terms snapshot is taken from the version in effect of
  // E2E-1's agreement, in effect from the run date (SV-326 (2) is the chain's only calendar dependency). The texts hold no
  // digits and none of listing BR-11's words.
  const REVIEW_TITLE = "Phòng trọ sáng sủa gần bến xe";
  const REVIEW_NOTE = "Thêm diện tích phòng và mô tả bếp.";
  /** The fourteenth feature (listing-search E07-S9 spec 3.9, S9-AC-63). */
  const FREE_HOURS = "Free hours: no curfew, nobody watches comings and goings";

  /** The ADMIN opens "LISTING REVIEWS" from the menu and the review of this listing's Pending review revision. */
  async function openReviewFromQueue(page: Page): Promise<Locator> {
    expect(listingCode).toMatch(/^TD-/);
    await page.goto("/workspace/owner-leads");
    const item = page.getByRole("navigation", { name: T.menuLabel }).getByRole("link", { name: T.menuListingReviews, exact: true });
    await expect(item).toBeVisible({ timeout: 20_000 });
    await item.click();
    await expect(page).toHaveURL(/\/workspace\/listings\/reviews$/, { timeout: 20_000 });
    const queue = mainArea(page);
    await expect(queue.getByRole("heading", { level: 1, name: "Listing reviews", exact: true })).toBeVisible({ timeout: 20_000 });
    const row = queue.getByRole("row").filter({ hasText: listingCode });
    await expect(row).toHaveCount(1, { timeout: 20_000 });
    await row.getByRole("link", { name: "Review", exact: true }).click();
    await expect(page).toHaveURL(/\/workspace\/listings\/[0-9A-Z]{26}\/revisions\/\d+\/review$/, { timeout: 20_000 });
    const review = mainArea(page);
    await expect(review.getByRole("heading", { level: 1, name: `Review of listing ${listingCode}`, exact: true })).toBeVisible({
      timeout: 20_000,
    });
    return review;
  }

  test("listingReview_adminReturnsSubmittedRevision_reasonAndNote (RV-18, listing-publish US-4 AC-1 to AC-3)", async () => {
    // The SALE completes the Draft the chain left open: its own title, a description, two features (free hours among
    // them) and the terms in effect.
    const panel = await openRevisionPanel(sale);
    const titleField = panel.getByLabel("Title", { exact: true });
    await expect(titleField).toBeVisible({ timeout: 20_000 });
    await titleField.fill(REVIEW_TITLE);
    await panel.getByLabel("Description", { exact: true }).fill(REVISION_DESCRIPTION);
    await panel.getByRole("checkbox", { name: "Air conditioner", exact: true }).check();
    await panel.getByRole("checkbox", { name: FREE_HOURS, exact: true }).check();
    await button(panel, "Save draft").click();
    const problems = panel.getByRole("list", { name: PROBLEMS, exact: true });
    await expect(problems.getByRole("listitem")).toHaveCount(1, { timeout: 20_000 });
    await expect(problems.getByText("Take a terms snapshot.", { exact: true })).toBeVisible();
    const terms = panel.getByRole("region", { name: "Terms", exact: true });
    const inEffect = terms.getByRole("radio", { name: "Terms in effect", exact: true });
    await expect(inEffect).toBeVisible({ timeout: 20_000 });
    await inEffect.check();
    await button(terms, "Take this snapshot").click();
    await expect(terms.getByRole("list", { name: "Terms in effect", exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(problems).toHaveCount(0, { timeout: 20_000 });
    await button(panel, "Submit for review").click();
    await expect(panel.getByText(/^Submitted .+; the content is locked\.$/)).toBeVisible({ timeout: 20_000 });

    // The ADMIN finds it in the queue and reads it beside its context; the terms equal the version in effect.
    const review = await openReviewFromQueue(admin);
    await expect(review.getByText(/^Revision \d+: Pending review$/)).toBeVisible();
    await expect(
      review.getByRole("region", { name: "Terms check", exact: true }).getByText("The revision's terms equal the version in effect.", { exact: true }),
    ).toBeVisible();
    await expect(review.getByRole("region", { name: "Content", exact: true }).getByText(REVIEW_TITLE, { exact: true })).toBeVisible();
    await expect(review.getByRole("region", { name: "Content", exact: true }).getByText(FREE_HOURS, { exact: true })).toBeVisible();

    // The real location only after asking for it.
    const unit = review.getByRole("region", { name: "Unit", exact: true });
    await expect(unit.getByText("Location in the property", { exact: true })).toHaveCount(0);
    await button(unit, "Show the real location").click();
    await expect(unit.getByText("Location in the property", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(unit.getByText("Unit code", { exact: true })).toHaveCount(2);
    await expect(unit.getByRole("definition").nth(3)).not.toHaveText("");

    // Returned for changes with a reason and a note: recorded, the form gone.
    const decision = review.getByRole("region", { name: "Your decision", exact: true });
    await decision.getByRole("group", { name: "Decision", exact: true }).getByRole("radio", { name: "Return for changes", exact: true }).check();
    await decision.getByRole("checkbox", { name: "Information is missing.", exact: true }).check();
    await decision.getByLabel("Note", { exact: true }).fill(REVIEW_NOTE);
    await button(decision, "Send decision").click();
    await expect(review.getByText("Decision recorded.", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(review.getByRole("region", { name: "Your decision", exact: true })).toHaveCount(0);
    await expect(review.getByText(/^Revision \d+: Needs changes$/)).toBeVisible({ timeout: 20_000 });
  });

  test("listingReview_saleSeesDecisionAndCopies_newDraftKeepsTitle (RV-18, listing-publish US-4 AC-6, US-2 AC-6)", async () => {
    // The SALE's listing page shows the decision with its reason and note; no revision is open.
    const panel = await openRevisionPanel(sale);
    const latest = mainArea(sale).getByRole("region", { name: "Latest review", exact: true });
    await expect(latest.getByText(/^Revision \d+: Needs changes$/)).toBeVisible({ timeout: 20_000 });
    await expect(latest.getByText("Information is missing.", { exact: true })).toBeVisible();
    await expect(latest.getByText(REVIEW_NOTE, { exact: true })).toBeVisible();
    await expect(panel.getByText("No draft is open.", { exact: true })).toBeVisible({ timeout: 20_000 });

    // Copied into a new Draft that keeps the submitted title; the decision stays in sight, without the button.
    await button(latest, "Copy into a new draft").click();
    await expect(panel.getByLabel("Title", { exact: true })).toHaveValue(REVIEW_TITLE, { timeout: 20_000 });
    await expect(panel.getByRole("checkbox", { name: FREE_HOURS, exact: true }), "the copy keeps free hours").toBeChecked();
    await expect(panel.getByText(/^Revision \d+: Draft$/)).toBeVisible();
    await expect(latest.getByText(/^Revision \d+: Needs changes$/)).toBeVisible();
    await expect(button(latest, "Copy into a new draft")).toHaveCount(0);
  });

  test("freshnessRecord_noLongerAvailableBeforeApproval_notAValidConfirmation (listing-publish E06S3-D11, BR-9, BR-11, SV-336)", async () => {
    // The Draft copy stays open and unsubmitted. The latest contact is the valid one of the earlier step, so no
    // "not valid" sentence is shown yet; the earlier confirmation's date is.
    await openRevisionPanel(sale);
    const freshness = mainArea(sale).getByRole("region", { name: "Freshness", exact: true });
    const lastValid = freshness.getByText(/^Last valid confirmation: /);
    await expect(lastValid).toBeVisible({ timeout: 20_000 });
    await expect(freshness.getByText("This contact is not a valid confirmation.", { exact: true })).toHaveCount(0);
    const confirmation = await lastValid.textContent();

    // "No longer available": the latest contact is not a valid confirmation; the earlier valid record is still the last valid one.
    await recordContact(freshness, "Phone call", "No longer available");
    await expect(freshness.getByText("This contact is not a valid confirmation.", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(freshness.getByText(PROMPT)).toBeVisible();
    await expect(lastValid).toHaveText(confirmation as string);
  });

  test("listingReview_adminApprovesResubmitted_listingStaysUnpublished (RV-18, listing-publish US-4 AC-3 to AC-5, BR-6)", async () => {
    // The SALE submits the copy: its content and terms snapshot came with it, so nothing stops the submission.
    const panel = await openRevisionPanel(sale);
    await expect(panel.getByLabel("Title", { exact: true })).toHaveValue(REVIEW_TITLE, { timeout: 20_000 });
    await expect(panel.getByRole("list", { name: PROBLEMS, exact: true })).toHaveCount(0, { timeout: 20_000 });
    await button(panel, "Submit for review").click();
    await expect(panel.getByText(/^Submitted .+; the content is locked\.$/)).toBeVisible({ timeout: 20_000 });

    // The ADMIN approves it: the decision waits until every check shown is ticked.
    const review = await openReviewFromQueue(admin);
    const decision = review.getByRole("region", { name: "Your decision", exact: true });
    await decision.getByRole("group", { name: "Decision", exact: true }).getByRole("radio", { name: "Approve", exact: true }).check();
    const send = button(decision, "Send decision");
    await expect(send).toBeDisabled();
    await tickEveryCheck(decision, () => expect(send).toBeDisabled());
    await expect(send).toBeEnabled();
    await send.click();
    await expect(review.getByText("Decision recorded.", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(review.getByText(/^Revision \d+: Approved$/)).toBeVisible({ timeout: 20_000 });

    // The SALE's page lists the revision Approved; the listing stays Unpublished and nothing of it is public.
    await openRevisionPanel(sale);
    const listing = mainArea(sale);
    await expect(listing.getByRole("region", { name: "Revisions", exact: true }).getByText("Approved", { exact: true })).toBeVisible({
      timeout: 20_000,
    });
    await expect(listing.getByText("Unpublished", { exact: true })).toBeVisible();
    await expect(listing.getByText("Only the live revision can be public, and only while every display condition holds.", { exact: true })).toBeVisible();
  });

  // Putting an approved revision live (listing-publish E06-S6, PL-17, E06S6-D15 point 3, E06S6-P8), on the listing E2E-2
  // created: the revision the ADMIN approved waits while the latest contact is "No longer available"; the SALE's "Put
  // live" is refused with the freshness sentence, and a valid contact puts it live. Then the SALE copies the live
  // revision, changes its title and submits it, and the ADMIN's approval replaces the live revision. Both are already
  // signed in; no owner POST and no rate-limited path, so the header's counts are unchanged. The texts hold no digits and
  // none of listing BR-11's words. Nothing of the listing is public in this slice (E06S6-D14).
  const LIVE_TITLE = "Phòng trọ thoáng mát gần công viên";
  const FRESHNESS_REASON = "No valid freshness confirmation is in date.";

  /** The revision number a line of the "Publication" region names ("Revision 4 is …"). */
  async function revisionNoOf(line: Locator): Promise<number> {
    const number = Number(/^Revision (\d+) /.exec((await line.textContent()) ?? "")?.[1]);
    expect(Number.isSafeInteger(number) && number >= 1).toBe(true);
    return number;
  }

  test("publication_approvedWaitsForFreshness_validContactPutsItLive (PL-17, listing-publish US-5 AC-1, AC-3, AC-4, US-4 AC-6)", async () => {
    await openRevisionPanel(sale);
    const listing = mainArea(sale);
    const publication = listing.getByRole("region", { name: "Publication", exact: true });
    await expect(publication.getByText("No revision is live.", { exact: true })).toBeVisible({ timeout: 20_000 });
    const waiting = publication.getByText(/^Revision \d+ is approved and waits to go live\.$/);
    await expect(waiting).toBeVisible();
    const approved = await revisionNoOf(waiting);

    // The chain's premise (E06S6-P8): the freshness is the waiting revision's only reason. Another reason shown here is
    // reported, never worked around.
    await expect(publication.getByText("Its display conditions do not hold:", { exact: true })).toBeVisible();
    await expect(publication.getByRole("listitem")).toHaveText([FRESHNESS_REASON]);

    // "Put live" is refused with that reason, and nothing goes live.
    await button(publication, "Put live").click();
    const refusal = publication.getByRole("alert");
    await expect(refusal.getByText(`Revision ${approved} cannot go live now:`, { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(refusal.getByRole("listitem")).toHaveText([FRESHNESS_REASON]);
    await expect(publication.getByText("No revision is live.", { exact: true })).toBeVisible();

    // A valid contact puts it live: the record's own try (US-5 AC-3), seen on the page's re-read.
    await recordValidContact(listing.getByRole("region", { name: "Freshness", exact: true }));
    await expect(publication.getByText(new RegExp(`^Revision ${approved} is live since .+\\.$`))).toBeVisible({ timeout: 20_000 });
    await expect(publication.getByText("Its display conditions hold.", { exact: true })).toBeVisible();
    await expect(publication.getByRole("alert")).toHaveCount(0);
    await expect(button(publication, "Put live")).toHaveCount(0);
    await expect(listing.getByText("Published", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(listing.getByText("Only the live revision can be public, and only while every display condition holds.", { exact: true })).toBeVisible();

    // "Latest review" names the live revision's approval and offers no copy (E06S6-D17).
    const latest = listing.getByRole("region", { name: "Latest review", exact: true });
    await expect(latest.getByText(`Revision ${approved}: Approved`, { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(button(latest, "Copy into a new draft")).toHaveCount(0);
  });

  test("publication_liveRevisionCopiedAndApproved_replacesTheFormer (PL-17, listing-publish US-2 AC-6, AC-7, US-4 AC-2, US-5 AC-4)", async () => {
    // The SALE copies the live revision into a new Draft, which keeps its title.
    const panel = await openRevisionPanel(sale);
    const publication = mainArea(sale).getByRole("region", { name: "Publication", exact: true });
    const liveLine = publication.getByText(/^Revision \d+ is live since .+\.$/);
    await expect(liveLine).toBeVisible({ timeout: 20_000 });
    const live = await revisionNoOf(liveLine);
    await button(publication, "Copy into a new draft").click();
    const titleField = panel.getByLabel("Title", { exact: true });
    await expect(titleField).toHaveValue(REVIEW_TITLE, { timeout: 20_000 });
    await expect(panel.getByText(`Revision ${live + 1}: Draft`, { exact: true })).toBeVisible();

    // A new title, saved, then submitted: the content and terms snapshot came with the copy.
    await titleField.fill(LIVE_TITLE);
    const save = sale.waitForResponse(
      (response) =>
        response.request().method() === "PUT" &&
        /^\/api\/v1\/staff\/listings\/[0-9A-Z]{26}\/revisions\/\d+\/content$/.test(new URL(response.url()).pathname),
    );
    await button(panel, "Save draft").click();
    expect((await save).status()).toBe(200);
    await expect(panel.getByRole("list", { name: PROBLEMS, exact: true })).toHaveCount(0, { timeout: 20_000 });
    await button(panel, "Submit for review").click();
    await expect(panel.getByText(/^Submitted .+; the content is locked\.$/)).toBeVisible({ timeout: 20_000 });

    // The ADMIN sees what the revision changes against the live one: the title only.
    const review = await openReviewFromQueue(admin);
    const changes = review.getByRole("region", { name: "Changes from the live revision", exact: true });
    await expect(changes.getByText(new RegExp(`^Live revision ${live}, live since .+\\.$`))).toBeVisible({ timeout: 20_000 });
    await expect(changes.getByText("Changed: Title", { exact: true })).toBeVisible();
    await expect(changes.getByText(REVIEW_TITLE, { exact: true })).toBeVisible();

    // The approval tries the put live: the revision becomes the live one, read again in place.
    const decision = review.getByRole("region", { name: "Your decision", exact: true });
    await decision.getByRole("group", { name: "Decision", exact: true }).getByRole("radio", { name: "Approve", exact: true }).check();
    await tickEveryCheck(decision);
    await button(decision, "Send decision").click();
    await expect(review.getByText("Decision recorded.", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(changes.getByText("This revision is the live revision.", { exact: true })).toBeVisible({ timeout: 20_000 });

    // The SALE's page: the new revision is live, the former one Replaced.
    await openRevisionPanel(sale);
    await expect(publication.getByText(new RegExp(`^Revision ${live + 1} is live since .+\\.$`))).toBeVisible({ timeout: 20_000 });
    const former = mainArea(sale)
      .getByRole("region", { name: "Revisions", exact: true })
      .getByRole("listitem")
      .filter({ has: sale.getByText(`Revision ${live}`, { exact: true }) });
    await expect(former.getByText("Replaced", { exact: true })).toBeVisible({ timeout: 20_000 });
  });

  // The anonymous answer about the listing (listing-publish E06-S7, PB-25, LP-11, E06S7-D18): read without a token, in a
  // request context of its own (no cookie, no header), at the API, as anyone would. The live revision of the test above
  // is public; a new Draft with another title, previewed on the listing page, changes nothing of the answer (US-2 AC-7);
  // "No longer available" hides the listing (US-6 AC-5, US-7 AC-1) and a valid contact shows it again (US-6 AC-4). The dev
  // profile has the public read switched on. Four public reads, far under the limit of 60 a minute; no owner POST.
  const PREVIEW_TITLE = "Phòng trọ yên tĩnh gần hồ nước";

  test("publicAnswer_liveListing_previewHiddenAndBack (PB-25, LP-11, listing-publish US-2 AC-3, AC-7, US-5 AC-5, US-6 AC-4, AC-5, US-7 AC-1)", async () => {
    const panel = await openRevisionPanel(sale);
    const listing = mainArea(sale);
    const code = ((await listing.getByRole("heading", { level: 1 }).textContent()) ?? "").replace(/^Listing /, "");
    expect(code).toMatch(/^TD-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);

    const anonymous = await request.newContext();
    try {
      const read = () => anonymous.get(`${API_URL}/api/v1/public/listings/${code}`);
      const expectShown = async () => {
        const answer = await read();
        expect(answer.status()).toBe(200);
        expect(answer.headers()["cache-control"]).toBe("no-store");
        const body = (await answer.json()) as { code: string; title: string };
        expect(body.code).toBe(code);
        expect(body.title).toBe(LIVE_TITLE);
      };

      // The live revision is public.
      await expectShown();

      // The SALE starts a new Draft with another title and previews it on the listing page.
      await expect(button(panel, "Start a new draft")).toBeVisible({ timeout: 20_000 });
      await button(panel, "Start a new draft").click();
      const titleField = panel.getByLabel("Title", { exact: true });
      await expect(titleField).toHaveValue("", { timeout: 20_000 });
      await titleField.fill(PREVIEW_TITLE);
      const save = sale.waitForResponse(
        (response) =>
          response.request().method() === "PUT" &&
          /^\/api\/v1\/staff\/listings\/[0-9A-Z]{26}\/revisions\/\d+\/content$/.test(new URL(response.url()).pathname),
      );
      await button(panel, "Save draft").click();
      expect((await save).status()).toBe(200);
      const preview = listing.getByRole("region", { name: "Public preview", exact: true });
      await button(preview, "Show the public preview").click();
      await expect(preview.getByText(PREVIEW_TITLE, { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(preview.getByText(code, { exact: true })).toBeVisible();

      // The Draft is not public: the answer keeps the live title.
      await expectShown();

      // "No longer available" hides the listing: the one 404, naming nothing.
      const freshness = listing.getByRole("region", { name: "Freshness", exact: true });
      await recordContact(freshness, "Phone call", "No longer available");
      await expect(freshness.getByText("This contact is not a valid confirmation.", { exact: true })).toBeVisible({ timeout: 20_000 });
      const hidden = await read();
      expect(hidden.status()).toBe(404);
      expect(hidden.headers()["cache-control"]).toBe("no-store");
      expect(((await hidden.json()) as { code: string }).code).toBe("NOT_FOUND");

      // A valid contact shows it again.
      await recordValidContact(freshness);
      await expectShown();
    } finally {
      await anonymous.dispose();
    }
  });

  // The public listing page of that listing (listing-detail E07-S1, W-1), on `next dev` with the real API, anonymous: no
  // cookie, no token. What each partial criterion covers here: DP-1 an anonymous 200 of the canonical address (the
  // hint-cookie comparison is B-7's); DP-2 the code, the mode, the rent with a fee sentence, the place and rooms lines and
  // "Cập nhật ngày" (the full set is U-2, U-3); DP-6 the staff listing id absent from the HTML (lastConfirmedOn and the RSC
  // payload are B-1's); DP-15 an unknown code: 404, heading, noindex (the full answer is B-3, B-4, M-1); DP-20 no words and
  // the upper-case code (other words and the repeat are B-2's, a hidden listing U-1's); DP-21 the canonical link, the
  // title and no noindex (description, og:* and the share image are B-1's). listing-detail E07-S3 (spec 6.3, E07S3-D13)
  // adds what 43Space checked, matched by pattern since the dates are the fixture's: KT-1 with the date of L15's reviewed
  // visit (a real PASSED checklist), KT-2, KT-3 with its date, shown twice (the first screen and the checks section),
  // the four points not checked, the warning and the trust link; the dev profile sets no company channel, so no
  // contact sentence. The words are the server's for this fixture: lead L15, a HOUSE in ward 20242 surveyed with 2
  // bedrooms. Five page requests over two codes, so at most ten reads of the API by the web server if `next dev` caches
  // nothing; with the four reads of each neighbour, far under 60 a minute; no owner POST.
  const LISTING_WORDS = "nha-nguyen-can-2-phong-ngu-phuong-hai-chau";
  /** The fixed sentences of the checks section (listing-detail E07-S3 spec 6.3). */
  const CHECKS = {
    agreement:
      "Người cho thuê đã ký thỏa thuận cho 43space quảng cáo căn này và đã xác nhận giá thuê, tiền cọc và đủ các khoản phí bắt buộc ghi trên trang; một quản lý của 43space đã đối chiếu với văn bản đã ký.",
    unchecked: [
      "Giấy tờ sở hữu và quyền cho thuê theo pháp luật của người cho thuê.",
      "Hiện trạng căn sau ngày nhân viên 43space đến xem.",
      "Căn còn trống sau ngày người cho thuê xác nhận: người cho thuê vẫn có thể tự cho thuê hoặc nhờ bên khác.",
      "43space là bên môi giới, không phải chủ căn.",
    ],
    warning:
      "43space không thu phí môi giới của người thuê và không giữ tiền cọc hay tiền thuê. Không ai được nhân danh 43space đòi bạn chuyển tiền. Chỉ đặt cọc sau khi đã xem căn tận nơi và ký hợp đồng thuê bằng văn bản với người cho thuê. Nếu có người đòi bạn chuyển tiền trước, hãy báo ngay cho 43space.",
  } as const;

  test("listingPage_liveListing_canonicalRedirectAndNotFound (W-1, listing-detail DP-1 in part, DP-2 in part, DP-6 in part, DP-14, DP-15 in part, DP-19, DP-20 in part, DP-21 in part)", async ({ browser }) => {
    await openRevisionPanel(sale);
    const listing = mainArea(sale);
    const code = ((await listing.getByRole("heading", { level: 1 }).textContent()) ?? "").replace(/^Listing /, "");
    expect(code).toMatch(/^TD-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    const listingId = new URL(sale.url()).pathname.split("/").pop() ?? "";
    expect(listingId).toMatch(/^[0-9A-Z]{26}$/);
    const canonical = `/properties/${LISTING_WORDS}-${code.toLowerCase()}`;
    const { baseURL } = test.info().project.use;

    const anonymous = await request.newContext({ baseURL, maxRedirects: 0 });
    try {
      // No words, then the server's words with the upper-case code: a permanent redirect to the canonical address.
      for (const path of [`/properties/${code.toLowerCase()}`, `/properties/${LISTING_WORDS}-${code}`]) {
        const answer = await anonymous.get(path);
        expect(answer.status(), path).toBe(308);
        // Each Location header read on its own: a first request may carry the same one twice (Next 16.4.6).
        const targets = answer
          .headersArray()
          .filter((header) => header.name.toLowerCase() === "location")
          .map((header) => new URL(header.value, baseURL).pathname);
        expect(new Set(targets), path).toEqual(new Set([canonical]));
      }

      // The canonical address: indexable, declaring itself, titled with the listing's title, naming no staff id.
      const shown = await anonymous.get(canonical);
      expect(shown.status()).toBe(200);
      const html = await shown.text();
      const canonicalLink = /<link\b[^>]*\brel="canonical"[^>]*>/.exec(html)?.[0] ?? "";
      expect(/\bhref="([^"]*)"/.exec(canonicalLink)?.[1] ?? "").toMatch(new RegExp(`${canonical}$`));
      expect(html).not.toMatch(/<meta\b[^>]*name="robots"[^>]*noindex/);
      expect(html).toContain(`<title>${LIVE_TITLE} | 43space</title>`);
      expect(html).not.toContain(listingId);

      // A well-formed code no listing has: the listing not-found answer.
      const unknown = await anonymous.get("/properties/td-2222-2222");
      expect(unknown.status()).toBe(404);
      const unknownHtml = await unknown.text();
      expect(unknownHtml).toContain("Không tìm thấy tin đăng");
      expect(unknownHtml).toMatch(/<meta\b[^>]*name="robots"[^>]*noindex/);
    } finally {
      await anonymous.dispose();
    }

    // What a visitor sees, in a browser context of its own (no cookie).
    const visitorContext = await browser.newContext({ baseURL, locale: "vi-VN", viewport: DESKTOP });
    try {
      const visitor = await visitorContext.newPage();
      await visitor.goto(canonical);
      const main = visitor.getByRole("main");
      await expect(main.getByRole("heading", { level: 1 })).toHaveText(LIVE_TITLE, { timeout: 20_000 });

      // DP-14: the code in upper case as plain text, as the staff page shows it.
      const codeHolders = await main.evaluate((root, wanted) => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const holders: Array<{ inControl: boolean }> = [];
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node.textContent?.includes(wanted)) {
            holders.push({ inControl: node.parentElement?.closest("button, input") !== null });
          }
        }
        return { holders, unselectable: root.querySelectorAll(".select-none").length };
      }, code);
      expect(codeHolders.holders).toEqual([{ inControl: false }]);
      expect(codeHolders.unselectable).toBe(0);

      await expect(main.getByText(/^Cho thuê dài hạn · Mã tin /)).toBeVisible();
      const rent = main.getByText(/^[\d.]+ ₫\/tháng$/).first();
      await expect(rent).toBeVisible();
      await expect(rent.locator("..")).toContainText(/(Có|Không có) phí bắt buộc khác/);
      await expect(main.getByText("Nhà nguyên căn · Phường Hải Châu, Đà Nẵng", { exact: true })).toBeVisible();
      await expect(main.getByText(/^2 phòng ngủ · \d+ phòng tắm · [\d.,]+ m²$/)).toBeVisible();
      await expect(main.getByText(/^Cập nhật ngày \d{2}\/\d{2}\/\d{4}$/)).toBeVisible();

      // What 43Space checked (spec 6.3): KT-1, KT-2 and KT-3; the KT-3 sentence exactly twice, so that losing either
      // place turns this red.
      await expect(main.getByRole("heading", { level: 2, name: "43space đã kiểm tra", exact: true })).toBeVisible();
      await expect(
        main.getByText(
          /^Nhân viên 43space đã đến xem căn tận nơi ngày \d{2}\/\d{2}\/\d{4}; biên bản khảo sát do một nhân viên khác của 43space duyệt\.$/,
        ),
      ).toBeVisible();
      await expect(main.getByText(CHECKS.agreement, { exact: true })).toBeVisible();
      await expect(
        main.getByText(/^Người cho thuê xác nhận với nhân viên 43space là căn còn trống, ngày \d{2}\/\d{2}\/\d{4}\.$/),
      ).toHaveCount(2);
      for (const point of CHECKS.unchecked) await expect(main.getByText(point, { exact: true })).toBeVisible();
      await expect(main.getByText(CHECKS.warning, { exact: true })).toBeVisible();
      await expect(main.getByRole("link", { name: "43space kiểm tra những gì?", exact: true })).toHaveAttribute(
        "href",
        "/trust-policy",
      );
      await expect(main.getByText("Cần hỏi về căn này?", { exact: false })).toHaveCount(0);
    } finally {
      await visitorContext.close();
    }
  });

  // The staff lookup by code (listing-detail E07-S15b, E2E-1, US-12 AC-1 to AC-3, AC-6; E07S15b-D19, P4), on `next dev`
  // with the real API: the SALE, on /workspace/listings, finds W-1's live listing from its code as a caller reads it out
  // and from its public link, then a well-formed code no listing has and an owner request code. Every locator sits inside
  // the box's region, so a row or a filter of the list page can neither satisfy nor confuse an assertion. No rate-limited
  // path and no owner POST; it asserts no position on the screen.
  test("codeLookup_liveListingAndMisses_resultMarksAndUniformSentence (LK-E2E, listing-detail US-12 AC-1 to AC-3, AC-6)", async () => {
    await openRevisionPanel(sale);
    const code = ((await mainArea(sale).getByRole("heading", { level: 1 }).textContent()) ?? "").replace(/^Listing /, "");
    expect(code).toMatch(/^TD-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    const listingHref = new URL(sale.url()).pathname;
    expect(listingHref).toMatch(/^\/workspace\/listings\/[0-9A-Z]{26}$/);
    const { baseURL } = test.info().project.use;
    /** The two caller lines of spec 5.2, by their English rule (E07S15b-D14). */
    const READ_BACK =
      "Use the read-back: read back the code, the type and the ward of this listing, then say only what its public page says. Quote a price only with its fee sentence.";
    const CHANNEL_LINE =
      "Use the general channel line: read back only the code you typed. Do not say the type, the ward, the state, a reason, the history, that the listing existed, or the Sale's name or number.";

    await sale.goto("/workspace/listings");
    await expect(mainArea(sale).getByRole("heading", { level: 1, name: "Listings", exact: true })).toBeVisible({ timeout: 20_000 });
    const lookup = mainArea(sale).getByRole("region", { name: "Find a listing by code", exact: true });
    const box = lookup.getByRole("textbox", { name: "Listing code or link", exact: true });
    const marks = lookup.getByRole("heading", { name: "Which line to use", exact: true });
    const readBack = lookup.getByText(READ_BACK, { exact: true });
    const channelLine = lookup.getByText(CHANNEL_LINE, { exact: true });
    const openListing = lookup.getByRole("link", { name: "Open listing", exact: true });

    /** Types the text and presses Find; Find clears the answer before it, and the running line goes when it answers. */
    async function find(text: string) {
      await box.fill(text);
      await lookup.getByRole("button", { name: "Find", exact: true }).click();
      await expect(lookup.getByRole("status")).toHaveCount(0, { timeout: 20_000 });
    }

    // 1. The code as a caller reads it out: lower case, spaces in place of the dashes.
    await find(code.toLowerCase().replaceAll("-", " "));
    await expect(lookup.getByText(code, { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(lookup.getByText("Shown", { exact: true })).toBeVisible();
    await expect(lookup.getByText("You are the assigned Sale.", { exact: true })).toBeVisible();
    await expect(openListing).toHaveAttribute("href", listingHref);
    await expect(lookup.getByRole("link", { name: "Open history", exact: true })).toHaveAttribute("href", `${listingHref}#history`);
    await expect(marks).toBeVisible();
    await expect(readBack).toBeVisible();
    await expect(channelLine).toHaveCount(0);

    // 2. The listing's canonical public address, pasted: the same listing.
    await find(`${baseURL}/properties/${LISTING_WORDS}-${code.toLowerCase()}`);
    await expect(lookup.getByText(code, { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(openListing).toHaveAttribute("href", listingHref);

    // 3. A well-formed code no listing has: the uniform sentence and the general channel line, no listing.
    await find("TD-2222-2222");
    await expect(lookup.getByText("No listing matches this code.", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(marks).toBeVisible();
    await expect(channelLine).toBeVisible();
    await expect(readBack).toHaveCount(0);
    await expect(openListing).toHaveCount(0);

    // 4. An owner request code: the pointer to the owner lead queue, and no caller line.
    await find("SV-2222-2222");
    await expect(
      lookup.getByText("This is an owner request code. Look it up in the owner lead queue.", { exact: true }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(marks).toHaveCount(0);
    await expect(openListing).toHaveCount(0);
  });

  // The report entry is hidden (listing-detail E07-S3, W-2', E07S3-D1, E07S3-D17; US-8 AC-2): on `next dev` with the real
  // API, L15's listing page holds no report entry, in its document or its HTML, and the report route gives every request
  // the same answer: one real POST without a category, a body the old route refused, answers 202 with no channel (none in
  // the dev profile) and no-store. No answer is made up in the browser. Budget: one real report POST per run, so five runs
  // an hour fit the limit of 5 per address; two page requests; no owner POST. The route stores nothing.
  const REPORT_URL = `${API_URL}/api/v1/public/listing-reports`;
  const REPORT_ENTRY = "Báo cáo tin này";

  test("listingReport_hidden_noEntryAndUniformAnswer (W-2', listing-detail E07S3-D1, E07S3-D17, US-8 AC-2)", async ({ browser }) => {
    await openRevisionPanel(sale);
    const code = ((await mainArea(sale).getByRole("heading", { level: 1 }).textContent()) ?? "").replace(/^Listing /, "");
    expect(code).toMatch(/^TD-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    const canonical = `/properties/${LISTING_WORDS}-${code.toLowerCase()}`;
    const { baseURL } = test.info().project.use;

    // The document: the listing shows, with no report entry.
    const visitorContext = await browser.newContext({ baseURL, locale: "vi-VN", viewport: DESKTOP });
    try {
      const visitor = await visitorContext.newPage();
      await visitor.goto(canonical);
      const main = visitor.getByRole("main");
      await expect(main.getByRole("heading", { level: 1 })).toHaveText(LIVE_TITLE, { timeout: 20_000 });
      await expect(visitor.getByText(REPORT_ENTRY)).toHaveCount(0);
      await expect(visitor.getByRole("button", { name: REPORT_ENTRY })).toHaveCount(0);
    } finally {
      await visitorContext.close();
    }

    // The HTML, and one real report POST without a category: the same 202 for every request.
    const anonymous = await request.newContext({ baseURL });
    try {
      const page = await anonymous.get(canonical);
      expect(page.status()).toBe(200);
      expect(await page.text()).not.toContain(REPORT_ENTRY);

      const answer = await anonymous.post(REPORT_URL, { data: { listingCode: code } });
      expect(answer.status()).toBe(202);
      expect(answer.headers()["cache-control"] ?? "").toContain("no-store");
      expect(await answer.json()).toEqual({ companyChannel: null });
    } finally {
      await anonymous.dispose();
    }
  });

  // Pause, resume, urgent unpublish and reinstatement (listing-publish E06-S8, E2E-1, E06S8-D17), on the Published
  // listing of the test above, whose last contact is a valid confirmation: the SALE pauses and resumes it, the ADMIN (not
  // the assignee, author of no revision) urgently unpublishes and reinstates it, and the anonymous answer follows each
  // step. The SALE, author of the live revision and its assigned Sale, may not reinstate. The header's state is found by
  // its exact text, which no text of the new section equals (E06S8-D14). Both are already signed in; four public reads,
  // far under the limit of 60 a minute; no owner POST.
  const PAUSE_NOTE = "Chủ nhà muốn chờ thêm ít hôm";
  const TAKEDOWN_NOTE = "Nghi ngờ tin không đúng sự thật";
  const REINSTATEMENT_NOTE = "Đã gọi chủ nhà xác nhận lại";

  test("stops_pauseResumeTakedownReinstate_publicAnswerFollows (E2E-1, listing-publish US-8 AC-1 to AC-4, US-7 AC-4, BR-12, BR-13)", async () => {
    await openRevisionPanel(sale);
    const listing = mainArea(sale);
    const code = ((await listing.getByRole("heading", { level: 1 }).textContent()) ?? "").replace(/^Listing /, "");
    expect(code).toMatch(/^TD-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    const listingPath = new URL(sale.url()).pathname;
    const stops = listing.getByRole("region", { name: "Pause and urgent unpublish", exact: true });

    const anonymous = await request.newContext();
    try {
      const read = () => anonymous.get(`${API_URL}/api/v1/public/listings/${code}`);
      const expectShown = async () => {
        const answer = await read();
        expect(answer.status()).toBe(200);
        expect(((await answer.json()) as { title: string }).title).toBe(LIVE_TITLE);
      };
      const expectHidden = async () => {
        const answer = await read();
        expect(answer.status()).toBe(404);
        expect(((await answer.json()) as { code: string }).code).toBe("NOT_FOUND");
      };

      // The SALE pauses it: "The owner asked to wait", a note; the header reads Paused and the public read the one 404.
      await expect(stops.getByText("Pausing or urgently unpublishing takes this listing off the public answer at once.", { exact: true })).toBeVisible({
        timeout: 20_000,
      });
      await button(stops, "Pause").click();
      const pause = sale.getByRole("dialog", { name: "Pause this listing", exact: true });
      await pause.getByRole("group", { name: "Reason", exact: true }).getByRole("radio", { name: "The owner asked to wait", exact: true }).check();
      await pause.getByLabel("Note", { exact: true }).fill(PAUSE_NOTE);
      await button(pause, "Pause").click();
      await expect(pause).toHaveCount(0, { timeout: 20_000 });
      await expect(listing.getByText("Paused", { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(stops.getByText(/^Paused since .+: The owner asked to wait\.$/)).toBeVisible({ timeout: 20_000 });
      await expect(stops.getByText(PAUSE_NOTE, { exact: true })).toBeVisible();
      await expectHidden();

      // The SALE resumes it after the confirmation: Published, and the live revision is public again.
      await button(stops, "Resume").click();
      await expect(stops.getByText("Resume this listing? It shows again when every display condition holds.", { exact: true })).toBeVisible();
      await button(stops, "Resume").click();
      await expect(listing.getByText("Published", { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(stops.getByText("The listing is resumed.", { exact: true })).toBeVisible({ timeout: 20_000 });
      await expectShown();

      // The ADMIN opens the listing page and urgently unpublishes it: "Suspected fraud", a note; the public read the 404.
      await admin.goto(listingPath);
      const adminListing = mainArea(admin);
      await expect(adminListing.getByRole("heading", { level: 1, name: `Listing ${code}`, exact: true })).toBeVisible({ timeout: 20_000 });
      const adminStops = adminListing.getByRole("region", { name: "Pause and urgent unpublish", exact: true });
      await button(adminStops, "Urgently unpublish").click();
      const takedown = admin.getByRole("dialog", { name: "Urgently unpublish this listing", exact: true });
      await takedown.getByRole("group", { name: "Reason", exact: true }).getByRole("radio", { name: "Suspected fraud", exact: true }).check();
      await takedown.getByLabel("Note", { exact: true }).fill(TAKEDOWN_NOTE);
      await button(takedown, "Urgently unpublish").click();
      await expect(takedown).toHaveCount(0, { timeout: 20_000 });
      await expect(adminListing.getByText("Urgently unpublished", { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(adminStops.getByText(/^Urgently unpublished since .+: Suspected fraud\.$/)).toBeVisible({ timeout: 20_000 });
      await expectHidden();

      // The SALE's page: no "Reinstate", and the three reasons in their order.
      await sale.reload();
      await expect(listing.getByText("Urgently unpublished", { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(stops.getByText("You may not reinstate this listing:", { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(stops.getByRole("listitem")).toHaveText([
        "Only a listing reviewer reinstates a listing.",
        "You created or edited its live revision.",
        "You are its assigned Sale.",
      ]);
      await expect(button(stops, "Reinstate")).toHaveCount(0);

      // The ADMIN reinstates it with a note: back to Published, and public again.
      await button(adminStops, "Reinstate").click();
      const reinstatement = admin.getByRole("dialog", { name: "Reinstate this listing", exact: true });
      await expect(
        reinstatement.getByText("Reinstating returns it to published: its live revision shows again when every display condition holds.", { exact: true }),
      ).toBeVisible();
      await reinstatement.getByLabel("Note", { exact: true }).fill(REINSTATEMENT_NOTE);
      await button(reinstatement, "Reinstate").click();
      await expect(reinstatement).toHaveCount(0, { timeout: 20_000 });
      await expect(adminListing.getByText("Published", { exact: true })).toBeVisible({ timeout: 20_000 });
      await expectShown();
    } finally {
      await anonymous.dispose();
    }
  });

  // Archiving and the open takedown mark (listing-publish E06-S9, E2E-1, E2E-2, E06S9-D10, D11, D14), on the listing the
  // test above left Published: the assigned SALE urgently unpublishes and archives it, creates a new listing of the same
  // agreement and unit, whose page shows the takedown mark; the SALE submits its first revision, and the ADMIN (not the
  // assignee, author of no revision) finds it marked in the queue, reads the earlier listing with its takedown, and
  // approves it only with a handling reason, which clears the mark. No state label is asserted by its exact text but the
  // chain's own. Both are already signed in; no owner POST, no public read and no rate-limited path.
  const MARK_TAKEDOWN_NOTE = "Khách thuê báo giá không đúng";
  const ARCHIVE_NOTE = "Tin cũ ngừng, sẽ đăng tin mới";
  const HANDLING_NOTE = "Đã gọi chủ nhà, giá đã đúng";
  const MARKED_TITLE = "Phòng trọ mới sơn gần chợ";
  const MARK_SALE_SENTENCE =
    "An earlier listing of this unit was archived while urgently unpublished. A reviewer must record how it was handled before any revision of this listing is approved.";
  const MARKED_ROW_SENTENCE = "An earlier listing of this unit left an open takedown mark.";
  let markedListingPath = "";
  let markedListingCode = "";

  test("archive_takenDownListingArchived_newListingShowsMark (E2E-1, listing-publish US-9 AC-2, AC-4, AC-5, US-1 AC-6)", async () => {
    expect(listingCode).toMatch(/^TD-/);
    await openRevisionPanel(sale);
    const listing = mainArea(sale);
    await expect(listing.getByRole("heading", { level: 1, name: `Listing ${listingCode}`, exact: true })).toBeVisible({ timeout: 20_000 });
    const listingPath = new URL(sale.url()).pathname;
    const stops = listing.getByRole("region", { name: "Pause and urgent unpublish", exact: true });

    // The SALE urgently unpublishes it, unless it already is: "Complaint", a note.
    const takeDown = button(stops, "Urgently unpublish");
    await expect(takeDown.or(stops.getByText(/^Urgently unpublished since /))).toBeVisible({ timeout: 20_000 });
    if (await takeDown.isVisible()) {
      await takeDown.click();
      const takedown = sale.getByRole("dialog", { name: "Urgently unpublish this listing", exact: true });
      await takedown.getByRole("group", { name: "Reason", exact: true }).getByRole("radio", { name: "Complaint", exact: true }).check();
      await takedown.getByLabel("Note", { exact: true }).fill(MARK_TAKEDOWN_NOTE);
      await button(takedown, "Urgently unpublish").click();
      await expect(takedown).toHaveCount(0, { timeout: 20_000 });
    }
    await expect(stops.getByText(/^Urgently unpublished since .+: Complaint\.$/)).toBeVisible({ timeout: 20_000 });

    // The SALE archives it with "Other" and a note: the page says it is archived, why, and the note.
    const archive = listing.getByRole("region", { name: "Archive", exact: true });
    await button(archive, "Archive this listing").click({ timeout: 20_000 });
    const dialog = sale.getByRole("dialog", { name: "Archive this listing", exact: true });
    await expect(dialog.getByText("This cannot be undone.", { exact: true })).toBeVisible();
    await dialog.getByRole("group", { name: "Reason", exact: true }).getByRole("radio", { name: "Other", exact: true }).check();
    await dialog.getByLabel("Note", { exact: true }).fill(ARCHIVE_NOTE);
    await button(dialog, "Archive").click();
    await expect(dialog).toHaveCount(0, { timeout: 20_000 });
    await expect(archive.getByText("This listing is archived.", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(archive.getByText(/^Archived on .+\.$/)).toBeVisible();
    await expect(archive.getByText(ARCHIVE_NOTE, { exact: true })).toBeVisible();
    await expect(button(archive, "Archive this listing")).toHaveCount(0);

    // The agreement page offers "Create a listing" again; the new listing has its own page and code.
    await listing.getByRole("link", { name: "Open the agreement", exact: true }).click();
    await expect(sale).toHaveURL(new RegExp(`${listingAgreementPath}$`), { timeout: 20_000 });
    const section = mainArea(sale).getByRole("region", { name: "Listing", exact: true });
    await expect(button(section, "Create a listing")).toBeVisible({ timeout: 20_000 });
    await button(section, "Create a listing").click();
    await expect(sale).toHaveURL(/\/workspace\/listings\/[0-9A-Z]{26}$/, { timeout: 20_000 });
    markedListingPath = new URL(sale.url()).pathname;
    expect(markedListingPath).not.toBe(listingPath);
    const marked = mainArea(sale);
    const heading = marked.getByRole("heading", { level: 1 });
    await expect(heading).toHaveText(/^Listing TD-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/, { timeout: 20_000 });
    markedListingCode = ((await heading.textContent()) ?? "").replace(/^Listing /, "");
    expect(markedListingCode).not.toBe(listingCode);

    // Its page shows the takedown mark to its Sale: the one sentence, no detail.
    const mark = marked.getByRole("region", { name: "Takedown mark", exact: true });
    await expect(mark.getByText(MARK_SALE_SENTENCE, { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(mark.getByText(MARK_TAKEDOWN_NOTE, { exact: true })).toHaveCount(0);
  });

  test("takedownMark_newRevisionApprovedWithHandling_markCleared (E2E-2, listing-publish US-4 AC-1, AC-2, AC-7, E-19)", async () => {
    expect(markedListingPath).toMatch(/^\/workspace\/listings\/[0-9A-Z]{26}$/);

    // The SALE drafts and submits the new listing's revision 1: its own title, a description and the terms in effect.
    await sale.goto(markedListingPath);
    const panel = mainArea(sale).getByRole("region", { name: "Current revision", exact: true });
    const titleField = panel.getByLabel("Title", { exact: true });
    await expect(titleField).toBeVisible({ timeout: 20_000 });
    await titleField.fill(MARKED_TITLE);
    await panel.getByLabel("Description", { exact: true }).fill(REVISION_DESCRIPTION);
    await button(panel, "Save draft").click();
    const problems = panel.getByRole("list", { name: PROBLEMS, exact: true });
    await expect(problems.getByText("Take a terms snapshot.", { exact: true })).toBeVisible({ timeout: 20_000 });
    const terms = panel.getByRole("region", { name: "Terms", exact: true });
    const inEffect = terms.getByRole("radio", { name: "Terms in effect", exact: true });
    await expect(inEffect).toBeVisible({ timeout: 20_000 });
    await inEffect.check();
    await button(terms, "Take this snapshot").click();
    await expect(terms.getByRole("list", { name: "Terms in effect", exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(problems).toHaveCount(0, { timeout: 20_000 });
    await button(panel, "Submit for review").click();
    await expect(panel.getByText(/^Submitted .+; the content is locked\.$/)).toBeVisible({ timeout: 20_000 });

    // The ADMIN's queue marks its row, in the Review cell.
    await admin.goto("/workspace/owner-leads");
    const item = admin.getByRole("navigation", { name: T.menuLabel }).getByRole("link", { name: T.menuListingReviews, exact: true });
    await expect(item).toBeVisible({ timeout: 20_000 });
    await item.click();
    await expect(admin).toHaveURL(/\/workspace\/listings\/reviews$/, { timeout: 20_000 });
    const row = mainArea(admin).getByRole("row").filter({ hasText: markedListingCode });
    await expect(row).toHaveCount(1, { timeout: 20_000 });
    await expect(row.getByText(MARKED_ROW_SENTENCE, { exact: true })).toBeVisible();
    await row.getByRole("link", { name: "Review", exact: true }).click();
    await expect(admin).toHaveURL(/\/workspace\/listings\/[0-9A-Z]{26}\/revisions\/\d+\/review$/, { timeout: 20_000 });
    const review = mainArea(admin);
    await expect(review.getByRole("heading", { level: 1, name: `Review of listing ${markedListingCode}`, exact: true })).toBeVisible({
      timeout: 20_000,
    });

    // The review page shows the mark with its details and the earlier listing with its open takedown.
    const mark = review.getByRole("region", { name: "Takedown mark", exact: true });
    await expect(mark.getByText(new RegExp(`^${listingCode} · Complaint · .+ · by .+$`))).toBeVisible({ timeout: 20_000 });
    const earlier = review.getByRole("region", { name: "Earlier listings and takedowns", exact: true });
    const earlierLine = earlier.getByRole("listitem").filter({ hasText: new RegExp(`^${listingCode} · `) });
    await expect(earlierLine).toHaveCount(1, { timeout: 20_000 });
    await expect(earlierLine.getByText(new RegExp(`^${listingCode} · .+ · Other · archived .+$`))).toBeVisible();
    await expect(earlierLine.getByText(/^Complaint · .+ · Not handled yet$/).first()).toBeVisible();

    // "Approve" waits for the handling reason with every check ticked; with it the decision is recorded.
    const decision = review.getByRole("region", { name: "Your decision", exact: true });
    await decision.getByRole("group", { name: "Decision", exact: true }).getByRole("radio", { name: "Approve", exact: true }).check();
    await tickEveryCheck(decision);
    const handling = decision.getByLabel("Handling reason", { exact: true });
    await expect(handling).toBeVisible({ timeout: 20_000 });
    const send = button(decision, "Send decision");
    await expect(send).toBeDisabled();
    await handling.fill(HANDLING_NOTE);
    await expect(send).toBeEnabled();
    await send.click();
    await expect(review.getByText("Decision recorded.", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(review.getByText(/^Revision \d+: Approved$/)).toBeVisible({ timeout: 20_000 });

    // The new listing's page no longer shows the mark.
    await sale.goto(markedListingPath);
    const listing = mainArea(sale);
    await expect(listing.getByRole("heading", { level: 1, name: `Listing ${markedListingCode}`, exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(listing.getByRole("region", { name: "Revisions", exact: true }).getByText("Approved", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(listing.getByRole("region", { name: "Takedown mark", exact: true })).toHaveCount(0, { timeout: 20_000 });
  });
});

// No fixture reaches a case, so the answers are stubbed: this is about what the pages do with them. Budget: 1 login.
test.describe("Inventory cases (property-create intake 7.2)", () => {
  const CASE_ID = "01JE2ECASE0000000000000001";
  const CASES = /\/api\/v1\/staff\/inventory-cases(\?.*)?$/;
  const ONE_CASE = new RegExp(`/api/v1/staff/inventory-cases/${CASE_ID}$`);
  const DECISION = new RegExp(`/api/v1/staff/inventory-cases/${CASE_ID}/decision$`);
  const openCase = (version: number) => ({
    caseId: CASE_ID,
    status: "OPEN",
    signal: "ADDRESS",
    version,
    intake: { intakeId: "I1", leadCode: "R-0001", wardName: "Hải Châu", parts: [{ code: "P1", location: "Floor 1" }] },
    candidate: {
      kind: "INTAKE",
      intakeId: "I2",
      code: "R-0002",
      boundary: { assetType: "HOUSE", layout: "WHOLE", wardName: "Hải Châu", addressText: "12 Lê Lợi" },
      units: [{ code: "P1", location: null }],
      ownerMatches: null,
    },
  });

  test("a manager opens a case from the menu, and a refused decision keeps what was chosen for the next Save", async ({ browser }) => {
    test.skip(!(await workspaceE2eReady()), WORKSPACE_E2E_SKIP_REASON);
    const context = await newStaffContext(browser);
    const page = await context.newPage();
    let version = 3;
    const sent: { expectedVersion?: number; outcome?: string; proceedingIntakeId?: string }[] = [];

    await page.route(CASES, (route) =>
      route.fulfill({
        json: { items: [{ caseId: CASE_ID, leadCode: "R-0001", wardName: "Hải Châu", createdAt: "2026-11-06T02:00:00Z" }], page: 0, size: 20, totalElements: 1 },
      }),
    );
    await page.route(ONE_CASE, (route) => route.fulfill({ json: openCase(version) }));
    await page.route(DECISION, async (route) => {
      sent.push(route.request().postDataJSON() as (typeof sent)[number]);
      if (sent.length === 1) {
        version = 4;
        await route.fulfill({ status: 409, json: { code: "CONCURRENT_MODIFICATION", message: "x", errors: [] } });
        return;
      }
      await route.fulfill({
        json: { ...openCase(5), status: "DECIDED", outcome: "SAME_ASSET", basis: "The same house", decidedAt: "2026-11-06T02:10:00Z" },
      });
    });

    await signInAs(page, "ADMIN");
    await expectSignedInAccount(page);
    await page.getByRole("link", { name: T.openWorkspace }).click();
    await expectListPage(page);
    await page.getByRole("navigation", { name: T.menuLabel }).getByRole("link", { name: T.menuInventoryCases }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Inventory cases" })).toBeVisible();
    await mainArea(page).getByRole("link", { name: /R-0001/ }).click();
    await expect(step(page, "Candidate")).toContainText("Intake of lead R-0002", { timeout: 20_000 });

    const decision = step(page, "Decision");
    await decision.getByLabel("Outcome").selectOption("SAME_ASSET");
    await decision.getByLabel("The intake that goes on").selectOption("I2");
    await decision.getByLabel("Basis").fill("The same house");
    await button(decision, "Save the decision").click();

    await expect(mainArea(page).getByText(I.moved, { exact: true })).toBeVisible();
    await expect(decision.getByLabel("Outcome")).toHaveValue("SAME_ASSET");
    await expect(decision.getByLabel("The intake that goes on")).toHaveValue("I2");
    await expect(decision.getByLabel("Basis")).toHaveValue("The same house");

    await button(decision, "Save the decision").click();
    await expect(mainArea(page).getByText("Same asset", { exact: true })).toBeVisible();
    await expect(button(page, "Save the decision")).toHaveCount(0);
    expect(sent.map((body) => body.expectedVersion)).toEqual([3, 4]);
    expect(sent[1]).toMatchObject({ outcome: "SAME_ASSET", proceedingIntakeId: "I2" });
    await context.close();
  });
});

// A read that fails is hard to reach on a real server: the owner's calls are stubbed. Budget: 1 login, no owner POST.
test.describe("Property confirmations when a read fails (property-create intake 6.2)", () => {
  const LIST = /\/api\/v1\/me\/property-confirmations$/;
  const DETAILS = /\/property-confirmations\/Q1\/details$/;
  const DECLINE = /\/property-confirmations\/Q1\/decline$/;
  const ADDRESS = "12 Lê Lợi";
  const snapshot = { leadCode: "R-0001", wardName: "Hải Châu", assetType: "HOUSE", address: ADDRESS, parts: [{ code: "P1", location: null }] };

  test("after a decline no address stays, and a failed Check again says so", async ({ browser }) => {
    test.skip(!(await workspaceE2eReady()), WORKSPACE_E2E_SKIP_REASON);
    const { baseURL } = test.info().project.use;
    const context = await browser.newContext({ baseURL, locale: "vi-VN", viewport: DESKTOP });
    const page = await context.newPage();
    let list: "pending" | "confirmed" | "failing" = "pending";

    await page.route(LIST, (route) => {
      if (list === "failing") return route.fulfill({ status: 500, json: { code: "INTERNAL_ERROR", message: "x", errors: [] } });
      const item =
        list === "pending"
          ? { requestId: "Q1", status: "PENDING", expiresAt: "2026-11-13T00:00:00Z" }
          : { requestId: "Q1", status: "CONFIRMED", expiresAt: "2026-11-13T00:00:00Z", details: snapshot, checkOpen: false };
      return route.fulfill({ json: { items: [item] } });
    });
    await page.route(DETAILS, (route) => route.fulfill({ json: { ...snapshot, statement: { version: "v1", text: "I confirm." } } }));
    await page.route(DECLINE, (route) => route.fulfill({ status: 204 }));

    await signInAs(page, "CUSTOMER");
    await expectSignedInAccount(page);
    await page.getByRole("link", { name: "Open your requests", exact: true }).click();

    const request = page.getByRole("listitem").filter({ hasText: "A request to confirm a property" });
    await request.getByLabel("Confirmation code").fill("ABCD2345");
    await button(request, "See the details").click();
    await expect(page.getByText(ADDRESS)).toBeVisible();

    list = "failing";
    await button(page, "This is not mine").click();
    await expect(page.getByText("Saved. This request has ended.", { exact: true })).toBeVisible();
    await expect(page.getByText("Your requests could not be read.", { exact: true })).toBeVisible();
    await expect(page.getByText(ADDRESS)).toHaveCount(0);

    list = "confirmed";
    await button(page, "Try again").click();
    await expect(button(page, "Check again")).toBeVisible();

    list = "failing";
    await button(page, "Check again").click();
    await expect(page.getByText("Something went wrong. Please try again.", { exact: true })).toBeVisible();
    await context.close();
  });
});
