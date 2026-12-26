import { createServer, type ServerResponse } from "node:http";

// A stub of the API's anonymous listing reads, for the @listing-build and @home-listings-build specs (listing-detail
// E07-S1 spec E07S1-D17, listing-search E07-S13 spec E07S13-D20): it answers GET /api/v1/public/listings/<code>, by
// code, and GET /api/v1/public/listings (the list), with the answers a spec sets, each with Cache-Control: no-store as
// the API does; it counts the detail reads per code and the list reads apart. Of the list reads it records the query,
// whether the service key came, the visitor IP header and whether an X-Forwarded-For came; the key's value is never
// kept. It holds no credential: the web server calls it on the port of API_BASE_URL.
//
// listing-search E07-S8 (E07S8-P11): it also answers the catalog paths GET /api/v1/public/provinces and
// GET /api/v1/public/provinces/<code>/wards with the answers a spec sets, and 404 for those a spec has not set, as
// before. Catalog reads are counted by neither total() nor listReads(): catalogReads() keeps them apart, with whether
// the key or the visitor IP header came. A list answer may carry a Location header (a 3xx the web server must not
// follow).
//
// listing-detail E07-S4 (E07S4-D15): the detail answer of a code can be set, and it also answers the sitemap feed
// GET /api/v1/public/listings/sitemap-entries with the answers a spec sets (before that with the 404 it always gave). Feed
// reads are counted by neither calls() nor total(): sitemapRecords() keeps them apart. Of a detail read and a feed read it
// records whether the key or the visitor IP header came.

/**
 * The one shown listing: the values of `PUBLIC_LISTING` (src/features/listing-detail/lib/public-listing.test-support.ts),
 * copied as a plain object, because no e2e file imports from src. `liveOn` and `lastConfirmedOn` are two different
 * dates (DP-6): the page shows the first and never the second.
 */
export const STUB_LISTING = {
  code: "TD-2222-2222",
  urlWords: "can-ho-chung-cu-2-phong-ngu-phuong-hai-chau",
  transactionType: "LONG_TERM_RENT",
  propertyType: "APARTMENT",
  provinceCode: "48",
  provinceName: "Đà Nẵng",
  wardCode: "20242",
  wardName: "Hải Châu",
  wardType: "WARD",
  bedrooms: 2,
  bathrooms: 1,
  areaSqm: 65,
  terms: {
    monthlyRent: { amount: 8_000_000, currency: "VND", unit: "MONTH" },
    deposit: { basis: "MONTHS", months: 2, amount: null, currency: null },
    minimumTermMonths: 12,
    paymentPeriodMonths: 1,
    mandatoryFees: [{ name: "Tiền điện", basis: "AMOUNT", amount: 3500, currency: "VND", chargeUnit: "PER_KWH" }],
  },
  title: "Căn hộ gần sông Hàn, ban công rộng",
  description: "Căn hộ sáng, thoáng, nội thất đầy đủ.\nGần chợ Hàn và cầu Rồng.",
  features: {
    furnishing: "FULL",
    airConditioner: true,
    waterHeater: false,
    fridge: true,
    washingMachine: null,
    kitchen: null,
    balcony: false,
    elevator: false,
    motorbikeParking: false,
    carParking: false,
    internet: true,
    pets: null,
    noSharedLandlord: false,
    flexibleHours: false,
  },
  liveOn: "2026-12-01",
  lastConfirmedOn: "2026-12-03",
  surveyVisitedOn: "2026-11-20",
} as const;

/** The codes the stub answers, each with one kind of answer. */
export const STUB_CODES = {
  shown: "TD-2222-2222",
  notFound: "TD-3333-3333",
  serverError: "TD-4444-4444",
  rateLimited: "TD-5555-5555",
  dropped: "TD-6666-6666",
} as const;

/**
 * One answer of the list path or of a catalog path: a status and a JSON body, with a `Location` header when given, or a
 * dropped connection.
 */
export type ListAnswer = { status: number; body: unknown; location?: string } | "drop";

/** What the stub keeps of one catalog read: the path, and whether the key or the visitor IP header came. */
export type CatalogRecord = { path: string; keyPresent: boolean; visitorIpCame: boolean };

/** What the stub keeps of one list read: never the key's value. */
export type ListRecord = {
  /** The query as it came, without the "?" ("page=2"). */
  query: string;
  keyPresent: boolean;
  visitorIp: string | null;
  forwardedForCame: boolean;
};

/** What the stub keeps of one detail read: never the key's value. */
export type DetailRecord = { code: string; keyPresent: boolean; visitorIpCame: boolean };

/** What the stub keeps of one read of the sitemap feed: the query without the "?" ("after=TD-2222-2222"), never the key's value. */
export type SitemapRecord = { query: string; keyPresent: boolean; visitorIpCame: boolean };

export type PublicListingStub = {
  /** The detail reads of one code so far. */
  calls(code: string): number;
  /** The detail reads of every code so far; the list reads are not counted here. */
  total(): number;
  /** The answers of the next list reads: each read takes the next, the last repeats. */
  setListAnswers(answers: ListAnswer[]): void;
  /** The list reads so far. */
  listReads(): number;
  /** One record per list read, in order. */
  listRecords(): ListRecord[];
  /** The answer of every later province list read; `null` gives the 404 again. */
  setProvincesAnswer(answer: ListAnswer | null): void;
  /** The answer of every later ward list read of one province; `null` gives the 404 again. */
  setWardsAnswer(provinceCode: string, answer: ListAnswer | null): void;
  /** One record per catalog read (province list or ward list), in order. */
  catalogReads(): CatalogRecord[];
  /** The answer of every later detail read of one code; `null` gives the answer it had before again. */
  setDetailAnswer(code: string, answer: ListAnswer | null): void;
  /** One record per detail read, in order. */
  detailRecords(): DetailRecord[];
  /** The answers of the next reads of the sitemap feed: each read takes the next, the last repeats. */
  setSitemapAnswers(answers: ListAnswer[]): void;
  /** One record per read of the sitemap feed, in order. */
  sitemapRecords(): SitemapRecord[];
  close(): Promise<void>;
};

const READ_PATH = /^\/api\/v1\/public\/listings\/([^/]+)$/;
const LIST_PATH = "/api/v1/public/listings";
/** READ_PATH matches it too, so its branch stands before the detail's. */
const SITEMAP_PATH = "/api/v1/public/listings/sitemap-entries";
const PROVINCES_PATH = "/api/v1/public/provinces";
const WARDS_PATH = /^\/api\/v1\/public\/provinces\/([^/]+)\/wards$/;

/** The list answer before a spec sets one: a successful read with no listing. */
const EMPTY_LIST: ListAnswer = { status: 200, body: { cards: [], count: 0, countCapped: false, hasNext: false } };

function sendJson(response: ServerResponse, status: number, body: unknown, location?: string): void {
  response.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    ...(location === undefined ? {} : { Location: location }),
  });
  response.end(JSON.stringify(body));
}

const errorBody = (code: string, message: string) => ({ code, message, errors: [], correlationId: "stub" });

/** The 404 of a path the stub does not answer, or of a catalog path whose answer a spec has not set. */
const NOT_FOUND: ListAnswer = { status: 404, body: errorBody("NOT_FOUND", "The resource was not found.") };

/** Starts the stub on 127.0.0.1 and the given port; resolves once it listens. */
export async function startPublicListingStub(port: number): Promise<PublicListingStub> {
  const counts = new Map<string, number>();
  let listAnswers: ListAnswer[] = [EMPTY_LIST];
  let nextListAnswer = 0;
  const records: ListRecord[] = [];
  let provincesAnswer: ListAnswer | null = null;
  const wardsAnswers = new Map<string, ListAnswer>();
  const catalog: CatalogRecord[] = [];
  const detailAnswers = new Map<string, ListAnswer>();
  const details: DetailRecord[] = [];
  let sitemapAnswers: ListAnswer[] = [NOT_FOUND];
  let nextSitemapAnswer = 0;
  const sitemapReads: SitemapRecord[] = [];
  const answer =(request: { socket: { destroy(): void } }, response: ServerResponse, given: ListAnswer): void => {
    if (given === "drop") request.socket.destroy();
    else sendJson(response, given.status, given.body, given.location);
  };
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://stub");
    const wards = request.method === "GET" ? WARDS_PATH.exec(url.pathname) : null;
    if (wards || (request.method === "GET" && url.pathname === PROVINCES_PATH)) {
      catalog.push({
        path: url.pathname,
        keyPresent: request.headers["x-sunvibe-service-key"] !== undefined,
        visitorIpCame: request.headers["x-sunvibe-visitor-ip"] !== undefined,
      });
      const given = wards ? wardsAnswers.get(decodeURIComponent(wards[1])) : provincesAnswer;
      answer(request, response, given ?? NOT_FOUND);
      return;
    }
    if (request.method === "GET" && url.pathname === LIST_PATH) {
      const visitorIp = request.headers["x-sunvibe-visitor-ip"];
      records.push({
        query: url.search.slice(1),
        keyPresent: Boolean(request.headers["x-sunvibe-service-key"]),
        visitorIp: typeof visitorIp === "string" ? visitorIp : null,
        forwardedForCame: request.headers["x-forwarded-for"] !== undefined,
      });
      const next = listAnswers[Math.min(nextListAnswer, listAnswers.length - 1)];
      nextListAnswer += 1;
      answer(request, response, next);
      return;
    }
    const caller = {
      keyPresent: Boolean(request.headers["x-sunvibe-service-key"]),
      visitorIpCame: request.headers["x-sunvibe-visitor-ip"] !== undefined,
    };
    if (request.method === "GET" && url.pathname === SITEMAP_PATH) {
      sitemapReads.push({ query: url.search.slice(1), ...caller });
      const next = sitemapAnswers[Math.min(nextSitemapAnswer, sitemapAnswers.length - 1)];
      nextSitemapAnswer += 1;
      answer(request, response, next);
      return;
    }
    const match = request.method === "GET" ? READ_PATH.exec(url.pathname) : null;
    if (!match) {
      sendJson(response, 404, errorBody("NOT_FOUND", "The resource was not found."));
      return;
    }
    const code = decodeURIComponent(match[1]);
    counts.set(code, (counts.get(code) ?? 0) + 1);
    details.push({ code, ...caller });
    const detailAnswer = detailAnswers.get(code);
    if (detailAnswer) {
      answer(request, response, detailAnswer);
      return;
    }
    switch (code) {
      case STUB_CODES.shown:
        sendJson(response, 200, STUB_LISTING);
        return;
      case STUB_CODES.serverError:
        sendJson(response, 500, errorBody("INTERNAL_ERROR", "Something went wrong."));
        return;
      case STUB_CODES.rateLimited:
        sendJson(response, 429, errorBody("RATE_LIMITED", "Too many requests."));
        return;
      case STUB_CODES.dropped:
        request.socket.destroy();
        return;
      default:
        sendJson(response, 404, errorBody("NOT_FOUND", "The resource was not found."));
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });
  return {
    calls: (code) => counts.get(code) ?? 0,
    total: () => [...counts.values()].reduce((sum, count) => sum + count, 0),
    setListAnswers: (answers) => {
      listAnswers = answers.length > 0 ? [...answers] : [EMPTY_LIST];
      nextListAnswer = 0;
    },
    listReads: () => records.length,
    listRecords: () => records.map((record) => ({ ...record })),
    setProvincesAnswer: (given) => {
      provincesAnswer = given;
    },
    setWardsAnswer: (provinceCode, given) => {
      if (given === null) wardsAnswers.delete(provinceCode);
      else wardsAnswers.set(provinceCode, given);
    },
    catalogReads: () => catalog.map((record) => ({ ...record })),
    setDetailAnswer: (code, given) => {
      if (given === null) detailAnswers.delete(code);
      else detailAnswers.set(code, given);
    },
    detailRecords: () => details.map((record) => ({ ...record })),
    setSitemapAnswers: (answers) => {
      sitemapAnswers = answers.length > 0 ? [...answers] : [NOT_FOUND];
      nextSitemapAnswer = 0;
    },
    sitemapRecords: () => sitemapReads.map((record) => ({ ...record })),
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
