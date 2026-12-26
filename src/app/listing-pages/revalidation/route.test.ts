import { describe, expect, it, vi } from "vitest";

// The route holds no logic of its own (listing-detail E07-S4 spec E07S4-D11); lib/listing-page-signal.test.ts tests that.
vi.mock("@/features/listing-detail", () => ({ handleListingPageSignal: vi.fn() }));

import { handleListingPageSignal } from "@/features/listing-detail";

import * as route from "./route";

describe("/listing-pages/revalidation", () => {
  it("revalidationRoute_exportsPostOnly", async () => {
    // Next answers every method the file does not export with 405.
    expect(Object.keys(route)).toEqual(["POST"]);

    const answer = new Response(null, { status: 204 });
    vi.mocked(handleListingPageSignal).mockResolvedValue(answer);
    const request = new Request("http://localhost:3000/listing-pages/revalidation", { method: "POST" });

    await expect(route.POST(request)).resolves.toBe(answer);
    expect(vi.mocked(handleListingPageSignal).mock.calls).toEqual([[request]]);
  });
});
