import { act, configure, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { IntakeBlock } from "../types";

// Only the network and the router are fakes: the section inside a real session, so every request is seen.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: vi.fn() }),
}));

import { type FakeApi, fakeApi, json, renderSignedIn, serve, signOut } from "./intake-page.test-support";
import { IntakeSection } from "./intake-section";

configure({ asyncUtilTimeout: 10_000 });

const BLOCK: IntakeBlock = { status: "DRAFT", version: 3, gate: { ready: true, reasons: [] } };
const READ_BLOCK = "GET /inventory-intake";

function show(answers: FakeApi["answers"] = {}, change: Partial<FakeApi> = {}) {
  const api = fakeApi(BLOCK, { answers, ...change });
  serve(api);
  return { api, ...renderSignedIn(<IntakeSection leadId="L1" refreshKey={1} />) };
}
/** Longer than a request to the fake takes: what was not sent by now is not sent. */
const settle = () => act(() => new Promise<void>((resolve) => void setTimeout(resolve, 100)));

afterEach(signOut);

describe("IntakeSection and what it asks the server", { timeout: 60_000 }, () => {
  it("intakeSection_forbiddenOrSignedOut_asksNothingMore", async () => {
    const seen: [string, string[], boolean][] = [];
    const forbidden = show({ [READ_BLOCK]: () => json(403, { code: "FORBIDDEN" }) });
    await waitFor(() => expect(forbidden.api.sent).not.toEqual([]));
    await settle();
    seen.push(["forbidden", forbidden.api.sent.map(({ path }) => path), document.body.textContent !== ""]);
    // In this order: the session ends only while the page still listens.
    await signOut();
    forbidden.unmount();

    // The session ended meanwhile: the token is refused, and so is the refresh after it.
    const ended = show({ [READ_BLOCK]: () => json(401, { code: "UNAUTHORIZED" }) });
    const served = globalThis.fetch as unknown as (request: Request) => Promise<Response>;
    vi.stubGlobal("fetch", (request: Request) =>
      ended.api.sent.length > 0 && request.url.endsWith("/auth/session/refresh") ? Promise.resolve(json(401, { code: "UNAUTHORIZED" })) : served(request),
    );
    await waitFor(() => expect(ended.api.sent).not.toEqual([]));
    await settle();
    seen.push(["signed out", ended.api.sent.map(({ path }) => path), screen.queryByRole("region", { name: "Inventory intake" }) !== null]);

    const once = ["/api/v1/staff/owner-leads/L1/inventory-intake"];
    expect(seen).toEqual([
      ["forbidden", once, false],
      ["signed out", once, false],
    ]);
  });
});
