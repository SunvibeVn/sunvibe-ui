import { publicEnv } from "@/config/public-env";
import { createPublicClient, toPublicResult } from "@/lib/api";

import { CODE_VALUE } from "../lib/search-state";
import type { CatalogResult, PublicWard } from "../types";

// The wards of the province chosen in the home form, read by the browser (listing-search E07-S8 spec 3.6, 4.2;
// E07S8-D14, P8): anonymous, through the generated client, `credentials: "omit"`, no header of its own.

/** An answer not received within this time is a failed read (BR-16). */
const READ_TIMEOUT_MS = 10_000;

const WARD_KINDS: ReadonlySet<unknown> = new Set(["WARD", "COMMUNE", "SPECIAL_ZONE"]);

/** A text with something besides white space. */
export function filledText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/**
 * Whether a ward list can be used (spec 3.3): an array whose every entry has a code in the pattern, a name that is
 * not blank and a kind of the three. One entry that cannot be used fails the whole list, never a partial one.
 */
export function usableWards(value: unknown): value is PublicWard[] {
  return (
    Array.isArray(value) &&
    value.every((entry: unknown) => {
      if (!entry || typeof entry !== "object") return false;
      const { code, name, type } = entry as Record<string, unknown>;
      return typeof code === "string" && CODE_VALUE.test(code) && filledText(name) && WARD_KINDS.has(type);
    })
  );
}

/**
 * The wards of one province, in the catalog's order. It never throws: an API error, a time-out, a network failure or an
 * answer it cannot use is `{ kind: "failed" }`, and the form then leaves out its ward field (E-26).
 */
export async function readChosenProvinceWards(provinceCode: string): Promise<CatalogResult<PublicWard>> {
  try {
    const client = createPublicClient({ baseUrl: publicEnv.apiUrl, timeoutMs: READ_TIMEOUT_MS });
    const result = await toPublicResult(
      client.GET("/api/v1/public/provinces/{provinceCode}/wards", { params: { path: { provinceCode } } }),
    );
    if (result.ok && usableWards(result.data)) return { kind: "ok", items: result.data };
  } catch {
    // A client that cannot be built: the same failure.
  }
  return { kind: "failed" };
}
