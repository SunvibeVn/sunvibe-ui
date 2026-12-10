import type { components } from "@/api/generated/schema";
import { createPublicClient, toPublicResult, type PublicApiResult } from "@/lib/api";

import type { ListingReportBody } from "../lib/listing-report-form";

/** The one answer of every valid report (spec 4.1): the company channel, or null when none is set. */
export type ListingReportAccepted = components["schemas"]["ListingReportAccepted"];

type PublicClient = ReturnType<typeof createPublicClient>;

/**
 * POST /api/v1/public/listing-reports (listing-detail E07-S2 spec 4.1, E07S2-D12): an anonymous browser call with
 * `credentials: "omit"` and no token, whoever is signed in (ADR-001). The default client is built when a report is sent,
 * so the public API address is read then and never at render (E07S2-D16). Never throws for an HTTP error.
 */
export function sendListingReport(
  body: ListingReportBody,
  client: PublicClient = createPublicClient(),
): Promise<PublicApiResult<ListingReportAccepted>> {
  return toPublicResult(client.POST("/api/v1/public/listing-reports", { body }));
}
