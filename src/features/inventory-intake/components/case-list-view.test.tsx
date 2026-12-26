import { configure, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { InventoryCasePage } from "../types";

// Only the network and the router are fakes.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ replace: vi.fn() }),
}));

import { CaseListView } from "./case-list-view";
import { type FakeApi, fakeApi, json, press, renderSignedIn, serve, signOut } from "./intake-page.test-support";

configure({ asyncUtilTimeout: 10_000 });

const CASES = "GET /api/v1/staff/inventory-cases";
const page = (leadCode: string, totalElements: number): InventoryCasePage => ({
  items: [{ caseId: `C-${leadCode}`, leadCode, wardName: "Hai Chau", createdAt: "2026-12-01T03:00:00Z" }],
  page: 0,
  size: 20,
  totalElements,
});

function open(answer: () => Response, change: Partial<FakeApi> = {}): FakeApi {
  const api = fakeApi({}, { roles: ["SALES_MANAGER"], userId: "U-manager", answers: { [CASES]: answer }, ...change });
  serve(api);
  renderSignedIn(<CaseListView />);
  return api;
}
const asked = (api: FakeApi) => api.sent.map((request) => request.search);

afterEach(signOut);

describe("CaseListView (spec 7.2)", { timeout: 40_000 }, () => {
  it("caseList_tabsAndPages_askTheServer", async () => {
    let answer = page("SV-1", 21);
    const api = open(() => json(200, answer));
    const link = await screen.findByRole("link", { name: /SV-1 · Hai Chau/ });
    expect(link.getAttribute("href")).toBe("/workspace/inventory-cases/C-SV-1");
    expect(screen.getByText("Page 1 of 2")).toBeTruthy();

    answer = page("SV-2", 21);
    await press("Next page");
    await screen.findByRole("link", { name: /SV-2/ });
    answer = page("SV-3", 1);
    await press("Decided");
    await screen.findByRole("link", { name: /SV-3/ });
    expect(asked(api)).toEqual(["?status=OPEN&page=0&size=20", "?status=OPEN&page=1&size=20", "?status=DECIDED&page=0&size=20"]);
    expect(screen.getByRole("button", { name: "Decided" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("caseList_emptyGoneAndFailed_eachHasItsText", async () => {
    let answer = json(500, { code: "INTERNAL_ERROR" });
    open(() => answer);
    expect((await screen.findByRole("alert")).textContent).toContain("The cases could not be read.");
    expect(screen.queryByText("No cases here.")).toBeNull();

    answer = json(200, { items: [], page: 0, size: 20, totalElements: 0 });
    await press("Try again");
    expect(await screen.findByText("No cases here.")).toBeTruthy();

    answer = json(404, { code: "NOT_FOUND" });
    await press("Decided");
    expect(await screen.findByText("Inventory cases are not available.")).toBeTruthy();
  });

  it("caseList_saleWithoutAManagerRole_readsNothing", async () => {
    const api = open(() => json(200, page("SV-1", 1)), { roles: ["SALE"] });
    await screen.findByRole("alert");
    expect(screen.queryByRole("heading", { name: "Inventory cases" })).toBeNull();
    expect(api.sent).toEqual([]);
  });
});
