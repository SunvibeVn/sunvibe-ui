import { afterEach, describe, expect, it, vi } from "vitest";

// Pin P-1 (listing-detail E07-S1 spec 6.5, AI_FLOW section 16): `serverEnv.apiBaseUrl` as it is before the public
// listing page calls it. The module reads NODE_ENV when it loads (env.ts:5), so each case stubs the variables, resets
// the module registry and imports it again.
async function loadServerEnv() {
  vi.resetModules();
  const loaded = await import("./env");
  return loaded.serverEnv;
}

describe("serverEnv.apiBaseUrl (pin P-1)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("serverEnv_apiBaseUrl_variableWhenSet", async () => {
    vi.stubEnv("API_BASE_URL", "http://api.test:9000");

    const serverEnv = await loadServerEnv();

    expect(serverEnv.apiBaseUrl).toBe("http://api.test:9000");
  });

  it("serverEnv_apiBaseUrl_localDefaultOutsideProduction", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("API_BASE_URL", "");

    const serverEnv = await loadServerEnv();

    expect(serverEnv.apiBaseUrl).toBe("http://localhost:8081");
  });

  it("serverEnv_apiBaseUrl_throwsInProductionWithoutIt", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("API_BASE_URL", "");

    const serverEnv = await loadServerEnv();

    expect(() => serverEnv.apiBaseUrl).toThrow("Missing environment variable: API_BASE_URL");
  });
});
