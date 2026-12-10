import { afterEach, describe, expect, it, vi } from "vitest";

import { publicEnv } from "@/config/public-env";
import { createPublicClient } from "@/lib/api";

import type { ListingReportBody } from "../lib/listing-report-form";

import { sendListingReport } from "./listing-report-api";

// The browser call of the report (listing-detail E07-S2 spec 4.1, 6.1; E07S2-D12, D16; RP-11): anonymous, no cookie and no
// token, the base address read only when a report is sent.
const BODY: ListingReportBody = {
  listingCode: "TD-2222-2222",
  category: "SUSPECTED_SCAM",
  contact: "0905 123 456",
  consent: { accepted: true, noticeVersion: "listing-report-2026-11-14" },
};

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}

function recordingClient(answer: () => Response) {
  const requests: Request[] = [];
  const client = createPublicClient({
    baseUrl: "http://api.test",
    fetch: async (request) => {
      requests.push(request);
      return answer();
    },
  });
  return { client, requests };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("sendListingReport", () => {
  it("sendListingReport_request_pathBodyOmitNoAuthorization", async () => {
    const { client, requests } = recordingClient(() => json(202, { companyChannel: null }));

    await sendListingReport(BODY, client);

    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request.method).toBe("POST");
    expect(request.url).toBe("http://api.test/api/v1/public/listing-reports");
    expect(request.credentials).toBe("omit");
    expect(request.headers.get("Authorization")).toBeNull();
    expect(await request.json()).toEqual(BODY);

    // Without a client, the call builds one when it is made, at the public API address.
    const sent: Request[] = [];
    vi.stubGlobal("fetch", async (request: Request) => {
      sent.push(request);
      return json(202, { companyChannel: null });
    });
    await sendListingReport(BODY);
    expect(sent.map((request) => request.url)).toEqual([`${publicEnv.apiUrl}/api/v1/public/listing-reports`]);
    expect(sent[0]?.credentials).toBe("omit");
    expect(sent[0]?.headers.get("Authorization")).toBeNull();
  });

  it("sendListingReport_answers_publicResult", async () => {
    const accepted = recordingClient(() => json(202, { companyChannel: "1900 0000" }));
    expect(await sendListingReport(BODY, accepted.client)).toMatchObject({
      ok: true,
      status: 202,
      data: { companyChannel: "1900 0000" },
    });

    const limited = recordingClient(() =>
      json(429, { code: "RATE_LIMITED", message: "Too many requests." }, { "Retry-After": "60" }),
    );
    expect(await sendListingReport(BODY, limited.client)).toEqual({
      ok: false,
      kind: "http",
      status: 429,
      code: "RATE_LIMITED",
      fieldErrors: [],
      correlationId: undefined,
      retryAfterSeconds: 60,
    });
  });
});
