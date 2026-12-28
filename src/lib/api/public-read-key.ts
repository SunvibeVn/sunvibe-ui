import "server-only";

import { isIP } from "node:net";

// The headers of the public listing reads made by the web server (listing-search E07-S13 spec E07S13-D15, listing-detail
// E07-S4 spec E07S4-D13, ADR-012 decision 4, ADR-001 "Amendment 2026-11-14"): the list reads, made per request, and the
// two stored lookups, the detail's and the sitemap's. The only reader of the two variables below: both are server-only
// (no NEXT_PUBLIC_), read at each call, and neither value is logged, thrown, returned to a page or put in a URL.
//
// - LISTING_READ_SERVICE_KEY: the web host's service key, a rate budget of the API (not a user token). Unset, as in
//   dev and preview builds, the read goes without any of these headers and draws on the host's address budget.
// - LISTING_READ_VISITOR_IP_HEADER: the request header that holds the visitor's IP as the host guarantees it (per host:
//   dev none; staging-local x-forwarded-for, which its Caddy writes over the client's value; production none until
//   checked). Unset, no IP is sent; X-Forwarded-For is never read unless the host names it.

const KEY_HEADER = "X-Sunvibe-Service-Key";
const VISITOR_IP_HEADER = "X-Sunvibe-Visitor-Ip";

/** The longest IP literal the API reads (E07S13-D13). */
const MAX_IP_LENGTH = 45;

/**
 * The visitor's IP from the header the host names, when it holds one IP literal; else null. A literal with a zone id
 * (`fe80::1%eth0`) is none: the API refuses it, and it says nothing about a visitor (E07S4-D13).
 */
function visitorIp(requestHeaders: Headers, source: string): string | null {
  let value: string | null;
  try {
    value = requestHeaders.get(source);
  } catch {
    // A configured name that is no header name: no IP, as with no source.
    return null;
  }
  if (value === null || value.length > MAX_IP_LENGTH || value.includes("%") || isIP(value) === 0) return null;
  return value;
}

/**
 * The key header alone, or nothing without a key: for a stored (`"use cache"`) lookup, which cannot read the request and
 * so names no visitor. It draws on the key's own budget of that read (E07S4-D9, D13).
 */
export function publicReadKeyHeader(): Record<string, string> {
  const key = process.env.LISTING_READ_SERVICE_KEY;
  return key ? { [KEY_HEADER]: key } : {};
}

/**
 * The headers to send with the list read: none without a key; the key; and the visitor's IP beside it only when the
 * host names its source and that header holds one IP (a list, a name or a port is no IP).
 */
export function publicReadHeaders(requestHeaders: Headers): Record<string, string> {
  const headers = publicReadKeyHeader();
  if (!(KEY_HEADER in headers)) return headers;
  const source = process.env.LISTING_READ_VISITOR_IP_HEADER;
  if (!source) return headers;
  const ip = visitorIp(requestHeaders, source);
  if (ip !== null) headers[VISITOR_IP_HEADER] = ip;
  return headers;
}
