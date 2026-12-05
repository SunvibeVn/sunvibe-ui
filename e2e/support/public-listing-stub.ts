import { createServer, type ServerResponse } from "node:http";

// A stub of the API's anonymous listing read, for the @listing-build specs (listing-detail E07-S1 spec E07S1-D17): it
// answers only GET /api/v1/public/listings/<code>, by code, with Cache-Control: no-store as the API does, and counts the
// reads per code. It holds no credential and reads none: the web server calls it on the port of API_BASE_URL.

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
  },
  liveOn: "2026-12-01",
  lastConfirmedOn: "2026-12-03",
} as const;

/** The codes the stub answers, each with one kind of answer. */
export const STUB_CODES = {
  shown: "TD-2222-2222",
  notFound: "TD-3333-3333",
  serverError: "TD-4444-4444",
  rateLimited: "TD-5555-5555",
  dropped: "TD-6666-6666",
} as const;

export type PublicListingStub = {
  /** The reads of one code so far. */
  calls(code: string): number;
  /** The reads of every code so far. */
  total(): number;
  close(): Promise<void>;
};

const READ_PATH = /^\/api\/v1\/public\/listings\/([^/]+)$/;

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify(body));
}

const errorBody = (code: string, message: string) => ({ code, message, errors: [], correlationId: "stub" });

/** Starts the stub on 127.0.0.1 and the given port; resolves once it listens. */
export async function startPublicListingStub(port: number): Promise<PublicListingStub> {
  const counts = new Map<string, number>();
  const server = createServer((request, response) => {
    const match = request.method === "GET" ? READ_PATH.exec(new URL(request.url ?? "/", "http://stub").pathname) : null;
    if (!match) {
      sendJson(response, 404, errorBody("NOT_FOUND", "The resource was not found."));
      return;
    }
    const code = decodeURIComponent(match[1]);
    counts.set(code, (counts.get(code) ?? 0) + 1);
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
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
