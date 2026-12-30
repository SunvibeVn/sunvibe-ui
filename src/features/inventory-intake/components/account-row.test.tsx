import { configure, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { IntakeBlock } from "../types";

// Only the network and the router are fakes: the whole page as staff see it.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: vi.fn() }),
}));

import { IntakePage } from "./intake-page";
import { type FakeApi, fakeApi, json, press, renderSignedIn, serve, signOut, titles } from "./intake-page.test-support";

// The whole page takes seconds to draw on a busy machine.
configure({ asyncUtilTimeout: 10_000 });

const MANAGER_ON_DUTY: Partial<FakeApi> = { roles: ["SALES_MANAGER"], userId: "U-manager" };

async function open(block: IntakeBlock, change: Partial<FakeApi> = {}) {
  const api = fakeApi(block, change);
  serve(api);
  const { unmount } = renderSignedIn(<IntakePage leadId="L1" />);
  await screen.findByRole("heading", { level: 1, name: "Inventory intake" });
  const close = async () => {
    await signOut();
    unmount();
  };
  return { api, close };
}
const badge = () => screen.getByRole("heading", { level: 1 }).nextElementSibling?.textContent;

afterEach(signOut);

describe.each<[string, Partial<IntakeBlock>]>([
  ["without ownerPath", {}],
  ["with ownerPath ACCOUNT", { ownerPath: "ACCOUNT", paperOwner: null }],
  ["with ownerPath null", { ownerPath: null, paperOwner: null }],
])("The intake page of an account row %s", { timeout: 60_000 }, (_name, path) => {
  const OPEN: IntakeBlock = {
    version: 3,
    gate: { ready: true, reasons: [] },
    caseState: "NONE",
    ownerState: "NONE",
    ownerCheck: "NONE",
    selection: { spaceIds: ["S1"] },
    source: { rentalScope: "PARTS", spaces: [{ spaceId: "S1", code: "P101" }, { spaceId: "S2", code: "P102" }] },
    suspensions: [],
    ...path,
  };
  const LOST: IntakeBlock = {
    ...OPEN,
    status: "COMPLETED",
    result: { propertyCode: "SV-HOU-001" },
    readiness: { state: "SUSPENDED", reasons: ["OWNER_NOT_CONFIRMED", "OWNER_NOT_ELIGIBLE"], units: [] },
  };
  const checked = { ownerState: "CONFIRMED", ownerCheck: "DONE" } as const;

  it("accountRow_stepsAndHeader_wordsOfToday", async () => {
    const rows: [string, IntakeBlock, string, string[]][] = [
      ["no row", { ...OPEN, status: null, version: null }, "Not started", ["Parts"]],
      ["DRAFT", { ...OPEN, status: "DRAFT" }, "Parts selected", ["Parts", "Owner confirmation"]],
      ["AWAITING_OWNER", { ...OPEN, status: "AWAITING_OWNER", ownerState: "WAITING" }, "Waiting for the owner", ["Parts", "Owner confirmation"]],
      ["check due", { ...OPEN, status: "OWNER_CONFIRMED", ownerState: "CONFIRMED", ownerCheck: "REQUIRED" }, "Owner confirmed", ["Parts", "Owner confirmation", "Owner check"]],
      ["check done", { ...OPEN, status: "OWNER_CONFIRMED", ...checked }, "Owner confirmed", ["Parts", "Owner confirmation", "Owner check", "Target"]],
      ["CASE_OPEN", { ...OPEN, status: "CASE_OPEN", caseState: "OPEN", ...checked }, "Needs a manager check", ["Parts", "Owner confirmation", "Owner check", "Manager check"]],
      ["usable", { ...LOST, ...checked, readiness: { state: "USABLE", reasons: [], units: [] } }, "Completed", ["Result"]],
      ["lost, no request", LOST, "Completed", ["Result", "Owner confirmation"]],
      ["lost, check due", { ...LOST, ownerState: "CONFIRMED", ownerCheck: "REQUIRED" }, "Completed", ["Result", "Owner check"]],
      ["lost, check done", { ...LOST, ...checked }, "Completed", ["Result", "Restore the result"]],
    ];
    const seen: typeof rows = [];
    for (const [name, block] of rows) {
      const { close } = await open(block);
      seen.push([name, block, badge() ?? "", titles() as string[]]);
      await close();
    }
    expect(seen.map(([name, , word, steps]) => [name, word, steps])).toEqual(rows.map(([name, , word, steps]) => [name, word, steps]));
  });

  it("intakePage_accountRow_hasNoPaperForm", async () => {
    const rows: [IntakeBlock, string[]][] = [
      [{ ...OPEN, status: "AWAITING_OWNER", ownerState: "WAITING" }, ["Parts", "Owner confirmation"]],
      [{ ...OPEN, status: "OWNER_CONFIRMED", ...checked }, ["Parts", "Owner confirmation", "Owner check", "Target"]],
    ];
    for (const [row, steps] of rows) {
      // Absent, and false as the server says while the paper path is off.
      for (const word of [{}, { takesEvidence: false }]) {
        const { close } = await open({ ...row, ...word });
        expect([row.status, titles()]).toEqual([row.status, steps]);
        expect(document.body.textContent).not.toMatch(/paper/i);
        await close();
      }
    }
  });

  it("accountRow_managerOfTheLead_hasTheOwnerCheckPanel", async () => {
    const answers = { "GET /owner-check-context": () => json(200, { proofId: "PR1", accountAddressMasked: "o***@example.com" }) };
    await open({ ...OPEN, status: "OWNER_CONFIRMED", ownerState: "CONFIRMED", ownerCheck: "REQUIRED" }, { ...MANAGER_ON_DUTY, answers });
    expect(await screen.findByText("o***@example.com")).toBeTruthy();
    expect(titles()).toEqual(["Parts", "Owner confirmation", "Owner check", "Owner check by a manager", "Suspensions"]);
  });

  it("accountRow_wordsThatPaperReplaces_areTheOldOnes", async () => {
    const { api, close } = await open(
      { ...OPEN, status: "OWNER_CONFIRMED", ...checked },
      { answers: { "PUT /selection": () => json(409, { code: "OWNER_PROOF_REQUIRED", correlationId: "c-1" }) } },
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "P102" }));
    expect(screen.getByText("Saving a new selection ends the owner's request or confirmation, and clears the target and availability.")).toBeTruthy();
    await press("Save the selection");
    expect(await screen.findByText("This needs a checked owner confirmation first.")).toBeTruthy();
    expect(api.sent.filter((request) => request.method === "PUT")).toHaveLength(1);
    await close();

    const lost = await open({ ...LOST, ...checked });
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "The owner's confirmation no longer stands.",
      "The owner's account is not eligible.",
    ]);
    expect(screen.getByText("The owner has confirmed again and the owner check is done.")).toBeTruthy();
    await lost.close();

    await open(
      { ...OPEN, status: "OWNER_CONFIRMED", ownerState: "CONFIRMED", ownerCheck: "REQUIRED" },
      { ...MANAGER_ON_DUTY, answers: { "GET /owner-check-context": () => json(403, { code: "OWNER_CHECK_NOT_ALLOWED" }) } },
    );
    expect(await screen.findByText("You can't act on this owner check.")).toBeTruthy();
  });
});
