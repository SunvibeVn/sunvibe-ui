import { act, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { englishSessionTexts, RequireSession } from "@/features/auth/client";
import { listFlash, tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";

// Only the network, the router and the agreement's part are fakes: the lead page and its intake section are the real ones.
const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => router,
}));
vi.mock("@/features/brokerage-agreement", () => ({ EligibilitySection: () => null }));

import { LeadDetailView } from "./lead-detail-view";

// The whole page takes seconds to draw on a busy machine.
configure({ asyncUtilTimeout: 10_000 });

const USER = "01JE2EUSERA0000000000000AA";
const LEAD = "01JE2EHEAD0000000000000013";
const OWNER = "Owner of the lead";
const LANDLORD = { proofId: "PR1", landlordVersion: 2, affectedProperties: 3 };
const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const gone = () => json(404, { code: "OWNER_LEAD_NOT_FOUND" });

/** `record` answers the withdrawal; `after` answers what can be recorded, once one was sent. */
type Answer = () => Response | Promise<Response>;
const lead = () =>
  json(200, { id: LEAD, version: 1, requestCode: "SV-E2EA-AA2N", status: "QUALIFIED", intent: "LONG_TERM_RENT", contactName: OWNER, duplicateCandidates: [] });
const server = { landlord: null as typeof LANDLORD | null, lead: lead as Answer, record: gone as Answer, after: gone as Answer, sent: 0 };

async function answer(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname.endsWith("/auth/session/refresh")) {
    return json(200, { accessToken: "at", expiresIn: 900, tokenType: "Bearer", user: { userId: USER, fullName: "Anh Sale", roles: ["SALES_MANAGER"] } });
  }
  if (pathname.endsWith("/landlord-withdrawals")) {
    if (request.method === "POST") {
      server.sent += 1;
      return server.record();
    }
    const scopes = server.landlord === null ? ["PROPERTY"] : ["LANDLORD"];
    return server.sent > 0 ? server.after() : json(200, { scopes, version: 3, landlord: server.landlord, withdrawals: null });
  }
  if (pathname.endsWith("/inventory-intake")) return json(404, { code: "NOT_FOUND" });
  if (pathname.endsWith("/survey")) return json(200, { leadId: LEAD, intentCycle: 1, appointments: [], resumptions: [] });
  if (pathname.endsWith(`/owner-leads/${LEAD}`)) return server.lead();
  return json(200, { items: [] });
}

const press = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const choose = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function openLead(): Promise<void> {
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <RequireSession texts={englishSessionTexts}>
        <LeadDetailView leadId={LEAD} />
      </RequireSession>
    </NextIntlClientProvider>,
  );
  await screen.findByRole("button", { name: en.InventoryIntake.withdrawal.open });
  expect(document.body.textContent).toContain(OWNER);
}

/** Opens the lead and sends a withdrawal. */
async function withdraw(send: string | RegExp): Promise<void> {
  await openLead();
  await press(en.InventoryIntake.withdrawal.open);
  choose(/^How 43space was told/, "PHONE_CALL");
  choose(/^Who said so/, "LANDLORD");
  await press(send);
  await waitFor(() => expect(server.sent).toBe(1));
}

beforeAll(() => {
  // jsdom lays nothing out: it has no scrollIntoView.
  Element.prototype.scrollIntoView = () => undefined;
});
beforeEach(() => {
  Object.assign(server, { landlord: null, lead, record: gone, after: gone, sent: 0 });
  router.replace.mockClear();
  tabDrafts.resetFor(null);
  listFlash.resetFor(null);
  vi.stubGlobal("fetch", vi.fn(answer));
  document.cookie = "sv_signed_in=gen-1; path=/";
});
afterEach(() => vi.unstubAllGlobals());

describe("LeadDetailView, a withdrawal the server refuses (SV-353)", { timeout: 60_000 }, () => {
  it("withdrawal_leadGone_forgetsTheLeadAndSaysOnTheListThatNothingWasStored", async () => {
    await withdraw("Withdraw this property");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/workspace/owner-leads"));
    expect(document.body.textContent).not.toContain(OWNER);
    expect(listFlash.take(USER)).toBe("withdrawalNotStored");
  });

  it("withdrawal_ofEverything_leadGone_leavesToo", async () => {
    server.landlord = LANDLORD;
    await withdraw("Stop 3 properties");
    await waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1));
    expect(document.body.textContent).not.toContain(OWNER);
    expect(listFlash.take(USER)).toBe("withdrawalNotStored");
  });

  it("withdrawal_leadGone_forgetsTheLeadWithoutAnotherRead", async () => {
    server.after = () => new Promise(() => undefined);
    await withdraw("Withdraw this property");
    await waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1));
    expect(document.body.textContent).not.toContain(OWNER);
  });

  it("withdrawal_stored_leadGone_leavesAndSaysThatItIsRecorded", async () => {
    server.record = () => json(200, { workStopped: true, resultStopped: false, propertyStoppedForOtherLeads: false, properties: 0 });
    await withdraw("Withdraw this property");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/workspace/owner-leads"));
    expect(document.body.textContent).not.toContain(OWNER);
    expect(listFlash.take(USER)).toBe("withdrawalStored");
  });

  it("withdrawal_refusedOtherwise_leadGone_saysThatNothingWasStored", async () => {
    server.record = () => json(409, { code: "CONCURRENT_MODIFICATION" });
    await withdraw("Withdraw this property");
    await waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1));
    expect(listFlash.take(USER)).toBe("withdrawalNotStored");
  });

  it("withdrawal_perhapsStored_leadGone_leavesAndSaysThatItIsNotCertain", async () => {
    server.record = () => json(503, { code: "CHANGE_IN_PROGRESS" });
    await withdraw("Withdraw this property");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/workspace/owner-leads"));
    expect(document.body.textContent).not.toContain(OWNER);
    expect(listFlash.take(USER)).toBe("withdrawalUnsure");
  });

  it("withdrawal_ofEverything_onlyTheEvidenceGone_staysOnTheLead", async () => {
    server.landlord = LANDLORD;
    server.after = () => json(200, { scopes: ["PROPERTY"], version: 3, landlord: null, withdrawals: null });
    await withdraw("Stop 3 properties");
    expect(await screen.findByText(en.InventoryIntake.withdrawal.failed.evidenceGone)).toBeTruthy();
    expect([router.replace.mock.calls, document.body.textContent?.includes(OWNER)]).toEqual([[], true]);
  });

  it("withdrawal_refusedOnALeadStillSeen_staysOnTheLead", async () => {
    server.record = server.after = () => json(403, { code: "INTAKE_NOT_ASSIGNEE" });
    await withdraw("Withdraw this property");
    expect(await screen.findByText(en.InventoryIntake.withdrawal.failed.noRight)).toBeTruthy();
    expect([router.replace.mock.calls, document.body.textContent?.includes(OWNER)]).toEqual([[], true]);
  });
});

describe("LeadDetailView, kept whole by the browser for Back (SV-353)", { timeout: 60_000 }, () => {
  const show = (persisted: boolean) => act(async () => void window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted })));

  it("restoredByTheBrowser_theLeadIsForgottenAndReadAgain", async () => {
    await openLead();
    // Every page is shown once when it opens: that forgets and reads nothing.
    let reads = 0;
    let late = () => undefined as void;
    server.lead = () => {
      reads += 1;
      return new Promise<Response>((resolve) => void (late = () => resolve(gone())));
    };
    await show(false);
    expect([reads, document.body.textContent?.includes(OWNER)]).toEqual([0, true]);

    // The lead went to somebody else meanwhile: its contact does not wait for the answer.
    await show(true);
    expect([reads, document.body.textContent?.includes(OWNER)]).toEqual([1, false]);
    await act(async () => late());
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/workspace/owner-leads"));
    expect(listFlash.take(USER)).toBe("leadNotFound");
  });

  it("leftForAnotherSite_theContactGoesAtOnce", async () => {
    // The browser may keep the page as it stands, and show that picture first.
    await openLead();
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(document.body.textContent).not.toContain(OWNER);
  });

  it("restoredByTheBrowser_aLeadStillSeen_showsAgain", async () => {
    await openLead();
    await show(true);
    await screen.findByRole("button", { name: en.InventoryIntake.withdrawal.open });
    expect([router.replace.mock.calls, document.body.textContent?.includes(OWNER)]).toEqual([[], true]);
  });
});
