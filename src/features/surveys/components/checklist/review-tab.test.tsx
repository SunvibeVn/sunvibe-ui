import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { emptyContent, viewOf } from "../../lib/checklist/fixtures.test-support";
import { NO_LOCKS } from "../../lib/checklist/page-state";
import { EMPTY_REVIEW_FORM } from "../../lib/checklist/review-model";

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
