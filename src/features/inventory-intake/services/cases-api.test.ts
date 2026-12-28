import { describe, expect, it, vi } from "vitest";

import { answerCaseOwner, decideCase, getCase, listCases } from "./cases-api";

/** A fake typed client: the calls it received. */
function fakeClient() {
  const calls: { method: string; path: string; init: unknown }[] = [];
  const record = (method: string) => (path: string, init: unknown) => {
    calls.push({ method, path, init });
    return Promise.resolve();
  };
  const client = { GET: record("GET"), POST: record("POST"), PUT: record("PUT") };
  const callApi = vi.fn(async (run: (c: never) => unknown) => {
    await run(client as never);
    return { ok: true, data: {}, status: 200, replayed: false } as never;
  });
  return { calls, deps: { callApi: callApi as never } };
}

describe("case calls", () => {
  it("casesApi_threeCalls_pathQueryAndBody", async () => {
    const { calls, deps } = fakeClient();
    await listCases({ status: "DECIDED", page: 2, size: 20 }, deps);
    await getCase("C1", deps);
    const decision = { outcome: "SAME_ASSET", proceedingIntakeId: "I2", basis: "The same house", expectedVersion: 3 } as const;
    await decideCase("C1", decision, deps);
    expect(calls).toEqual([
      { method: "GET", path: "/api/v1/staff/inventory-cases", init: { params: { query: { status: "DECIDED", page: 2, size: 20 } } } },
      { method: "GET", path: "/api/v1/staff/inventory-cases/{caseId}", init: { params: { path: { caseId: "C1" } } } },
      { method: "POST", path: "/api/v1/staff/inventory-cases/{caseId}/decision", init: { params: { path: { caseId: "C1" } }, body: decision } },
    ]);
  });

  it("casesApi_answer_pathAndBody", async () => {
    const { calls, deps } = fakeClient();
    // Null says that the case showed no evidence of the other side; it is sent back as shown.
    const answer = { proofId: "PR1", otherProofId: null, answer: "SAME_PERSON", basis: "Both papers in hand", expectedVersion: 3 } as const;
    await answerCaseOwner("C1", answer, deps);
    expect(calls).toEqual([
      { method: "POST", path: "/api/v1/staff/inventory-cases/{caseId}/owner-answers", init: { params: { path: { caseId: "C1" } }, body: answer } },
    ]);
  });

  it("casesApi_answerDue_isAStatusOfTheList", async () => {
    const { calls, deps } = fakeClient();
    await listCases({ status: "ANSWER_DUE", page: 0, size: 20 }, deps);
    expect(calls.map(({ init }) => init)).toEqual([{ params: { query: { status: "ANSWER_DUE", page: 0, size: 20 } } }]);
  });
});
