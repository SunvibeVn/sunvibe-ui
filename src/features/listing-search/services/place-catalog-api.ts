import "server-only";

import { serverEnv } from "@/config/env";
import { createPublicClient, toPublicResult } from "@/lib/api";

import { CODE_VALUE } from "../lib/search-state";
import type { CatalogResult, PublicProvince, PublicWard } from "../types";

// The catalog reads of the search page and the home page, made on the web server on every opening (listing-search
// E07-S8 spec 3.3, 4.2; E07S8-D3, D19, P8; E07-S9 spec 3.5, 6.1): the two existing catalog paths as they are, anonymous
// (`credentials: "omit"`), without the service key or the visitor IP (ADR-012 decision 4: those go with the listing
// GETs only), redirects refused, no web cache.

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

/** Whether a province list can be used: an array whose every entry has a code in the pattern and a name. */
function usableProvinces(value: unknown): value is PublicProvince[] {
  return (
    Array.isArray(value) &&
    value.every((entry: unknown) => {
      if (!entry || typeof entry !== "object") return false;
      const { code, name } = entry as Record<string, unknown>;
      return typeof code === "string" && CODE_VALUE.test(code) && filledText(name);
    })
  );
}

function catalogClient() {
  return createPublicClient({ baseUrl: serverEnv.apiBaseUrl, timeoutMs: READ_TIMEOUT_MS });
}

/**
 * The provinces of the catalog, in its order. It never throws: an API error, a 3xx, a time-out, a network failure or
 * an answer it cannot use is `{ kind: "failed" }`.
 */
export async function readProvinces(): Promise<CatalogResult<PublicProvince>> {
  try {
    const result = await toPublicResult(catalogClient().GET("/api/v1/public/provinces", { redirect: "manual" }));
    if (result.ok && usableProvinces(result.data)) return { kind: "ok", items: result.data };
  } catch {
    // A missing base URL or a request that cannot be built: the same failure.
  }
  return { kind: "failed" };
}

/**
 * The wards of one province, in the catalog's order (an empty list is an answer). It never throws: every other outcome,
 * a 404 included, is `{ kind: "failed" }`.
 */
export async function readProvinceWards(provinceCode: string): Promise<CatalogResult<PublicWard>> {
  try {
    const result = await toPublicResult(
      catalogClient().GET("/api/v1/public/provinces/{provinceCode}/wards", {
        params: { path: { provinceCode } },
        redirect: "manual",
      }),
    );
    if (result.ok && usableWards(result.data)) return { kind: "ok", items: result.data };
  } catch {
    // A missing base URL or a request that cannot be built: the same failure.
  }
  return { kind: "failed" };
}
