import { handleListingPageSignal } from "@/features/listing-detail";

/**
 * The one Route Handler of this app: the API calls it with a signature to drop stored listing pages (listing-detail E07-S4
 * spec E07S4-D11). ADR-001 "Amendment 2026-11-14" grants it; any other needs its own ADR. Next answers every method but
 * POST with 405.
 */
export async function POST(request: Request): Promise<Response> {
  return handleListingPageSignal(request);
}
