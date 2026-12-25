import { act, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { englishSessionTexts, RequireSession } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

// Only the network and the router are fakes: the session, the API client, the page and its command lock are the real ones.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: vi.fn() }),
}));

import { IntakePage } from "./intake-page";

// The whole page takes seconds to draw on a busy machine.
configure({ asyncUtilTimeout: 10_000 });

const m = en.InventoryIntake.suspensions;
const LEAD = "01JE2EHEAD0000000000000013";
const UNITS = [
  { unitId: "U1", unitCode: "A-101" },
  { unitId: "U2", unitCode: "A-102" },
];
const block = (version: number, change: Record<string, unknown> = {}) => ({
  status: "COMPLETED",
  version,
  gate: { ready: false, reasons: [] },
  suspensions: [{ id: "SP1", unitCode: "A-102", reason: "Owner away", createdAt: "2026-12-01T01:00:00Z" }],
  readiness: { state: "NONE", reasons: [], units: UNITS },
  ...change,
});

type Sent = { path: string; body: Record<string, unknown> };
/** What the server has; a command answers with `next`, or is refused without one. */
const server = { block: block(1), next: null as ReturnType<typeof block> | null, sent: [] as Sent[] };

async function answer(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  if (pathname.endsWith("/auth/session/refresh")) {
    return json(200, { accessToken: "at", expiresIn: 900, tokenType: "Bearer", user: { userId: "U-leader", fullName: "Anh Leader", roles: ["SALE_LEADER"] } });
  }
  if (request.method === "POST") {
    server.sent.push({ path: pathname.split("/inventory-intake/")[1], body: (await request.json()) as Sent["body"] });
    if (server.next === null) return json(409, { code: "CONCURRENT_MODIFICATION" });
    server.block = server.next;
    return json(200, server.block);
  }
  if (pathname.endsWith("/inventory-intake")) return json(200, server.block);
  if (pathname.endsWith(`/owner-leads/${LEAD}`)) return json(200, { id: LEAD, version: 1, assignedUserId: "U-sale", requestCode: "SV-E2EA-AA2N" });
  return json(200, { items: [] });
}

async function openPage() {
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <RequireSession texts={englishSessionTexts}>
        <IntakePage leadId={LEAD} />
      </RequireSession>
    </NextIntlClientProvider>,
  );
  await screen.findByRole("button", { name: m.add });
}
/** The form that records a suspension; each active one has its own form to release it. */
const form = () => screen.getByRole("button", { name: m.add }).closest("form") as HTMLFormElement;
const unit = () => within(form()).getByRole<HTMLSelectElement>("combobox", { name: m.appliesTo });
const reason = () => within(form()).getByRole<HTMLTextAreaElement>("textbox");
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const press = async (name: string) => {
  const button = screen.getByRole<HTMLButtonElement>("button", { name });
  await waitFor(() => expect(button.disabled).toBe(false));
  await act(async () => void fireEvent.click(button));
};

beforeEach(() => {
  Object.assign(server, { block: block(1), next: null, sent: [] });
  vi.stubGlobal("fetch", vi.fn(answer));
  document.cookie = "sv_signed_in=gen-1; path=/";
});
afterEach(() => vi.unstubAllGlobals());

describe("The suspension form of the intake page (property-create intake 4.11)", { timeout: 40_000 }, () => {
  it("suspensionForm_anotherCommandAnswers_theUnitAndTheReasonStay", async () => {
    await openPage();
    type(unit(), "U1");
    type(reason(), "Waiting for the owner");
    type(screen.getByRole("textbox", { name: new RegExp(`^${m.releaseReason}`) }), "Owner is back");
    server.next = block(2, { suspensions: [] });
    await press(m.release);
    expect(await screen.findByText(m.none)).toBeTruthy();
    expect([unit().value, reason().value]).toEqual(["U1", "Waiting for the owner"]);

    server.next = block(3);
    await press(m.add);
    await waitFor(() => expect(server.sent).toHaveLength(2));
    // Without the unit it would suspend the whole lead.
    expect(server.sent[1]).toEqual({ path: "suspensions", body: { unitId: "U1", reason: "Waiting for the owner", expectedVersion: 2 } });
  });

  it("suspensionForm_itsOwnCommandAnswers_startsAgain", async () => {
    await openPage();
    type(unit(), "U1");
    type(reason(), "Waiting for the owner");
    server.next = block(2);
    await press(m.add);
    await waitFor(() => expect(reason().value).toBe(""));
    expect([unit().value, unit().selectedOptions[0].textContent]).toEqual(["", m.wholeLead]);
    expect(server.sent).toHaveLength(1);
  });

  it("suspensionForm_itsUnitGoesWithItsOwnAnswer_isForgotten", async () => {
    await openPage();
    type(unit(), "U1");
    type(reason(), "Waiting for the owner");
    server.next = block(2, { readiness: { state: "NONE", reasons: [], units: [UNITS[1]] } });
    await press(m.add);
    await waitFor(() => expect(reason().value).toBe(""));
    expect([...unit().options].map((option) => option.textContent)).toEqual([m.wholeLead, "A-102"]);
  });

  it("suspensionForm_noUnitIsListed_saysThatItAppliesToTheWholeLead", async () => {
    server.block = block(1, { suspensions: [], readiness: { state: "NONE", reasons: [], units: [] } });
    await openPage();
    expect(within(form()).queryByRole("combobox")).toBeNull();
    expect(within(form()).getByText(m.appliesTo).nextElementSibling?.textContent).toBe(m.wholeLead);
    type(reason(), "Waiting for the owner");
    server.next = block(2);
    await press(m.add);
    await waitFor(() => expect(server.sent).toEqual([{ path: "suspensions", body: { reason: "Waiting for the owner", expectedVersion: 1 } }]));
  });
});
