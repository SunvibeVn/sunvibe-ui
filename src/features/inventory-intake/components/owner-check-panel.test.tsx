import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { IntakeBlock, OwnerCheckContext } from "../types";

vi.mock("../services/intake-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/intake-api")>()),
  getOwnerCheckContext: vi.fn(),
  startOwnerCheck: vi.fn(),
  refuseOwnerCheck: vi.fn(),
}));

import { getOwnerCheckContext, refuseOwnerCheck, startOwnerCheck } from "../services/intake-api";

import { answered, ASSIGNEE, MANAGER, press, renderStep, type } from "./intake-page.test-support";
import { OwnerCheckPanel } from "./owner-check-panel";

const CONTEXT: OwnerCheckContext = {
  proofId: "PR1",
  accountAddressMasked: "o***@example.com",
  accountAgeDays: 12,
  confirmedAt: "2026-12-20T03:00:00Z",
  basis: null,
  signals: { accountProofs: 1, accountRefusals: 2, creatorProofs: 3, creatorRefusals: 4, otherOpenLeadsOfPhone: 5, otherOwnersOnPhone: 0 },
  refusals: [{ basis: "A stranger answered", checkedAt: "2026-12-19T03:00:00Z" }],
};
const basis = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: /^Basis/ });

describe.each<[string, Partial<IntakeBlock>]>([
  ["without ownerPath", {}],
  ["with ownerPath ACCOUNT", { ownerPath: "ACCOUNT", paperOwner: null }],
])("OwnerCheckPanel of an account row %s", (_name, path) => {
  const due: IntakeBlock = { status: "OWNER_CONFIRMED", version: 5, ownerState: "CONFIRMED", ownerCheck: "REQUIRED", ...path };

  beforeEach(() => {
    vi.mocked(getOwnerCheckContext).mockReset().mockResolvedValue(answered(CONTEXT));
    vi.mocked(startOwnerCheck).mockReset().mockResolvedValue(answered({ phrase: "RIVER-42", expiresAt: new Date(Date.now() + 600_000).toISOString() }));
    vi.mocked(refuseOwnerCheck).mockReset();
  });

  it("ownerCheckPanel_managerWhoIsNotTheAssignee_readsByItself", async () => {
    renderStep(<OwnerCheckPanel />, { block: due, viewer: MANAGER });
    const panel = screen.getByRole("region", { name: "Owner check by a manager" });
    expect(await within(panel).findByText("o***@example.com")).toBeTruthy();
    expect(vi.mocked(getOwnerCheckContext).mock.calls).toEqual([["L1"]]);
    expect(within(panel).getByText("12 days")).toBeTruthy();
    const signals = [
      ["Live confirmations of this account", "1"],
      ["Refusals of this account", "2"],
      ["This account's confirmations from this Sale's requests", "3"],
      ["Refusals on this Sale's requests", "4"],
      ["Other open leads on this phone", "5"],
      ["Other owners on this phone", "0"],
    ];
    for (const [label, value] of signals) expect(within(panel).getByText(label).nextElementSibling?.textContent).toBe(value);
    expect(within(panel).getByRole("listitem").textContent).toContain("A stranger answered");
    expect(within(panel).getByRole("link", { name: "Open the lead for its phone" }).getAttribute("href")).toContain("L1");
  });

  it("ownerCheckPanel_assigneeOrSale_showsAndReadsNothing", () => {
    for (const viewer of [ASSIGNEE, { assignee: true, manager: true }, { assignee: false, manager: false }]) {
      const { container, unmount } = renderStep(<OwnerCheckPanel />, { block: due, viewer });
      expect(container.textContent).toBe("");
      unmount();
    }
    expect(getOwnerCheckContext).not.toHaveBeenCalled();
  });

  it("ownerCheckPanel_start_sendsTheProofAndShowsThePhrase", async () => {
    const { calls } = renderStep(<OwnerCheckPanel />, { block: due, viewer: MANAGER });
    await screen.findByText("o***@example.com");
    type(basis(), " Owner is known here ");
    await press("Start the check");
    expect(vi.mocked(startOwnerCheck).mock.calls).toEqual([["L1", { proofId: "PR1", basis: "Owner is known here", expectedVersion: 5 }]]);
    expect(await screen.findByText("RIVER-42")).toBeTruthy();
    expect(basis().value).toBe("");
    expect(calls.reload).toHaveBeenCalled();
  });

  it("ownerCheckPanel_noteField_hasTheAttributesOfTheOtherNoteFields", async () => {
    renderStep(<OwnerCheckPanel />, { block: due, viewer: MANAGER });
    await screen.findByText("o***@example.com");
    expect(["autocomplete", "spellcheck"].map((name) => basis().getAttribute(name))).toEqual(["off", "false"]);
  });

  it("ownerCheckPanel_refusal_appliesTheAnswer", async () => {
    const after: IntakeBlock = { ...due, status: "DRAFT", version: 6, ownerState: "NONE", ownerCheck: "NONE" };
    vi.mocked(refuseOwnerCheck).mockResolvedValue(answered(after));
    const { calls } = renderStep(<OwnerCheckPanel />, { block: due, viewer: MANAGER });
    await screen.findByText("o***@example.com");
    type(basis(), "A stranger answered");
    await press("Record a refusal");
    expect(vi.mocked(refuseOwnerCheck).mock.calls).toEqual([["L1", { proofId: "PR1", basis: "A stranger answered", expectedVersion: 5 }]]);
    await waitFor(() => expect(calls.apply.mock.calls).toEqual([[after]]));
  });
});
