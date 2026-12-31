import { describe, expect, it, vi } from "vitest";

import type { LandlordEvidenceInput, LandlordWithdrawalInput, PaperCancellationInput, PaperCheckInput, PaperRefusalInput } from "../types";

import {
  acceptPaper,
  answerOldConfirmations,
  cancelPaperAcceptance,
  getLandlord,
  changeLandlordContact,
  checkLandlordContact,
  correctLandlordEvidence,
  getLandlordWithdrawals,
  getPaperCheckContext,
  putLandlordEvidence,
  recordLandlordWithdrawal,
  refusePaper,
  releaseLandlordPhone,
  restoreLeadPhone,
} from "./landlord-api";

type Call = { method: string; path: string; init: { params: { path: unknown; query?: unknown }; body?: unknown } };

/** A fake typed client: the calls it received. */
function fakeClient() {
  const calls: Call[] = [];
  const record = (method: string) => (path: string, init: Call["init"]) => {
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

const evidence: LandlordEvidenceInput = {
  fullName: "Tran Thi Mai",
  phone: "0900000001",
  documentType: "TITLE_CERTIFICATE",
  documentDate: "2020-05-01",
  fileReference: "HS-2026-00012",
  expectedVersion: 3,
};
const check: PaperCheckInput = {
  proofId: "PR1",
  method: "CALL",
  contactedAt: "2026-12-26T02:00:00.000Z",
  leadSentBy: "LANDLORD",
  numbersUsed: ["LANDLORD_PHONE", "LEAD_PHONE"],
  nameMatchesPaper: true,
  basis: "Mai knows the house",
  questionVersion: "landlord-check-2026-12",
  expectedVersion: 4,
  landlordVersion: 2,
};
const refusal: PaperRefusalInput = { proofId: "PR1", reason: "OTHER_PERSON", leadSentBy: "NOT_ASKED", basis: "Another Mai", expectedVersion: 4 };
const cancellation: PaperCancellationInput = { proofId: "PR1", basis: "Wrong Mai", expectedVersion: 5, landlordVersion: 2 };

const withdrawal: LandlordWithdrawalInput = {
  scope: "LANDLORD",
  toldOn: "2026-12-27",
  channel: "PHONE_CALL",
  informant: "LANDLORD",
  expectedVersion: 5,
  proofId: "PR1",
  landlordVersion: 2,
  affectedProperties: 3,
};

async function sixCalls(): Promise<Call[]> {
  const { calls, deps } = fakeClient();
  await putLandlordEvidence("L1", evidence, deps);
  await getLandlord("L1", deps);
  await getPaperCheckContext("L1", deps);
  await acceptPaper("L1", check, deps);
  await refusePaper("L1", refusal, deps);
  await cancelPaperAcceptance("L1", cancellation, deps);
  return calls;
}

describe("landlord calls (property-create paper owner 7.1, 7.2)", () => {
  it("landlordApi_sixCalls_pathsAndBodies", async () => {
    const base = "/api/v1/staff/owner-leads/{leadId}/inventory-intake";
    const params = { path: { leadId: "L1" } };
    expect(await sixCalls()).toEqual([
      { method: "PUT", path: `${base}/landlord-evidence`, init: { params, body: evidence } },
      { method: "GET", path: `${base}/landlord`, init: { params } },
      { method: "GET", path: `${base}/paper-check-context`, init: { params } },
      { method: "POST", path: `${base}/paper-check`, init: { params, body: check } },
      { method: "POST", path: `${base}/paper-check/refusal`, init: { params, body: refusal } },
      { method: "POST", path: `${base}/paper-check/cancellation`, init: { params, body: cancellation } },
    ]);
  });

  it("landlordApi_withdrawals_pathsAndBody", async () => {
    const path = "/api/v1/staff/owner-leads/{leadId}/inventory-intake/landlord-withdrawals";
    const params = { path: { leadId: "L1" } };
    const { calls, deps } = fakeClient();
    await getLandlordWithdrawals("L1", deps);
    await recordLandlordWithdrawal("L1", withdrawal, deps);
    expect(calls).toEqual([
      { method: "GET", path, init: { params } },
      { method: "POST", path, init: { params, body: withdrawal } },
    ]);
  });

  it("landlordApi_checkOfOtherEvidence_namesItsId", async () => {
    const { calls, deps } = fakeClient();
    await getPaperCheckContext("L1", deps, "PR0");
    expect(calls).toEqual([
      {
        method: "GET",
        path: "/api/v1/staff/owner-leads/{leadId}/inventory-intake/paper-check-context",
        init: { params: { path: { leadId: "L1" }, query: { proofId: "PR0" } } },
      },
    ]);
  });

  it("landlordApi_recordOfOtherEvidence_namesItsId", async () => {
    const { calls, deps } = fakeClient();
    await getLandlord("L1", deps, "PR0");
    await getLandlordWithdrawals("L1", deps, "PR0");
    const base = "/api/v1/staff/owner-leads/{leadId}/inventory-intake";
    const init = { params: { path: { leadId: "L1" }, query: { proofId: "PR0" } } };
    expect(calls).toEqual([
      { method: "GET", path: `${base}/landlord`, init },
      { method: "GET", path: `${base}/landlord-withdrawals`, init },
    ]);
  });

  it("landlordApi_contact_pathsAndBodies", async () => {
    const { calls, deps } = fakeClient();
    const shown = { proofId: "PR1", landlordVersion: 2, affectedProperties: 3, deadEndConfirmed: false };
    const contact = { ...shown, fullName: "Tran Thi Mai", phone: "0900000001" };
    const release = { ...shown, basis: "Somebody else answers" };
    await changeLandlordContact("L1", contact, deps);
    await releaseLandlordPhone("L1", release, deps);
    const base = "/api/v1/staff/owner-leads/{leadId}/inventory-intake/landlord";
    const params = { path: { leadId: "L1" } };
    expect(calls).toEqual([
      { method: "PUT", path: `${base}/contact`, init: { params, body: contact } },
      { method: "POST", path: `${base}/phone-release`, init: { params, body: release } },
    ]);
  });

  it("landlordApi_correction_pathAndBody", async () => {
    const { calls, deps } = fakeClient();
    const body = { proofId: "PR1", landlordVersion: 2, expectedVersion: 7, fullName: "Tran Thi Mai", documentType: "SALE_CONTRACT", documentDate: "2019-05-20", fileReference: "HS-2026-00012" } as const;
    await correctLandlordEvidence("L1", body, deps);
    const path = "/api/v1/staff/owner-leads/{leadId}/inventory-intake/landlord-evidence/corrections";
    expect(calls).toEqual([{ method: "POST", path, init: { params: { path: { leadId: "L1" } }, body } }]);
  });

  it("landlordApi_contactChecks_pathsAndBodies", async () => {
    const { calls, deps } = fakeClient();
    const back = { proofId: "PR1", landlordVersion: 2, basis: "The lead shows her paper" };
    const check = { ...back, outcome: "STAFF_SENT_LEAD" } as const;
    await restoreLeadPhone("L1", back, deps);
    await checkLandlordContact("L1", check, deps);
    const base = "/api/v1/staff/owner-leads/{leadId}/inventory-intake/landlord";
    const params = { path: { leadId: "L1" } };
    expect(calls).toEqual([
      { method: "POST", path: `${base}/lead-phone-restoration`, init: { params, body: back } },
      { method: "POST", path: `${base}/contact-check`, init: { params, body: check } },
    ]);
  });

  it("landlordApi_oldConfirmations_pathAndBody", async () => {
    const { calls, deps } = fakeClient();
    const body = { proofId: "PR1", answer: "IN_DOUBT", confirmedBy: "NOT_KNOWN", leadSentBy: "NOT_ASKED", questionVersion: "old-confirmations-2027-01", basis: "A stranger answered" } as const;
    await answerOldConfirmations("L1", body, deps);
    const path = "/api/v1/staff/owner-leads/{leadId}/inventory-intake/paper-check/old-confirmations";
    expect(calls).toEqual([{ method: "POST", path, init: { params: { path: { leadId: "L1" } }, body } }]);
  });

  it("landlordApi_nameAndPhone_areInNoAddress", async () => {
    for (const { path, init } of await sixCalls()) {
      const address = JSON.stringify([path, init.params]);
      for (const secret of ["Mai", "0900000001", "HS-2026-00012", "PR1"]) expect(address).not.toContain(secret);
    }
  });
});
