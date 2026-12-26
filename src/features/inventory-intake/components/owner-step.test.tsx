import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { IntakeBlock } from "../types";

vi.mock("../services/intake-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/intake-api")>()),
  askOwnerConfirmation: vi.fn(),
}));

import { askOwnerConfirmation } from "../services/intake-api";

import { answered, hidePage, press, renderStep, type } from "./intake-page.test-support";
import { OwnerStep } from "./owner-step";

const email = () => screen.getByRole<HTMLInputElement>("textbox", { name: /^Owner's email/ });
const ISSUED = { code: "K7QM-2XPD", expiresAt: "2026-12-27T03:00:00Z", requestId: "R1" };

describe.each<[string, Partial<IntakeBlock>]>([
  ["without ownerPath", {}],
  ["with ownerPath ACCOUNT", { ownerPath: "ACCOUNT", paperOwner: null }],
])("OwnerStep of an account row %s", (_name, path) => {
  const draft: IntakeBlock = { status: "DRAFT", version: 4, ownerState: "NONE", ownerCheck: "NONE", ...path };

  beforeEach(() => {
    vi.mocked(askOwnerConfirmation).mockReset().mockResolvedValue(answered(ISSUED));
  });

  it("ownerStep_states_wordsOfToday", () => {
    const { read } = renderStep(<OwnerStep mode="read" />, { block: draft });
    expect(screen.getByRole("region", { name: "Owner confirmation" }).textContent).toBe("Owner confirmationNo request yet.");
    read({ block: { ...draft, ownerState: "WAITING" } });
    expect(screen.getByText("Waiting for the owner, until the request ends.")).toBeTruthy();
    read({ block: { ...draft, ownerState: "CONFIRMED" } });
    expect(screen.getByText("The owner has confirmed.")).toBeTruthy();
  });

  it("ownerStep_request_sendsTheEmailAndShowsTheCodeOnce", async () => {
    const { calls } = renderStep(<OwnerStep mode="act" />, { block: draft });
    type(email(), "  owner@example.com ");
    await press("Create the request");

    expect(vi.mocked(askOwnerConfirmation).mock.calls).toEqual([["L1", { ownerEmail: "owner@example.com", expectedVersion: 4 }]]);
    const code = await screen.findByRole("status");
    expect(code.textContent).toContain("Read this code to the owner by phone");
    expect(code.textContent).toContain("K7QM-2XPD");
    expect(code.textContent).toContain("It is shown once. Staff give this code and never ask for it back.");
    await waitFor(() => expect(document.activeElement).toBe(code));
    expect(email().value).toBe("");
    expect(calls.reload).toHaveBeenCalledTimes(1);

    await press("I've read it out");
    expect(screen.queryByText("K7QM-2XPD")).toBeNull();
  });

  it("ownerStep_pageHidden_forgetsEmailAndCode", async () => {
    renderStep(<OwnerStep mode="act" />, { block: draft });
    type(email(), "owner@example.com");
    await press("Create the request");
    await screen.findByText("K7QM-2XPD");
    type(email(), "next@example.com");
    hidePage();
    expect(screen.queryByText("K7QM-2XPD")).toBeNull();
    expect(email().value).toBe("");
  });

  it("ownerStep_noAddress_saysSoAndSendsNothing", async () => {
    renderStep(<OwnerStep mode="act" />, { block: draft });
    await press("Create the request");
    expect(await screen.findByText("Enter the owner's email.")).toBeTruthy();
    expect(askOwnerConfirmation).not.toHaveBeenCalled();
  });

  it("ownerStep_readMode_hasNoForm", () => {
    renderStep(<OwnerStep mode="read" />, { block: draft });
    expect([...screen.queryAllByRole("textbox"), ...screen.queryAllByRole("button")]).toEqual([]);
  });
});
