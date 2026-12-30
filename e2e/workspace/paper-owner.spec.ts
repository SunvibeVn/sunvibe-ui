import { type BrowserContext, expect, type Locator, type Page } from "@playwright/test";

import { expectSignedInAccount, MOVE_ON_TIMEOUT_MS } from "../support/auth";
import { test } from "../support/failed-page-report";
import {
  type ApiCall,
  detailHeader,
  expectListPage,
  fixture,
  historySection,
  mainArea,
  newStaffContext,
  openLead,
  recordApiCalls,
  signInAs,
  T,
  workspaceE2eReady,
  WORKSPACE_E2E_SKIP_REASON,
} from "./support/staff";

// A landlord who signs on paper, from the evidence to a completed intake (property-create paper-owner spec PU-1 to PU-3, PU-6).
// The flow in one line: the SALE selects the parts and records what the paper says, E2E Admin refuses it once because the
// paper is not in the file, the SALE records it again, the admin accepts it after a meeting, and the SALE completes. Then the
// landlord withdraws and comes back: new evidence, a call after the withdrawal, a restoration (US-9, BR-30). Last, the admin
// changes the landlord's number, and E2E Manager, who had no part in it, checks it: the result pauses and goes on (US-10).
//
// The run of the paper path (playwright.workspace.config.ts): the API started with E2E_PAPER_PATH=true (sunvibe-server
// scripts/dev/run-e2e-media-api), both seeds loaded again just before, then `E2E_PAPER_PATH=true npm run e2e:workspace`. It
// starts from L15's QUALIFIED end state of survey-checklist-review. The two cases of E-23 are stubbed in the browser.
//
// Budget: 3 logins (SALE, ADMIN, SALES_MANAGER). Every name, number and note here is invented; the landlord's number belongs to no staff
// account and no lead of the seeds. No trace, video or screenshot in this project; a failed test still
// writes a snapshot of the page into test-results, so .cursor/rules/e2e.mdc holds for that folder and no real name stands here.

test.describe.configure({ mode: "serial", timeout: 120_000 });

const L15 = fixture.lead(15);
const INTAKE_PAGE = `/workspace/owner-leads/${L15.id}/inventory-intake`;
const PATH_IS_OFF = "The paper path is off: start the API with E2E_PAPER_PATH=true";

const LANDLORD = { name: "Trần Thị Bình", phone: "0912000099", reference: "HS-2026-00012" } as const;
/** The number after the change; no account and no lead of the seeds has it. */
const NEW_PHONE = "0912000098";
/** Owners of the stubbed cases, beside the landlord above. */
const OTHER_OWNERS = ["Lê Thị Lan", "Nguyễn Văn Cường"] as const;
const NOTES = {
  refusal: "The folder is empty",
  acceptance: "Met at the home with the original paper",
  vacant: "The landlord said it is vacant",
  sameHouse: "One house with two leads",
  bothPapers: "Both papers in hand",
  back: "Called back and wants it advertised again",
  newNumber: "Uses the new number from now on",
} as const;

const P = {
  step: "Landlord's paper",
  record: "Record the evidence",
  recordAgain: "Record it again",
  recorded: "The evidence is recorded. It waits for a manager's check.",
  waiting: "Waiting for the check",
  panel: "Paper check by a manager",
  read: "Read the evidence",
  refused: "The evidence is refused.",
  notInTheFile: "The paper was not in the company file.",
  accepted: "The evidence is accepted.",
  checked: "Paper checked",
  withdraws: "The landlord withdraws",
  contact: "The landlord's contact",
  stillWanted: "Does the landlord still want this property advertised?",
} as const;

const CHECK_CONTEXT = /\/inventory-intake\/paper-check-context$/;

const step = (page: Page, name: string): Locator => mainArea(page).getByRole("region", { name, exact: true });
const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const notice = (page: Page, text: string): Locator => mainArea(page).getByText(text, { exact: true });

/** `yyyy-MM-ddTHH:mm` in Vietnam, as a manager types it. */
const vietnamTime = (at: number): string => new Date(at + 7 * 60 * 60_000).toISOString().slice(0, 16);
/** Some minutes ago: the time of the meeting. */
const minutesAgo = (minutes: number): string => vietnamTime(Date.now() - minutes * 60_000);

/** The time before which no call counts, as the panel shows it and as a time field takes it. */
async function earliestCall(panel: Locator): Promise<{ shown: string; field: string }> {
  const earliest = panel.getByText(/^Only a call or a meeting after \d{2}\/\d{2}\/\d{4} \d{2}:\d{2} counts\.$/);
  await expect(earliest).toBeVisible({ timeout: 20_000 });
  const [shown, day, month, year, time] = /(\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2})/.exec(await earliest.innerText())!;
  return { shown, field: `${year}-${month}-${day}T${time}` };
}

/** A fixed wait: a call counts only in a later minute than that time, and one that is still to come does not count. */
async function nextMinuteAfter(page: Page, field: string): Promise<string> {
  const nextMinute = Date.parse(`${field}:00+07:00`) + 60_000;
  await page.waitForTimeout(Math.max(0, nextMinute + 2_000 - Date.now()));
  return vietnamTime(nextMinute);
}

async function recordEvidence(landlord: Locator): Promise<void> {
  await landlord.getByLabel("Landlord's name").fill(LANDLORD.name);
  await landlord.getByLabel("Landlord's phone").fill(LANDLORD.phone);
  await landlord.getByLabel("Kind of paper").selectOption("SALE_CONTRACT");
  await landlord.getByLabel("Date on the paper").fill("2019-05-20");
  await landlord.getByLabel("File reference").fill(LANDLORD.reference);
  await button(landlord, P.record).click();
}

test.describe("A landlord who signs on paper (property-create paper-owner P8)", () => {
  let saleContext: BrowserContext;
  let sale: Page;
  let adminContext: BrowserContext;
  let admin: Page;
  let managerContext: BrowserContext;
  let manager: Page;
  /** Every address the browsers asked for or stood on, and what they kept at the moments a name was on screen. */
  const addresses: string[] = [];
  const kept: string[] = [];

  const remember = async (page: Page): Promise<void> => {
    kept.push(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie])));
  };

  /** None of these values is in an address that was asked for, nor in what a browser kept (BR-14). */
  const expectNowhere = (secrets: readonly string[]): void => {
    for (const [index, secret] of secrets.entries()) {
      const forms = [secret, encodeURIComponent(secret), encodeURIComponent(secret).replaceAll("%20", "+")];
      const found = [...addresses, ...kept].some((text) => forms.some((form) => text.includes(form)));
      expect(found, `value ${index + 1} in an address or a storage`).toBe(false);
    }
  };

  test.beforeAll(async ({ browser }) => {
    test.skip(!(await workspaceE2eReady()), WORKSPACE_E2E_SKIP_REASON);
    saleContext = await newStaffContext(browser);
    adminContext = await newStaffContext(browser);
    managerContext = await newStaffContext(browser);
    for (const context of [saleContext, adminContext, managerContext]) {
      context.on("request", (request) => addresses.push(request.url()));
      context.on("page", (page) => page.on("framenavigated", (frame) => addresses.push(frame.url())));
    }
    sale = await saleContext.newPage();
    admin = await adminContext.newPage();
    manager = await managerContext.newPage();
  });

  test.afterAll(async () => {
    await saleContext?.close();
    await adminContext?.close();
    await managerContext?.close();
  });

  test("PU-1, PU-2: the Sale records what the paper says, and it waits", async () => {
    await signInAs(sale, "SALE");
    await expectSignedInAccount(sale);
    await sale.getByRole("link", { name: T.openWorkspace }).click();
    await expectListPage(sale);
    await openLead(sale, L15);
    await expect(detailHeader(sale)).toContainText("Qualified", { timeout: 20_000 });
    await step(sale, "Inventory intake").getByRole("link", { name: "Open the intake", exact: true }).click();

    const parts = step(sale, "Parts");
    const boxes = parts.getByRole("checkbox");
    await expect(boxes.first()).toBeVisible({ timeout: 20_000 });
    for (const box of await boxes.all()) if ((await box.isEnabled()) && !(await box.isChecked())) await box.check();
    await button(parts, "Save the selection").click();

    const landlord = step(sale, P.step);
    await expect(landlord, PATH_IS_OFF).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });
    await expect(step(sale, "Owner confirmation")).toHaveCount(0);
    await expect(landlord).toContainText("Don't write an identity number.");
    await recordEvidence(landlord);
    await expect(notice(sale, P.recorded)).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });
    await expect(landlord).toContainText(P.waiting);
    // Nothing typed stays on the page, and a Sale has no check panel.
    await expect(mainArea(sale)).not.toContainText(LANDLORD.name);
    await expect(step(sale, P.panel)).toHaveCount(0);
    await remember(sale);
  });

  test("PU-3: an admin reads the evidence by a press and refuses it, because the paper is not in the file", async () => {
    await signInAs(admin, "ADMIN");
    await expectSignedInAccount(admin);
    const calls: ApiCall[] = recordApiCalls(admin);
    const looks = () => calls.filter((call) => CHECK_CONTEXT.test(call.url.pathname)).length;
    await admin.goto(INTAKE_PAGE);

    const panel = step(admin, P.panel);
    await expect(button(panel, P.read)).toBeEnabled({ timeout: 20_000 });
    await admin.waitForLoadState("networkidle");
    // Each look is logged, so the page reads nothing by itself.
    expect(looks()).toBe(0);
    await button(panel, P.read).click();
    await expect(panel).toContainText(LANDLORD.name, { timeout: 20_000 });
    await expect(panel).toContainText(LANDLORD.reference);
    expect(looks()).toBe(1);
    await remember(admin);

    const refuse = panel.getByRole("form", { name: "Refuse", exact: true });
    await refuse.getByLabel("Reason").selectOption("DOCUMENT_MISSING");
    await refuse.getByLabel("Who sent the lead").selectOption("NOT_ASKED");
    await refuse.getByLabel("What you found").fill(NOTES.refusal);
    await button(refuse, "Refuse the evidence").click();
    await expect(notice(admin, P.refused)).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });
    await expect(mainArea(admin)).not.toContainText(LANDLORD.name);

    // The Sale reads the reason and never the note.
    await sale.reload();
    const landlord = step(sale, P.step);
    await expect(landlord).toContainText(P.notInTheFile, { timeout: 20_000 });
    await expect(mainArea(sale)).not.toContainText(NOTES.refusal);
    await recordEvidence(landlord);
    await expect(notice(sale, P.recorded)).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });
    await expect(landlord).toContainText(P.waiting);
  });

  test("PU-3: the admin accepts it after a meeting", async () => {
    await admin.reload();
    const panel = step(admin, P.panel);
    await button(panel, P.read).click({ timeout: 20_000 });
    const accept = panel.getByRole("form", { name: "Accept", exact: true });
    await expect(accept).toBeVisible({ timeout: 20_000 });
    await expect(button(accept, "Accept the evidence")).toBeDisabled();
    await accept.getByRole("radio", { name: "In person, with the original paper", exact: true }).check();
    await accept.getByLabel("Time of the meeting").fill(minutesAgo(10));
    await accept.getByLabel("Who sent the lead").selectOption("LANDLORD");
    await accept.getByRole("checkbox", { name: `The name on the paper is ${LANDLORD.name}` }).check();
    await accept.getByLabel("What you heard").fill(NOTES.acceptance);
    await remember(admin);
    await button(accept, "Accept the evidence").click();
    await expect(notice(admin, P.accepted)).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });
    await expect(mainArea(admin)).not.toContainText(LANDLORD.name);

    await sale.reload();
    const landlord = step(sale, P.step);
    await expect(landlord.getByText(P.checked, { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(button(landlord, P.recordAgain)).toHaveCount(0);
    await expect(mainArea(sale)).not.toContainText(NOTES.acceptance);
  });

  test("US-5, US-6: target, availability, preview, completion", async () => {
    const target = step(sale, "Target");
    await target.getByRole("radio", { name: "Create a new property", exact: true }).check();
    const main = target.getByLabel("Main part");
    if ((await main.count()) > 0) await main.selectOption({ index: 1 });
    await button(target, "Save the target").click();

    const availability = step(sale, "Availability");
    await expect(availability).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });
    for (const state of await availability.getByLabel("State").all()) await state.selectOption("VACANT");
    for (const note of await availability.getByLabel("Note").all()) await note.fill(NOTES.vacant);
    await button(availability, "Save availability").click();

    const preview = step(sale, "Preview");
    await expect(button(preview, "Complete the intake")).toBeVisible({ timeout: 20_000 });
    await expect(preview).toContainText(LANDLORD.name);
    await expect(preview).toContainText(P.checked);
    // The preview never shows how to reach the landlord.
    expect((await preview.innerText()).replace(/\D/g, "")).not.toContain(LANDLORD.phone.slice(1));
    await remember(sale);

    await button(preview, "Complete the intake").click();
    await expect(notice(sale, "The intake is completed.")).toBeVisible({ timeout: 20_000 });
    await expect(step(sale, "Result")).toContainText("Usable");
  });

  test("E-23: a case asks about two owners, and its answer is corrected", async () => {
    const [ASKED, ANSWERED] = ["01JE2ECASE0000000000000011", "01JE2ECASE0000000000000012"];
    const one = (caseId: string, rest = "") => new RegExp(`/api/v1/staff/inventory-cases/${caseId}${rest}$`);
    const owner = (fullName: string) => ({ kind: "PAPER", fullName, documentType: "SALE_CONTRACT", documentDate: "2019-05-20" });
    const [waiting, first, second] = [owner(LANDLORD.name), owner(OTHER_OWNERS[0]), owner(OTHER_OWNERS[1])];
    const facts = (caseId: string, leadCode: string) => ({
      caseId,
      signal: "ADDRESS",
      intake: { intakeId: "I1", leadCode, wardName: "Hải Châu", parts: [{ code: "P1", location: "Floor 1" }] },
      candidate: {
        kind: "INTAKE",
        intakeId: "I2",
        code: "R-0002",
        boundary: { assetType: "HOUSE", layout: "WHOLE", wardName: "Hải Châu", addressText: "12 Lê Lợi" },
        units: [{ code: "P1", location: null }],
        ownerMatches: null,
      },
    });
    const asked = (version: number, proofId: string, other: typeof first) => ({
      ...facts(ASKED, "R-0001"),
      status: "OPEN",
      version,
      waitingIntakeId: null,
      ownerSides: [
        { intakeId: "I1", proofId: "PR1", answerNeeded: true, owner: waiting },
        { intakeId: "I2", proofId, answerNeeded: true, owner: other },
      ],
      ownerAnswers: [],
      ownerAnswerDue: false,
    });
    const answered = (version: number, answer: string, mayAnswer: boolean) => ({
      ...facts(ANSWERED, "R-0003"),
      status: "DECIDED",
      version,
      outcome: "SAME_ASSET",
      basis: NOTES.sameHouse,
      decidedAt: "2026-11-06T02:10:00Z",
      waitingIntakeId: "I1",
      ownerSides: [
        { intakeId: "I1", proofId: "PR1", answerNeeded: false, owner: waiting },
        { intakeId: "I2", proofId: "PR2", answerNeeded: false, owner: first },
      ],
      ownerAnswers: [{ proofId: "PR1", answer, answeredAt: "2026-11-06T02:10:00Z", due: false, mayAnswer, owner: waiting, otherOwner: first }],
      ownerAnswerDue: false,
    });

    let now = asked(3, "PR2", first);
    const sent: Record<string, unknown>[] = [];
    await admin.route(/\/api\/v1\/staff\/inventory-cases(\?.*)?$/, (route) => {
      const due = new URL(route.request().url()).searchParams.get("status") === "ANSWER_DUE";
      const item = due ? { caseId: ANSWERED, leadCode: "R-0003", ownerAnswerDue: true } : { caseId: ASKED, leadCode: "R-0001", ownerAnswerDue: false };
      return route.fulfill({ json: { items: [{ ...item, wardName: "Hải Châu", createdAt: "2026-11-06T02:00:00Z" }], page: 0, size: 20, totalElements: 1 } });
    });
    await admin.route(one(ASKED), (route) => route.fulfill({ json: now }));
    await admin.route(one(ASKED, "/decision"), async (route) => {
      sent.push(route.request().postDataJSON() as Record<string, unknown>);
      if (sent.length === 1) {
        now = asked(4, "PR9", second);
        return route.fulfill({ status: 409, json: { code: "CONCURRENT_MODIFICATION", message: "x", errors: [] } });
      }
      const { ownerSides, ...rest } = now;
      const sides = ownerSides.map((side) => ({ ...side, answerNeeded: false }));
      const decision = { status: "DECIDED", outcome: "SAME_ASSET", basis: NOTES.sameHouse, decidedAt: "2026-11-06T02:10:00Z", waitingIntakeId: "I1" };
      return route.fulfill({ json: { ...rest, ...decision, version: 5, ownerSides: sides } });
    });
    await admin.route(one(ANSWERED), (route) => route.fulfill({ json: answered(8, "OTHER_PERSON", true) }));
    await admin.route(one(ANSWERED, "/owner-answers"), (route) => {
      sent.push(route.request().postDataJSON() as Record<string, unknown>);
      return route.fulfill({ json: answered(9, "SAME_PERSON", false) });
    });

    await admin.getByRole("navigation", { name: T.menuLabel }).getByRole("link", { name: T.menuInventoryCases }).click();
    await expect(admin.getByRole("heading", { level: 1, name: "Inventory cases" })).toBeVisible();
    await mainArea(admin).getByRole("link", { name: /R-0001/ }).click();
    const decision = step(admin, "Decision");
    await decision.getByLabel("Outcome").selectOption("SAME_ASSET", { timeout: 20_000 });
    await decision.getByLabel("The intake that goes on").selectOption("I2");
    await expect(decision).toContainText("Lê Thị Lan");
    await decision.getByLabel("Are the two owners one person?").selectOption("SAME_PERSON");
    await decision.getByLabel("Basis").fill(NOTES.sameHouse);
    await remember(admin);
    await button(decision, "Save the decision").click();

    // Somebody else stands on the other side now: the answer was not about them.
    await expect(notice(admin, "Something changed on this intake. The page has been reloaded.")).toBeVisible();
    await expect(decision).toContainText("Nguyễn Văn Cường");
    await expect(decision.getByLabel("Are the two owners one person?")).toHaveValue("");
    await expect(decision.getByLabel("Basis")).toHaveValue(NOTES.sameHouse);
    await decision.getByLabel("Are the two owners one person?").selectOption("OTHER_PERSON");
    await button(decision, "Save the decision").click();
    await expect(notice(admin, "Same asset")).toBeVisible();

    // The route left behind stays mounted (Activity): no name stays in it.
    await admin.getByRole("link", { name: "Back to cases", exact: true }).click();
    await expect(admin.getByRole("heading", { level: 1, name: "Inventory cases" })).toBeVisible();
    expect(await admin.evaluate((name) => document.body.innerHTML.includes(name), second.fullName)).toBe(false);

    await button(admin, "Answer due").click();
    const due = mainArea(admin).getByRole("link", { name: /R-0003/ });
    await expect(due).toContainText("Answer due");
    await due.click();
    const answer = step(admin, "Are the owners one person?");
    await expect(answer).toContainText("Different people,", { timeout: 20_000 });
    await expect(answer.getByRole("heading", { name: "Correct the answer", exact: true })).toBeVisible();
    await answer.getByLabel("Are the owners one person?").selectOption("SAME_PERSON");
    await answer.getByLabel("Basis").fill(NOTES.bothPapers);
    await remember(admin);
    await button(answer, "Save the answer").click();
    await expect(notice(admin, "The answer is saved.")).toBeVisible();
    await expect(answer).toContainText("Same person,");
    await expect(button(answer, "Save the answer")).toHaveCount(0);

    expect(sent).toEqual([
      { outcome: "SAME_ASSET", proceedingIntakeId: "I2", ownerAnswer: "SAME_PERSON", basis: NOTES.sameHouse, expectedVersion: 3 },
      { outcome: "SAME_ASSET", proceedingIntakeId: "I2", ownerAnswer: "OTHER_PERSON", basis: NOTES.sameHouse, expectedVersion: 4 },
      { proofId: "PR1", otherProofId: "PR2", answer: "SAME_PERSON", basis: NOTES.bothPapers, expectedVersion: 8 },
    ]);
  });

  test("BR-14: name, phone and notes are in no address and in no storage of either browser", async () => {
    await remember(sale);
    await remember(admin);
    // What is searched is there to be searched.
    expect([addresses.length > 0, kept.length]).toEqual([true, 8]);
    const notes = [NOTES.refusal, NOTES.acceptance, NOTES.sameHouse, NOTES.bothPapers];
    const secrets = [LANDLORD.name, LANDLORD.phone.slice(1), LANDLORD.reference, ...OTHER_OWNERS, ...notes];
    expectNowhere(secrets);
  });

  test("US-9: the Sale records a withdrawal, and the result stops", async () => {
    await sale.getByRole("link", { name: "Back to the lead", exact: true }).click();
    const section = step(sale, "Inventory intake");
    const withdrawal = section.getByRole("region", { name: P.withdraws, exact: true });
    await button(withdrawal, "Record that the landlord withdraws").click({ timeout: 20_000 });
    // A Sale stops this property alone; the day is today's until somebody changes it.
    await expect(withdrawal.getByRole("radio")).toHaveCount(0);
    await withdrawal.getByLabel("How 43space was told").selectOption("PHONE_CALL");
    await withdrawal.getByLabel("Who said so").selectOption("LANDLORD");
    await button(withdrawal, "Withdraw this property").click();
    await expect(withdrawal).toContainText("The withdrawal is recorded.", { timeout: MOVE_ON_TIMEOUT_MS });
    await expect(withdrawal).toContainText("The result of this lead is suspended.");
    await expect(section.getByText("Suspended", { exact: true })).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });

    await sale.reload();
    const entry = historySection(sale).locator("tbody tr").filter({ hasText: /Intake #\d+ suspended/ });
    await expect(entry).toHaveCount(1, { timeout: 20_000 });
    await expect(entry).toContainText(fixture.sale.name);
    await expect(entry).toContainText(vietnamTime(Date.now()).slice(0, 10).split("-").reverse().join("/"));
  });

  test("BR-30: new evidence, a call after the withdrawal, a restoration", async () => {
    await step(sale, "Inventory intake").getByRole("link", { name: "Open the intake", exact: true }).click();
    await expect(step(sale, "Result")).toContainText("Suspended", { timeout: 20_000 });
    await expect(step(sale, "Restore the result")).toHaveCount(0);
    const landlord = step(sale, P.step);
    await recordEvidence(landlord);
    await expect(notice(sale, P.recorded)).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });
    await expect(landlord).toContainText(P.waiting);

    await admin.goto(INTAKE_PAGE);
    const panel = step(admin, P.panel);
    await button(panel, P.read).click({ timeout: 20_000 });
    const stopped = await earliestCall(panel);
    await expect(panel).toContainText("Do you still want this property advertised?");

    const accept = panel.getByRole("form", { name: "Accept", exact: true });
    await accept.getByRole("radio", { name: "By phone", exact: true }).check();
    await accept.getByLabel("Time of the call").fill(stopped.field);
    await accept.getByLabel("Who sent the lead").selectOption("OTHER_NOT_STAFF");
    await accept.getByRole("checkbox", { name: "A number I read on the original paper", exact: true }).check();
    await accept.getByRole("checkbox", { name: /^The number in the landlord's record/ }).check();
    await accept.getByRole("checkbox", { name: `The name on the paper is ${LANDLORD.name}` }).check();
    await accept.getByLabel("What you heard").fill(NOTES.back);
    await expect(accept).toContainText("Still needed: whether the landlord wants it advertised.");
    await accept.getByRole("group", { name: P.stillWanted }).getByRole("radio", { name: "Yes", exact: true }).check();
    await remember(admin);
    await button(accept, "Accept the evidence").click();
    await expect(accept).toContainText(`The time has to be after ${stopped.shown}.`);

    await accept.getByLabel("Time of the call").fill(await nextMinuteAfter(admin, stopped.field));
    await button(accept, "Accept the evidence").click();
    await expect(notice(admin, P.accepted)).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });
    await expect(mainArea(admin)).not.toContainText(LANDLORD.name);

    await sale.reload();
    await button(step(sale, "Restore the result"), "Restore").click({ timeout: 20_000 });
    await expect(step(sale, "Result")).toContainText("Usable", { timeout: MOVE_ON_TIMEOUT_MS });
    await expect(mainArea(sale)).not.toContainText(NOTES.back);
    await remember(sale);
    expectNowhere([LANDLORD.name, LANDLORD.phone.slice(1), LANDLORD.reference, NOTES.back]);
  });

  test("US-10: a manager changes the number, the result pauses, somebody else checks it, the result goes on", async () => {
    // A login and up to a minute until a call after the change can count.
    test.setTimeout(180_000);
    await admin.goto(INTAKE_PAGE);
    const contact = step(admin, P.contact);
    await button(contact, "Read the landlord's record").click({ timeout: 20_000 });
    const change = contact.getByRole("form", { name: "Change the name or the phone", exact: true });
    await expect(change).toContainText("1 property pauses until somebody else has checked this.", { timeout: 20_000 });
    await expect(change).toContainText(/\d+ (person|people) can still check this\./);
    await change.getByRole("textbox", { name: "Phone" }).fill(NEW_PHONE);
    // Whether the lead's phone still counts is the seed's; without one the change needs a tick.
    const deadEnd = change.getByRole("checkbox");
    if ((await deadEnd.count()) > 0) await deadEnd.check();
    await button(change, "Save the new contact").click();
    await expect(contact).toContainText("The change is stored. Somebody else has to check the contact now.", { timeout: MOVE_ON_TIMEOUT_MS });
    await expect(contact).toContainText("Phone waiting for a check");
    await remember(admin);

    await sale.reload();
    await expect(step(sale, "Result")).toContainText("Suspended", { timeout: 20_000 });

    // Whoever changed it cannot check it.
    const own = step(admin, P.panel);
    await button(own, P.read).click();
    await expect(own).toContainText("Somebody else has to check this:", { timeout: 20_000 });
    await expect(own.getByRole("form", { name: "Check the contact again", exact: true })).toHaveCount(0);

    await signInAs(manager, "SALES_MANAGER");
    await expectSignedInAccount(manager);
    await manager.goto(INTAKE_PAGE);
    const panel = step(manager, P.panel);
    await button(panel, P.read).click({ timeout: 20_000 });
    const check = panel.getByRole("form", { name: "Check the contact again", exact: true });
    await expect(check).toBeVisible({ timeout: 20_000 });
    const changed = await earliestCall(panel);
    await check.getByRole("radio", { name: "Use the new contact", exact: true }).check();
    await check.getByRole("radio", { name: "By phone", exact: true }).check();
    await check.getByLabel("Who sent the lead").selectOption("OTHER_NOT_STAFF");
    await check.getByRole("checkbox", { name: "A number I read on the original paper", exact: true }).check();
    await check.getByRole("checkbox", { name: `The number in use afterwards: +84${NEW_PHONE.slice(1)}`, exact: true }).check();
    await check.getByRole("checkbox", { name: `The name on the paper is ${LANDLORD.name}` }).check();
    await check.getByLabel("What you heard").fill(NOTES.newNumber);
    await remember(manager);
    await check.getByLabel("Time of the call").fill(await nextMinuteAfter(manager, changed.field));
    await button(check, "Save the check").click();
    await expect(notice(manager, "The contact is checked. What waited for it can go on.")).toBeVisible({ timeout: MOVE_ON_TIMEOUT_MS });

    // The result goes on by itself: nothing is restored.
    await sale.reload();
    await expect(step(sale, "Result")).toContainText("Usable", { timeout: 20_000 });
    await expect(step(sale, "Restore the result")).toHaveCount(0);
    await expect(mainArea(sale)).not.toContainText(NOTES.newNumber);
    await remember(sale);
    expectNowhere([LANDLORD.name, LANDLORD.phone.slice(1), NEW_PHONE.slice(1), LANDLORD.reference, NOTES.newNumber]);
  });
});
