import { describe, expect, it } from "vitest";

import { listingReportSchema } from "../schemas/listing-report.schema";

import {
  fieldErrorsOf,
  initialListingReportState,
  invalidState,
  messageState,
  successState,
} from "./form-state";
import type { ListingReportValues } from "./listing-report-form";

// The state the report form's action returns (listing-detail E07-S2 spec 6.1; forms.mdc): field problems as keys of
// ListingDetail.report, a sentence for the whole form, or the success that the notice reads.
const VALUES: ListingReportValues = { category: "", description: "", contact: "abc", consent: false };

describe("the report form state", () => {
  it("listingReportFormState_helpers_fieldErrorsMessageAndSuccess", () => {
    expect(initialListingReportState).toEqual({ status: "idle" });

    const checked = listingReportSchema.safeParse(VALUES);
    expect(checked.success).toBe(false);
    const fieldErrors = checked.success ? {} : fieldErrorsOf(checked.error);
    expect(fieldErrors).toEqual({ category: "errors.category", contact: "errors.contact", consent: "errors.consent" });

    expect(invalidState(fieldErrors, VALUES)).toEqual({ status: "error", fieldErrors, values: VALUES });
    expect(messageState("errors.rateLimited", VALUES)).toEqual({
      status: "error",
      messageKey: "errors.rateLimited",
      values: VALUES,
    });
    expect(successState("SUSPECTED_SCAM", "1900 0000")).toEqual({
      status: "success",
      success: { category: "SUSPECTED_SCAM", companyChannelOrNull: "1900 0000" },
    });
    expect(successState("OTHER", null)).toEqual({ status: "success", success: { category: "OTHER", companyChannelOrNull: null } });
  });
});
