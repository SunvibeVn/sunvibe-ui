import { afterEach, describe, expect, it, vi } from "vitest";

import { publicReadHeaders, publicReadKeyHeader } from "./public-read-key";

// The headers the web server sends on a public listing read (listing-search E07-S13 spec E07S13-D15, AC-11, SV-345):
// the service key when the host holds one, and the visitor's IP only beside it, only from the header the host names,
// only when that header holds one IP literal. The values below are plainly fake.
const KEY = "test-key-0000000000000000000000000000";
const OTHER_KEY = "test-key-1111111111111111111111111111";
const KEY_HEADER = "X-Sunvibe-Service-Key";
const IP_HEADER = "X-Sunvibe-Visitor-Ip";

function configure(key: string | undefined, source: string | undefined) {
  vi.stubEnv("LISTING_READ_SERVICE_KEY", key);
  vi.stubEnv("LISTING_READ_VISITOR_IP_HEADER", source);
}

/** The request headers as a browser behind the host would send them, with a forged X-Forwarded-For. */
const request = (extra: Record<string, string> = {}) =>
  new Headers({ "x-forwarded-for": "203.0.113.99", ...extra });

describe("publicReadHeaders", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("publicReadHeaders_noKey_noHeaderAtAll", () => {
    configure(undefined, "x-real-ip");
    expect(publicReadHeaders(request({ "x-real-ip": "198.51.100.23" }))).toEqual({});

    configure("", "x-real-ip");
    expect(publicReadHeaders(request({ "x-real-ip": "198.51.100.23" }))).toEqual({});
  });

  it("publicReadHeaders_keyWithoutSource_keyOnly", () => {
    configure(KEY, undefined);
    expect(publicReadHeaders(request({ "x-real-ip": "198.51.100.23" }))).toEqual({ [KEY_HEADER]: KEY });

    configure(KEY, "");
    expect(publicReadHeaders(request({ "x-real-ip": "198.51.100.23" }))).toEqual({ [KEY_HEADER]: KEY });

    // A source that is no header name is read as none, never thrown.
    configure(KEY, "x real ip");
    expect(publicReadHeaders(request({ "x-real-ip": "198.51.100.23" }))).toEqual({ [KEY_HEADER]: KEY });
  });

  it("publicReadHeaders_keyAndSource_visitorIpFromTheNamedHeader", () => {
    configure(KEY, "x-real-ip");
    expect(publicReadHeaders(request({ "x-real-ip": "198.51.100.23" }))).toEqual({
      [KEY_HEADER]: KEY,
      [IP_HEADER]: "198.51.100.23",
    });
    expect(publicReadHeaders(request({ "x-real-ip": "2001:db8::17" }))).toEqual({
      [KEY_HEADER]: KEY,
      [IP_HEADER]: "2001:db8::17",
    });
    const longest = "ffff:ffff:ffff:ffff:ffff:ffff:255.255.255.255";
    expect(longest).toHaveLength(45);
    expect(publicReadHeaders(request({ "x-real-ip": longest }))).toEqual({ [KEY_HEADER]: KEY, [IP_HEADER]: longest });
  });

  it("publicReadHeaders_sourceNotOneIp_noVisitorIp", () => {
    configure(KEY, "x-real-ip");
    // An IPv6 literal with a zone id, which isIP of node:net reads as an IP, one character over the cap.
    const tooLong = `fe80::1%${"a".repeat(38)}`;
    expect(tooLong).toHaveLength(46);
    for (const value of ["example.com", "1.2.3.4, 5.6.7.8", tooLong, "", "1.2.3", "198.51.100.23:8080"]) {
      expect(publicReadHeaders(request({ "x-real-ip": value })), value).toEqual({ [KEY_HEADER]: KEY });
    }
    expect(publicReadHeaders(request()), "header absent").toEqual({ [KEY_HEADER]: KEY });
  });

  // listing-detail E07-S4 (E07S4-D13, SV-352): isIP of node:net accepts a zone id, the API refuses it, and it names an
  // interface of one machine, not a visitor.
  it("publicReadHeaders_zoneId_noVisitorIp", () => {
    configure(KEY, "x-real-ip");
    for (const value of ["fe80::1%eth0", "fe80::1%1"]) {
      expect(publicReadHeaders(request({ "x-real-ip": value })), value).toEqual({ [KEY_HEADER]: KEY });
    }
    expect(publicReadHeaders(request({ "x-real-ip": "fe80::1" }))).toEqual({ [KEY_HEADER]: KEY, [IP_HEADER]: "fe80::1" });
  });

  it("publicReadHeaders_sourceNamesAnotherHeader_forwardedForNotCarried", () => {
    for (const source of [undefined, "x-real-ip"]) {
      configure(KEY, source);
      const headers = publicReadHeaders(request());
      expect(headers, String(source)).toEqual({ [KEY_HEADER]: KEY });
      expect(Object.values(headers), String(source)).not.toContain("203.0.113.99");
      expect(Object.keys(headers).map((name) => name.toLowerCase()), String(source)).not.toContain("x-forwarded-for");
    }
  });

  it("publicReadHeaders_sourceIsForwardedFor_oneIpCarried", () => {
    configure(KEY, "x-forwarded-for");
    expect(publicReadHeaders(new Headers({ "x-forwarded-for": "203.0.113.7" }))).toEqual({
      [KEY_HEADER]: KEY,
      [IP_HEADER]: "203.0.113.7",
    });
    expect(publicReadHeaders(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toEqual({
      [KEY_HEADER]: KEY,
    });
  });

  it("publicReadHeaders_readAtEachCall", () => {
    configure(KEY, undefined);
    expect(publicReadHeaders(request())).toEqual({ [KEY_HEADER]: KEY });

    configure(OTHER_KEY, "x-real-ip");
    expect(publicReadHeaders(request({ "x-real-ip": "198.51.100.23" }))).toEqual({
      [KEY_HEADER]: OTHER_KEY,
      [IP_HEADER]: "198.51.100.23",
    });
  });
});

// The header of a stored read (listing-detail E07-S4 spec E07S4-D13): a "use cache" lookup cannot read the request, so it
// names no visitor, whatever the host configured.
describe("publicReadKeyHeader", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("publicReadKeyHeader_withAndWithoutAKey_keyHeaderOrNothing", () => {
    for (const source of [undefined, "x-real-ip", "x-forwarded-for"]) {
      configure(undefined, source);
      expect(publicReadKeyHeader(), String(source)).toEqual({});

      configure("", source);
      expect(publicReadKeyHeader(), String(source)).toEqual({});

      // The key alone, never the visitor header; read at each call.
      configure(KEY, source);
      expect(publicReadKeyHeader(), String(source)).toEqual({ [KEY_HEADER]: KEY });

      configure(OTHER_KEY, source);
      expect(publicReadKeyHeader(), String(source)).toEqual({ [KEY_HEADER]: OTHER_KEY });
    }
  });
});
