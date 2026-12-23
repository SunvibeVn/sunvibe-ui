import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readChosenProvinceWards, usableWards } from "./province-wards-api";

// The browser's read of the chosen province's wards for the home form (listing-search E07-S8 spec 3.6, 4.2; E07S8-D14,
// P8; S8-AC-35): anonymous through the generated client, `credentials: "omit"`, no header of its own, never throwing.
const WARDS = [
  { code: "20194", name: "Hải Châu", type: "WARD" },
  { code: "20333", name: "Hòa Vang", type: "COMMUNE" },
];

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function answer(respond: (request: Request) => Promise<Response> | Response) {
  const requests: Request[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      requests.push(request);
      return respond(request);
    }),
  );
  return requests;
}

describe("province-wards-api", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "http://browser-api.test:9001");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("readChosenProvinceWards_request_anonymousOmitCredentials", async () => {
    const requests = answer(() => json(200, WARDS));

    await expect(readChosenProvinceWards("48")).resolves.toEqual({ kind: "ok", items: WARDS });

    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request.method).toBe("GET");
    expect(request.url).toBe("http://browser-api.test:9001/api/v1/public/provinces/48/wards");
    expect(request.credentials).toBe("omit");
    expect([...request.headers.keys()].filter((name) => /authorization|cookie|sunvibe/i.test(name))).toEqual([]);
  });

  it("readChosenProvinceWards_failedOrUnusable_failed", async () => {
    const failures: Array<[string, () => Promise<Response> | Response]> = [
      ["404", () => json(404, { code: "NOT_FOUND", message: "x", errors: [] })],
      ["500", () => json(500, { code: "INTERNAL_ERROR", message: "x", errors: [] })],
      ["no array", () => json(200, { wards: WARDS })],
      ["an unknown kind", () => json(200, [{ code: "20194", name: "Hải Châu", type: "TOWN" }])],
      ["a blank name", () => json(200, [{ code: "20194", name: " ", type: "WARD" }])],
      ["fetch rejecting", () => Promise.reject(new TypeError("offline"))],
    ];
    for (const [name, respond] of failures) {
      answer(respond);

      await expect(readChosenProvinceWards("48"), name).resolves.toEqual({ kind: "failed" });
    }

    expect(usableWards(WARDS)).toBe(true);
    expect(usableWards([])).toBe(true);
    expect(usableWards(null)).toBe(false);
    expect(usableWards([{ code: "2019 4", name: "Hải Châu", type: "WARD" }])).toBe(false);
  });
});
