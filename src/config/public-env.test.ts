import { afterEach, describe, expect, it, vi } from "vitest";

import {
  publicEnv,
  resolveListingCompanyContact,
  resolveListingPublicRead,
  resolvePublicApiUrl,
  resolveSignUpOpen,
} from "./public-env";

describe("resolvePublicApiUrl", () => {
  it("falls back to the local API outside production", () => {
    expect(resolvePublicApiUrl(undefined, false)).toBe("http://localhost:8081");
  });

  it("accepts a plain http URL outside production (local API, e2e)", () => {
    expect(resolvePublicApiUrl("http://localhost:8081", false)).toBe("http://localhost:8081");
  });

  it("throws in production when the value is missing", () => {
    expect(() => resolvePublicApiUrl(undefined, true)).toThrow("Missing environment variable: NEXT_PUBLIC_API_URL");
  });

  it("accepts an https URL in production", () => {
    expect(resolvePublicApiUrl("https://api.sunvibe.vn", true)).toBe("https://api.sunvibe.vn");
  });

  it("throws in production unless the URL starts with https:// (the owner's data must not go in clear)", () => {
    expect(() => resolvePublicApiUrl("http://api.sunvibe.vn", true)).toThrow(
      "NEXT_PUBLIC_API_URL must start with https:// in production",
    );
    expect(() => resolvePublicApiUrl("api.sunvibe.vn", true)).toThrow(/https:\/\//);
  });
});

// The public listing pages' switch (listing-detail BR-14, E07S1-D6, U-7): read at build time.
describe("resolveListingPublicRead", () => {
  it("resolveListingPublicRead_productionOnlyExactTrue", () => {
    expect(resolveListingPublicRead("true", true)).toBe(true);
    for (const value of [undefined, "", "TRUE", "1", "false"]) {
      expect(resolveListingPublicRead(value, true), String(value)).toBe(false);
    }
  });

  it("resolveListingPublicRead_devAndTestOnUnlessExactFalse", () => {
    for (const value of [undefined, "", "true", "yes"]) {
      expect(resolveListingPublicRead(value, false), String(value)).toBe(true);
    }
    expect(resolveListingPublicRead("false", false)).toBe(false);
  });
});

// Whether the build offers sign-up (SV-136, SV-140): a public build that nobody configured is closed.
describe("resolveSignUpOpen", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("resolveSignUpOpen_production_openOnlyOnExactTrue", () => {
    expect(resolveSignUpOpen("true", true)).toBe(true);
    for (const value of [undefined, "", "TRUE", " true", "1", "on", "false"]) {
      expect(resolveSignUpOpen(value, true), String(value)).toBe(false);
    }
  });

  it("resolveSignUpOpen_devAndTest_openUnlessExactFalse", () => {
    for (const value of [undefined, "", "true", "yes"]) {
      expect(resolveSignUpOpen(value, false), String(value)).toBe(true);
    }
    expect(resolveSignUpOpen("false", false)).toBe(false);
  });

  it("publicEnv_signUpOpen_readsItsVariable", () => {
    vi.stubEnv("NEXT_PUBLIC_AUTH_SIGNUP_OPEN", undefined);
    expect(publicEnv.signUpOpen).toBe(true);
    vi.stubEnv("NEXT_PUBLIC_AUTH_SIGNUP_OPEN", "false");
    expect(publicEnv.signUpOpen).toBe(false);
  });
});

// The company's contact on the listing page (listing-detail E07S3-D12, D20): three build-time public values; an invalid
// one fails the build with an error that names the variable and never the value.
describe("resolveListingCompanyContact", () => {
  const CHANNEL = "NEXT_PUBLIC_LISTING_COMPANY_CHANNEL";
  const HOURS = "NEXT_PUBLIC_LISTING_COMPANY_HOURS";
  const TEL = "NEXT_PUBLIC_LISTING_COMPANY_TEL";
  const invalid = (name: string) => new RegExp(`^Invalid environment variable: ${name}$`);

  /** The error a call throws, or null. */
  function errorOf(call: () => unknown): Error | null {
    try {
      call();
      return null;
    } catch (error) {
      return error as Error;
    }
  }

  it("resolveListingCompanyContact_bothSet_trimmed", () => {
    expect(resolveListingCompanyContact("  0236 3 888 999 ", "\t8:00 - 20:00 hằng ngày  ", undefined)).toEqual({
      channel: "0236 3 888 999",
      hours: "8:00 - 20:00 hằng ngày",
      telOrNull: null,
    });
  });

  it("resolveListingCompanyContact_oneUnset_null", () => {
    const set = "0236 3 888 999";
    for (const [channel, hours] of [
      [undefined, "8:00 - 20:00"],
      [set, undefined],
      ["", "8:00 - 20:00"],
      [set, "   "],
      [undefined, undefined],
    ]) {
      expect(resolveListingCompanyContact(channel, hours, undefined), `${channel}|${hours}`).toBeNull();
    }
  });

  it("resolveListingCompanyContact_over40_throwsNamingVariable", () => {
    // 40 UTF-16 units pass; 41 fail, counted in units (an astral character counts two).
    const forty = "a".repeat(40);
    expect(resolveListingCompanyContact(forty, forty, undefined)).toEqual({ channel: forty, hours: forty, telOrNull: null });
    const fortyOne = ["a".repeat(41), `${"a".repeat(39)}😀`];
    for (const value of fortyOne) {
      expect(() => resolveListingCompanyContact(value, "8:00 - 20:00", undefined)).toThrow(invalid(CHANNEL));
      expect(() => resolveListingCompanyContact("0236 3 888 999", value, undefined)).toThrow(invalid(HOURS));
    }
  });

  it("resolveListingCompanyContact_controlChar_throws", () => {
    for (const control of ["\u0000", "\u0007", "\t", "\n", "\u007f", "\u0085"]) {
      const value = `0236${control}3888999`;
      expect(() => resolveListingCompanyContact(value, "8:00 - 20:00", undefined), JSON.stringify(value)).toThrow(
        invalid(CHANNEL),
      );
      expect(() => resolveListingCompanyContact("0236 3 888 999", value, undefined), JSON.stringify(value)).toThrow(
        invalid(HOURS),
      );
    }
  });

  it("resolveListingCompanyContact_errorNeverHoldsValue", () => {
    const marked = `KÊNH THỬ ${"0".repeat(40)}`;
    const cases: Array<[string | undefined, string | undefined, string | undefined, string]> = [
      [marked, "8:00", undefined, CHANNEL],
      ["0236 3 888 999", `8:00\u0007${marked}`, undefined, HOURS],
      ["0236 3 888 999", "8:00", "0999999999", TEL],
    ];
    for (const [channel, hours, tel, name] of cases) {
      const error = errorOf(() => resolveListingCompanyContact(channel, hours, tel));
      expect(error?.message, name).toBe(`Invalid environment variable: ${name}`);
      for (const value of [channel, hours, tel]) {
        if (value) expect(error?.message, name).not.toContain(value.trim());
      }
      expect(error?.message).not.toContain("0236");
    }
  });

  it("resolveListingCompanyContact_telEqualsChannelDigits_telKept", () => {
    expect(resolveListingCompanyContact("0236 3 888 999", "8:00 - 20:00", "02363888999")).toEqual({
      channel: "0236 3 888 999",
      hours: "8:00 - 20:00",
      telOrNull: "02363888999",
    });
    expect(resolveListingCompanyContact("+84 (236) 3.888-999", "8:00 - 20:00", " +842363888999 ")?.telOrNull).toBe(
      "+842363888999",
    );
  });

  it("resolveListingCompanyContact_telNotChannelDigits_throwsNamingTel", () => {
    for (const [channel, tel] of [
      ["0236 3 888 999", "02363888998"],
      ["0236 3 888 999", "+842363888999"],
      ["Zalo 0236 3 888 999", "02363888999"],
    ]) {
      expect(() => resolveListingCompanyContact(channel, "8:00 - 20:00", tel), `${channel}|${tel}`).toThrow(invalid(TEL));
    }
  });

  it("resolveListingCompanyContact_telWithoutChannel_throwsNamingTel", () => {
    expect(() => resolveListingCompanyContact(undefined, "8:00 - 20:00", "02363888999")).toThrow(invalid(TEL));
    expect(() => resolveListingCompanyContact("  ", undefined, "02363888999")).toThrow(invalid(TEL));
  });

  it("resolveListingCompanyContact_telMalformed_throwsNamingTel", () => {
    // Each number equals its channel, so only the form of the number is wrong: letters, 7 digits, 16 digits.
    for (const tel of ["0236388abc", "0236388", "0236388899999999"]) {
      expect(() => resolveListingCompanyContact(tel, "8:00 - 20:00", tel), tel).toThrow(invalid(TEL));
    }
  });

  it("resolveListingCompanyContact_telUnset_telOrNullNull", () => {
    for (const tel of [undefined, "", "   "]) {
      expect(resolveListingCompanyContact("0236 3 888 999", "8:00 - 20:00", tel)?.telOrNull, String(tel)).toBeNull();
    }
  });
});
