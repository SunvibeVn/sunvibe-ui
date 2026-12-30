import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { siteConfig } from "@/config/site";
import en from "@/i18n/messages/en.json";

// Edges only: the signed-in user and the read of the requests.
vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  RequireSession: ({ children }: { children: ReactNode }) => children,
  useSession: () => ({ status: "signed-in", user: { userId: "u-owner", roles: [] } }),
}));
vi.mock("../services/confirmations-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/confirmations-api")>()),
  listConfirmations: vi.fn(),
  withdrawConfirmation: vi.fn(),
  enterCheckPhrase: vi.fn(),
}));

import { enterCheckPhrase, listConfirmations, withdrawConfirmation } from "../services/confirmations-api";

import { PropertyConfirmationsSection } from "./confirmation-flow";

const refusal = (status: number) => ({ ok: false as const, kind: "http" as const, status, fieldErrors: [], correlationId: "c0ffee12" });

async function open() {
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <PropertyConfirmationsSection />
    </NextIntlClientProvider>,
  );
  await act(async () => undefined);
}

describe("PropertyConfirmationsSection, a read without requests", () => {
  beforeEach(() => void vi.mocked(listConfirmations).mockReset());

  it("intakeOff_saysItIsNotAvailable_andOffersNoRetry (SV-161)", async () => {
    vi.mocked(listConfirmations).mockResolvedValue(refusal(404));
    await open();
    expect(screen.getByText("Property confirmations are not available.")).toBeTruthy();
    expect(screen.queryByText("Your requests could not be read.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByRole("link", { name: "Back to your account" })).toBeTruthy();
  });

  it("readFailed_saysSoWithItsCode_andOffersAnotherTry", async () => {
    vi.mocked(listConfirmations).mockResolvedValue(refusal(503));
    await open();
    expect(screen.getByText("Your requests could not be read.")).toBeTruthy();
    expect(screen.getByText("Support code: c0ffee12")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

describe("PropertyConfirmationsSection, a request that is not found (paper owner PU-11)", () => {
  const gone = "This request is no longer here. The page has been reloaded.";
  const item = { requestId: "Q1", status: "CONFIRMED" as const, expiresAt: "2027-01-13T00:00:00Z", checkOpen: true };
  const submit = async (button: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name: button })));

  beforeEach(() => {
    Element.prototype.scrollIntoView = () => undefined;
    vi.mocked(listConfirmations).mockReset().mockResolvedValue({ ok: true, data: { items: [item] }, status: 200, replayed: false });
  });

  it("withdrawalNotFound_namesTheAddressOfTheSite", async () => {
    vi.mocked(withdrawConfirmation).mockResolvedValue(refusal(404));
    await open();
    fireEvent.change(screen.getByLabelText(/^Password|^Your password|password/i, { selector: "input" }), { target: { value: "secret" } });
    await submit(en.InventoryIntake.account.withdraw);
    expect(screen.getByText(`This request is no longer here. If you want us to stop, write to ${siteConfig.contactEmail}. The page has been reloaded.`)).toBeTruthy();
    expect([screen.queryByText(gone), vi.mocked(listConfirmations).mock.calls.length]).toEqual([null, 2]);
  });

  it("phraseNotFound_keepsItsWords", async () => {
    vi.mocked(enterCheckPhrase).mockResolvedValue(refusal(404));
    await open();
    fireEvent.change(screen.getByLabelText(new RegExp(`^${en.InventoryIntake.account.phrase}`)), { target: { value: "AB12CD" } });
    await submit(en.InventoryIntake.account.submitPhrase);
    expect(screen.getByText(gone)).toBeTruthy();
    expect(document.body.textContent).not.toContain("write to");
  });
});
