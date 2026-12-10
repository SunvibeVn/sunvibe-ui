import { describe, expect, it, vi } from "vitest";

import type { PublicApiResult } from "@/lib/api";

import type { ListingReportAccepted } from "../services/listing-report-api";

import type { ListingReportBody, ListingReportValues } from "./listing-report-form";
import { submitListingReport } from "./listing-report-flow";

// One press of "Gửi báo cáo" (listing-detail E07-S2 spec 3.2, 3.3; E07S2-D16, E07S2-P11): the checks, then one request,
// then the outcome the form shows. `send` and `log` are injected.
const CODE = "TD-2222-2222";
const VALID: ListingReportValues = {
  category: "SUSPECTED_SCAM",
  description: "Người đăng đòi chuyển cọc trước khi xem nhà.",
  contact: "0905 123 456",
  consent: true,
};

type Send = (body: ListingReportBody) => Promise<PublicApiResult<ListingReportAccepted>>;

const accepted = (companyChannel: string | null): PublicApiResult<ListingReportAccepted> => ({
  ok: true,
  status: 202,
  data: { companyChannel },
  replayed: false,
});

const refused = (status: number, code?: string, fields: string[] = []): PublicApiResult<ListingReportAccepted> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: fields.map((field) => ({ field, message: "This value is not accepted." })),
});

function deps(answer: PublicApiResult<ListingReportAccepted> | Error) {
  const send = vi.fn<Send>(() => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)));
  const log = vi.fn<(message: string, details: unknown) => void>();
  return { send, log };
}

const FE_BUG = "listing-report: request refused because of an FE bug";

describe("submitListingReport", () => {
  it.each([
    [{ ...VALID, category: "" }, { category: "errors.category" }],
    [{ ...VALID, category: "OTHER", description: "ngắn" }, { description: "errors.descriptionShort" }],
    [{ ...VALID, description: "a".repeat(1001) }, { description: "errors.descriptionLong" }],
    [{ ...VALID, contact: "84905123456" }, { contact: "errors.contact" }],
    [{ ...VALID, consent: false }, { consent: "errors.consent" }],
  ] as const)("submitListingReport_invalid_fieldErrorsNoSend (%o)", async (values, fieldErrors) => {
    const { send, log } = deps(accepted(null));

    const state = await submitListingReport(CODE, values, { send, log });

    expect(state).toEqual({ status: "error", fieldErrors, values });
    expect(send).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it("submitListingReport_accepted_successWithCategoryAndChannel", async () => {
    const withChannel = deps(accepted("1900 0000"));
    expect(await submitListingReport(CODE, VALID, withChannel)).toEqual({
      status: "success",
      success: { category: "SUSPECTED_SCAM", companyChannelOrNull: "1900 0000" },
    });
    expect(withChannel.send).toHaveBeenCalledTimes(1);
    expect(withChannel.send).toHaveBeenCalledWith({
      listingCode: CODE,
      category: "SUSPECTED_SCAM",
      description: VALID.description,
      contact: "0905 123 456",
      consent: { accepted: true, noticeVersion: "listing-report-2026-11-14" },
    });

    const withoutChannel = deps(accepted(null));
    expect(await submitListingReport(CODE, { ...VALID, category: "ALREADY_RENTED" }, withoutChannel)).toEqual({
      status: "success",
      success: { category: "ALREADY_RENTED", companyChannelOrNull: null },
    });
    expect(withChannel.log).not.toHaveBeenCalled();
    expect(withoutChannel.log).not.toHaveBeenCalled();
  });

  it("submitListingReport_rateLimited_rateLimitedMessage", async () => {
    const { send, log } = deps({ ...refused(429, "RATE_LIMITED"), retryAfterSeconds: 60 } as PublicApiResult<ListingReportAccepted>);

    expect(await submitListingReport(CODE, VALID, { send, log })).toEqual({
      status: "error",
      messageKey: "errors.rateLimited",
      values: VALID,
    });
    expect(log).not.toHaveBeenCalled();
  });

  it("submitListingReport_validationEntries_mappedUnderFields", async () => {
    const cases = [
      [["description"], { description: "errors.descriptionInvalid" }],
      [["contact"], { contact: "errors.contact" }],
      [["consent"], { consent: "errors.consent" }],
      [["consent.accepted"], { consent: "errors.consent" }],
      [["consent.noticeVersion"], { consent: "errors.consent" }],
      [["description", "contact"], { description: "errors.descriptionInvalid", contact: "errors.contact" }],
    ] as const;
    for (const [fields, fieldErrors] of cases) {
      const { send, log } = deps(refused(400, "VALIDATION_FAILED", [...fields]));

      expect(await submitListingReport(CODE, VALID, { send, log }), fields.join()).toEqual({
        status: "error",
        fieldErrors,
        values: VALID,
      });
      expect(log, fields.join()).not.toHaveBeenCalled();
    }
  });

  it("submitListingReport_otherValidationOrNone_genericAndClientErrorLog", async () => {
    for (const fields of [["listingCode"], ["category"], []]) {
      const { send, log } = deps(refused(400, "VALIDATION_FAILED", fields));

      expect(await submitListingReport(CODE, VALID, { send, log }), fields.join()).toEqual({
        status: "error",
        messageKey: "errors.generic",
        values: VALID,
      });
      expect(log.mock.calls, fields.join()).toEqual([[FE_BUG, { status: 400, code: "VALIDATION_FAILED" }]]);
    }
  });

  it("submitListingReport_otherAnswerOrNetwork_generic", async () => {
    const answers: (PublicApiResult<ListingReportAccepted> | Error)[] = [
      refused(400, "MALFORMED_REQUEST"),
      refused(413, "PAYLOAD_TOO_LARGE"),
      refused(415, "MALFORMED_REQUEST"),
      refused(500, "INTERNAL_ERROR"),
      refused(502),
      { ok: false, kind: "network" },
      new Error("Missing environment variable: NEXT_PUBLIC_API_URL"),
    ];
    for (const answer of answers) {
      const { send, log } = deps(answer);

      expect(await submitListingReport(CODE, VALID, { send, log })).toEqual({
        status: "error",
        messageKey: "errors.generic",
        values: VALID,
      });
      expect(send).toHaveBeenCalledTimes(1);
      expect(log.mock.calls.filter(([message]) => message === FE_BUG)).toEqual([]);
    }
  });

  it("submitListingReport_log_neverTypedValues", async () => {
    const typed: ListingReportValues = {
      category: "OTHER",
      description: "MAT-KHAU-123 người đăng hỏi mật khẩu",
      contact: "0905123456",
      consent: true,
    };
    const answers: (PublicApiResult<ListingReportAccepted> | Error)[] = [
      refused(400, "VALIDATION_FAILED", ["listingCode"]),
      refused(400, "VALIDATION_FAILED"),
      refused(400, "MALFORMED_REQUEST"),
      refused(429, "RATE_LIMITED"),
      refused(500, "INTERNAL_ERROR"),
      { ok: false, kind: "network" },
      new TypeError("Failed to fetch"),
      accepted("1900 0000"),
    ];
    const logged: unknown[][] = [];
    for (const answer of answers) {
      const { send, log } = deps(answer);
      await submitListingReport(CODE, typed, { send, log });
      await submitListingReport(CODE, { ...typed, category: "" }, { send, log });
      logged.push(...log.mock.calls);
    }

    expect(logged.length).toBeGreaterThan(0);
    const text = JSON.stringify(logged);
    expect(text).not.toContain("MAT-KHAU-123");
    expect(text).not.toContain("0905123456");
    expect(text).not.toContain(CODE);
  });
});
