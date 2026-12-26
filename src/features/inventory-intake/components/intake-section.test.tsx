import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { IntakeBlock } from "../types";

vi.mock("../services/intake-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/intake-api")>()),
  getIntakeBlock: vi.fn(),
}));

import { getIntakeBlock } from "../services/intake-api";

import { answered, inWorkspace, press, refused } from "./intake-page.test-support";
import { IntakeSection } from "./intake-section";

const show = (block: IntakeBlock) => {
  vi.mocked(getIntakeBlock).mockResolvedValue(answered(block));
  return render(inWorkspace(<IntakeSection leadId="L1" refreshKey={1} />));
};
const section = () => screen.findByRole("region", { name: "Inventory intake" });

beforeEach(() => {
  vi.mocked(getIntakeBlock).mockReset();
});

describe.each<[string, Partial<IntakeBlock>]>([
  ["without ownerPath", {}],
  ["with ownerPath ACCOUNT", { ownerPath: "ACCOUNT", paperOwner: null }],
])("IntakeSection of an account row %s", (_name, path) => {
  it("intakeSection_accountStatuses_wordsOfToday", async () => {
    const words: [IntakeBlock["status"], string][] = [
      [null, "Not started"],
      ["DRAFT", "Parts selected"],
      ["AWAITING_OWNER", "Waiting for the owner"],
      ["OWNER_CONFIRMED", "Owner confirmed"],
      ["CASE_OPEN", "Needs a manager check"],
      ["COMPLETED", "Completed"],
    ];
    for (const [status, word] of words) {
      const { unmount } = show({ status, gate: { ready: true, reasons: [] }, ...path });
      await section();
      expect(screen.getByText("Status").nextElementSibling?.textContent).toBe(word);
      expect(screen.queryByText("Not ready for inventory yet.")).toBeNull();
      unmount();
    }
  });

  it("intakeSection_ready_linksToThePage", async () => {
    show({ status: "COMPLETED", gate: { ready: true, reasons: [] }, result: { propertyCode: "SV-HOU-001" }, readiness: { state: "USABLE" }, ...path });
    await section();
    expect(screen.getByRole("link", { name: "Open the intake" }).getAttribute("href")).toBe("/workspace/owner-leads/L1/inventory-intake");
    expect(screen.getByText("Property").nextElementSibling?.textContent).toBe("SV-HOU-001");
    expect(screen.getByText("Readiness").nextElementSibling?.textContent).toBe("Usable");
    expect(screen.queryByText("Not ready for inventory yet.")).toBeNull();
  });

  it("intakeSection_closedGate_saysSo", async () => {
    show({ status: "DRAFT", gate: { ready: false, reasons: ["NOT_QUALIFIED"] }, ...path });
    await section();
    expect(screen.getByText("Not ready for inventory yet.")).toBeTruthy();
  });
});

describe("IntakeSection of a landlord who signs on paper", () => {
  it("intakeSection_paperStatuses_wordsOfPaper", async () => {
    const words: [IntakeBlock, string][] = [
      [{ status: "DRAFT", paperOwner: { state: "NONE" } }, "Parts selected"],
      [{ status: "AWAITING_OWNER", paperOwner: { state: "CHECK_REQUIRED" } }, "Waiting for the paper check"],
      [{ status: "OWNER_CONFIRMED", paperOwner: { state: "CHECKED" } }, "Paper checked"],
      [{ status: "OWNER_CONFIRMED", paperOwner: { state: "STOPPED" } }, "Paper check on hold"],
    ];
    for (const [block, word] of words) {
      const { unmount } = show({ gate: { ready: true, reasons: [] }, ownerPath: "PAPER", ...block });
      await section();
      expect(screen.getByText("Status").nextElementSibling?.textContent).toBe(word);
      unmount();
    }
  });
});

describe("IntakeSection without a block", () => {
  it("intakeSection_notFound_showsNothing", async () => {
    vi.mocked(getIntakeBlock).mockResolvedValue(refused(404, "NOT_FOUND"));
    const { container } = render(inWorkspace(<IntakeSection leadId="L1" refreshKey={1} />));
    await waitFor(() => expect(getIntakeBlock).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(container.textContent).toBe("");
  });

  it("intakeSection_failed_offersAnotherRead", async () => {
    vi.mocked(getIntakeBlock).mockResolvedValueOnce(refused(500, "INTERNAL_ERROR")).mockResolvedValue(answered({ status: "DRAFT", gate: { ready: true } }));
    render(inWorkspace(<IntakeSection leadId="L1" refreshKey={1} />));
    expect((await screen.findByRole("alert")).textContent).toBe("The intake could not be read.Support code: c-1");
    await press("Try again");
    expect(await screen.findByText("Parts selected")).toBeTruthy();
  });
});
