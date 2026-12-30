import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { IntakeBlock, PaperCheckContext } from "../types";

vi.mock("../services/landlord-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/landlord-api")>()),
  getPaperCheckContext: vi.fn(),
  restoreLeadPhone: vi.fn(),
}));

import { getPaperCheckContext, restoreLeadPhone } from "../services/landlord-api";

import { answered, hidePage, press, refused, renderStep, type } from "./intake-page.test-support";
import { PaperCheckPanel } from "./paper-check-panel";

const block: IntakeBlock = { status: "OWNER_CONFIRMED", version: 4, gate: { ready: true }, ownerPath: "PAPER", paperOwner: { state: "RECHECK_REQUIRED" } };
const RELEASE = { recordedAt: "2026-12-20T02:00:00Z", basis: "Somebody else answers", ofThisLead: true };
const DROPPED: PaperCheckContext = {
  proofId: "PR1",
  version: 4,
  landlordVersion: 5,
  accepted: true,
  onCurrentIntake: true,
  gateReady: true,
  recheckDue: true,
  recheckOnly: false,
  documentType: "SALE_CONTRACT",
  storedName: "Trần Thị Bình",
  storedPhone: null,
  leadPhoneUsable: false,
  leadPhoneReason: "DROPPED",
  phoneReleases: { newest: [RELEASE], total: 1 },
  phoneRestorations: { newest: [], total: 0 },
  recheck: { mayRecheck: true, leadPhoneUsable: false, leadPhoneReason: "DROPPED", earliestContactAfter: "2026-12-20T02:00:00Z" },
};
const TITLE = "A dropped number";
const SUBMIT = "Let the lead's phone count again";
const SAYS = /^The lead's phone does not count/;
const reads = vi.mocked(getPaperCheckContext);
const restorations = vi.mocked(restoreLeadPhone);

const form = () => within(screen.getByRole("form", { name: TITLE }));
const why = () => form().getByLabelText<HTMLTextAreaElement>(/^Why/);

async function open(context: PaperCheckContext = DROPPED) {
  reads.mockResolvedValue(answered(context));
  const page = renderStep(<PaperCheckPanel />, { block, viewer: { assignee: false, manager: true, checker: true } });
  await press("Read the evidence");
  await screen.findByRole("heading", { name: "The evidence" });
  return page;
}

beforeEach(() => {
  reads.mockReset();
  restorations.mockReset();
});

describe("PaperDroppedNumberForm (paper owner E-18, 4.6)", () => {
  it("droppedNumber_shownWithTheRelease", async () => {
    const { unmount } = await open();
    expect(form().getByText(SAYS)).toBeTruthy();
    expect(form().getByText("The landlord's contact still has to be checked.")).toBeTruthy();
    expect(screen.getByRole("list", { name: "When a number was given up" }).textContent).toBe("20/12/2026 09:00: Somebody else answers (on this lead)");
    unmount();

    // For somebody who may check the contact alone the reason stands in the recheck, and the field beside it is null.
    const alone = await open({ ...DROPPED, recheckOnly: true, leadPhoneReason: null, leadPhoneUsable: null, gateReady: null });
    expect(form().getByText(SAYS)).toBeTruthy();
    alone.unmount();

    // Nothing is to be checked, and the number still does not count.
    await open({ ...DROPPED, recheckDue: false, recheck: null });
    expect(form().queryByText("The landlord's contact still has to be checked.")).toBeNull();
  });

  it("droppedNumber_takenBack_readsTheContextAgain", async () => {
    restorations.mockResolvedValue(answered({ state: "RECHECK_REQUIRED" }));
    const { calls } = await open();
    await press(SUBMIT);
    expect(form().getByText("This is required.")).toBeTruthy();
    expect(restorations).not.toHaveBeenCalled();

    type(why(), " The lead shows her paper ");
    reads.mockResolvedValue(
      answered({ ...DROPPED, landlordVersion: 6, leadPhoneReason: null, leadPhoneUsable: true, phoneRestorations: { newest: [{ recordedAt: "2026-12-21T02:00:00Z", basis: "The lead shows her paper", ofThisLead: false }], total: 1 } }),
    );
    await press(SUBMIT);
    expect(restorations.mock.calls).toEqual([["L1", { proofId: "PR1", landlordVersion: 5, basis: "The lead shows her paper" }]]);
    await waitFor(() => expect(screen.queryByRole("form", { name: TITLE })).toBeNull());
    expect([calls.notify.mock.calls.at(-1), reads.mock.calls.length]).toEqual([[{ key: "droppedNumber.stored" }, "success"], 2]);
    expect(screen.getByRole("list", { name: "When a lead's phone was let count again" }).textContent).toBe("21/12/2026 09:00: The lead shows her paper");
  });

  it("droppedNumber_notAllowed_saysWhoCan", async () => {
    restorations.mockResolvedValue(refused(403, "OWNER_CHECK_NOT_ALLOWED"));
    const { calls } = await open();
    type(why(), "The lead shows her paper");
    await press(SUBMIT);
    await waitFor(() => expect(calls.notify).toHaveBeenLastCalledWith({ key: "droppedNumber.notAllowed", correlationId: "c-1" }));
    // They may still see the evidence: the read after the refusal says so.
    expect(screen.getByRole("heading", { name: "The evidence" })).toBeTruthy();
  });

  it("droppedNumber_evidenceGone_staysOnThePage", async () => {
    // "Not found" also means evidence that this command does not take, so the block tells whether the lead is gone.
    restorations.mockResolvedValue(refused(404, "NOT_FOUND"));
    const { calls } = await open();
    type(why(), "The lead shows her paper");
    await press(SUBMIT);
    await waitFor(() => expect(calls.notify).toHaveBeenLastCalledWith({ key: "contact.failed.gone", correlationId: "c-1" }));
    expect([calls.leave.mock.calls.length, calls.reload.mock.calls.length, document.body.textContent?.includes("Bình")]).toEqual([0, 1, false]);
  });

  it("droppedNumber_otherReasons_offerNothing", async () => {
    const reasons: Partial<PaperCheckContext>[] = [
      { leadPhoneReason: null },
      { leadPhoneReason: "STAFF_PHONE" },
      { leadPhoneReason: "STAFF_SENT_LEAD" },
      { leadPhoneReason: "NO_ANSWER" },
      // Another landlord of this lead gave it up: this evidence cannot take it back.
      { phoneReleases: { newest: [], total: 0 } },
    ];
    for (const change of reasons) {
      const { unmount } = await open({ ...DROPPED, recheck: null, ...change });
      expect([change, screen.queryByRole("form", { name: TITLE })]).toEqual([change, null]);
      unmount();
    }
  });

  it("droppedNumber_whoMayNotCheckTheRecord_isNotOffered", async () => {
    // Whoever released the number: the server asks the same of both commands.
    await open({ ...DROPPED, recheck: { ...DROPPED.recheck, mayRecheck: false } });
    expect(screen.queryByRole("form", { name: TITLE })).toBeNull();
    expect(screen.getByRole("list", { name: "When a number was given up" })).toBeTruthy();
  });

  it("droppedNumber_leftThePage_forgetsTheReason", async () => {
    await open();
    type(why(), "The lead shows her paper");
    hidePage();
    expect(document.body.textContent).not.toContain("Bình");
    await press("Read the evidence");
    expect(why().value).toBe("");
  });
});
