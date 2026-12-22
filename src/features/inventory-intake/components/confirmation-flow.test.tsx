import { act, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
}));

import { listConfirmations } from "../services/confirmations-api";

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
