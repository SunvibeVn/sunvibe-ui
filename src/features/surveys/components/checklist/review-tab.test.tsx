import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeAll, describe, expect, it } from "vitest";

import { emptyContent, viewOf } from "../../lib/checklist/fixtures.test-support";
import { NO_LOCKS } from "../../lib/checklist/page-state";
import { EMPTY_REVIEW_FORM } from "../../lib/checklist/review-model";
import type { ChecklistView } from "../../types";

import { inChecklist, pageController } from "./media-fixtures.test-support";
import { ReviewTab } from "./review-tab";

function Held() {
  const [form, setForm] = useState(EMPTY_REVIEW_FORM);
  return <ReviewTab form={form} onChange={setForm} chain={{ state: "ready", revisions: [] } as never} onRetryChain={() => undefined} />;
}

/** The Review tab of a submitted revision whose read names these rules against PASSED. */
function openReview(decisionBlockedBy: string[]) {
  const view = viewOf(emptyContent(), 1, {
    status: "SUBMITTED",
    editable: false,
    review: { canReview: true, reason: null, decisionBlockedBy: decisionBlockedBy as [] },
    submission: { submittedAt: "2026-11-04T03:00:00Z", mediaPolicy: "MEDIA_V1_NO_PERMISSION", evidence: [] },
  });
  render(inChecklist(<Held />, null, pageController({ view, locks: NO_LOCKS })));
  return screen.getByRole<HTMLInputElement>("radio", { name: "Passed" });
}

describe("ReviewTab, rules against Passed (SV-089 b)", () => {
  it("reviewTab_ruleThisPageDoesNotKnow_disablesPassedAndSaysSo", () => {
    const passed = openReview(["lease.conflict"]);
    expect(passed.disabled).toBe(true);
    expect(screen.getByText("The server names a rule this page does not know. Copy what you typed before you reload the page.")).toBeTruthy();
  });

  it("reviewTab_noRule_offersPassed", () => {
    const passed = openReview([]);
    expect(passed.disabled).toBe(false);
    fireEvent.click(passed);
    expect(passed.checked).toBe(true);
  });
});

describe("ReviewTab, a review that ended and opens again (SV-089 c)", () => {
  // jsdom draws no dialog.
  beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.open = false;
    };
  });

  const decide = () => Promise.resolve({ kind: "failed", error: { kind: "retry", correlationId: "c0ffee12" } } as const);
  const at = (review: Partial<NonNullable<ChecklistView["review"]>>) => {
    const view = viewOf(emptyContent(), 1, {
      status: "SUBMITTED",
      editable: false,
      review: { canReview: true, reason: null, decisionBlockedBy: [], ...review },
      submission: { submittedAt: "2026-11-04T03:00:00Z", mediaPolicy: "MEDIA_V1_NO_PERMISSION", evidence: [] },
    });
    return inChecklist(<Held />, null, pageController({ view, locks: NO_LOCKS, decide }));
  };

  it("decision_theServerIsBusy_saysHowLongToWait", async () => {
    const error = { kind: "retry", busy: { unit: "seconds", count: 2 } } as const;
    const view = viewOf(emptyContent(), 1, {
      status: "SUBMITTED",
      editable: false,
      review: { canReview: true, reason: null, decisionBlockedBy: [] },
      submission: { submittedAt: "2026-11-04T03:00:00Z", mediaPolicy: "MEDIA_V1_NO_PERMISSION", evidence: [] },
    });
    render(inChecklist(<Held />, null, pageController({ view, locks: NO_LOCKS, decide: () => Promise.resolve({ kind: "failed", error }) })));
    fireEvent.click(screen.getByRole("radio", { name: "Passed" }));
    fireEvent.click(screen.getByRole("button", { name: "Send decision" }));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Confirm decision" })));
    expect(screen.getByText(/Wait 2 seconds, then try again\./)).toBeTruthy();
  });

  it("reopened_theOldErrorIsGone_whatWasTypedStays_andTheFocusIsNotTaken", async () => {
    const { rerender } = render(at({}));
    fireEvent.click(screen.getByRole("radio", { name: "Passed" }));
    fireEvent.change(screen.getByRole("textbox", { name: /^Notes/ }), { target: { value: "Clean and dry" } });
    fireEvent.click(screen.getByRole("button", { name: "Send decision" }));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Confirm decision" })));
    expect(screen.getByText("Support code: c0ffee12")).toBeTruthy();

    // The review ends for this viewer, then opens again: that answer was about a send of before.
    rerender(at({ canReview: false }));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Send decision" }).disabled).toBe(true);
    (document.activeElement as HTMLElement | null)?.blur();
    rerender(at({}));
    expect(screen.queryByText("Support code: c0ffee12")).toBeNull();
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /^Notes/ }).value).toBe("Clean and dry");
    expect(document.activeElement).toBe(document.body);
  });

  it("reopened_theProblemsOfAnEarlierTryAreGoneToo", () => {
    const problem = "Check the marked fields, including the reason of each photo marked Not accepted.";
    const { rerender } = render(at({}));
    // An outcome with nothing said about what is needed.
    fireEvent.click(screen.getByRole("radio", { name: "Needs changes" }));
    fireEvent.click(screen.getByRole("button", { name: "Send decision" }));
    expect(screen.getByText(problem)).toBeTruthy();
    rerender(at({ canReview: false }));
    rerender(at({}));
    expect(screen.queryByText(problem)).toBeNull();
  });
});
