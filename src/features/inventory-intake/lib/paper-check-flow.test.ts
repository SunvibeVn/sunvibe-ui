import { describe, expect, it } from "vitest";

import type { ApiResult } from "@/features/auth/client";

import type { IntakeBlock, PaperCheckContext } from "../types";

import { contextAnswer, runPaperCheck } from "./paper-check-flow";

const refused = (status: number, code: string, ...fields: string[]): ApiResult<never> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: fields.map((field) => ({ field, message: "server text" })),
  correlationId: "c-1",
});
const answered = <T,>(data: T): ApiResult<T> => ({ ok: true, data, status: 200, replayed: false });

describe("contextAnswer (paper owner 7.2)", () => {
  it("contextAnswer_eachAnswer_hasItsCase", () => {
    const context: PaperCheckContext = { proofId: "PR1" };
    expect(contextAnswer(answered(context))).toEqual({ kind: "open", context });
    for (const code of ["INTAKE_STATE", "OWNER_PATH_CLOSED"]) expect(contextAnswer(refused(409, code))).toEqual({ kind: "nothing" });
    expect(contextAnswer(refused(404, "OWNER_LEAD_NOT_FOUND"))).toEqual({ kind: "leave" });
    for (const kind of ["signed-out", "unavailable"] as const) expect(contextAnswer({ ok: false, kind })).toEqual({ kind: "session" });
    expect(contextAnswer(refused(403, "OWNER_CHECK_NOT_ALLOWED"))).toEqual({
      kind: "failed",
      message: { key: "errors.check-not-allowed-paper", correlationId: "c-1" },
    });
    expect(contextAnswer(refused(500, "INTERNAL_ERROR"))).toMatchObject({ kind: "failed", message: { key: "errors.retry" } });
    expect(contextAnswer({ ok: false, kind: "network" })).toMatchObject({ kind: "failed" });
  });

  it("contextAnswer_mayNotCheckTheEvidence_isRefusedAsBefore", () => {
    // The server answers this person since the contact can be checked alone; every field about the evidence is null then.
    const context: PaperCheckContext = { proofId: "PR1", recheckOnly: true, accepted: true, gateReady: null, signals: null };
    expect(contextAnswer(answered(context))).toEqual({ kind: "failed", message: { key: "errors.check-not-allowed-paper" } });
    expect(contextAnswer(answered({ ...context, recheckOnly: false }))).toMatchObject({ kind: "open" });
  });

  it("contextAnswer_partInEitherSide_hasThePanelsWords", () => {
    // The words of today are those of the case page.
    expect(contextAnswer(refused(403, "CASE_NOT_ALLOWED"))).toEqual({
      kind: "failed",
      message: { key: "paperCheck.cancelNotAllowed", correlationId: "c-1" },
    });
  });
});

describe("runPaperCheck (paper owner PU-8)", () => {
  function run(result: ApiResult<IntakeBlock>) {
    const order: string[] = [];
    const step = runPaperCheck({
      send: async () => (order.push("send"), result),
      reload: async () => void order.push("block"),
      reread: async () => void order.push("context"),
    });
    return step.then((answer) => ({ answer, order }));
  }

  it("runPaperCheck_done_readsNothing", async () => {
    expect(await run(answered({ status: "OWNER_CONFIRMED" }))).toEqual({ answer: { kind: "done", data: { status: "OWNER_CONFIRMED" } }, order: ["send"] });
  });

  it("runPaperCheck_conflict_readsTheBlockThenTheContext", async () => {
    for (const code of ["CONCURRENT_MODIFICATION", "INTAKE_STATE", "LANDLORD_PHONE_DIFFERS", "LANDLORD_RECHECK_PENDING"]) {
      const { answer, order } = await run(refused(409, code));
      expect([code, answer.kind, order]).toEqual([code, "message", ["send", "block", "context"]]);
    }
    expect((await run({ ok: false, kind: "network" })).order).toEqual(["send", "block", "context"]);
  });

  it("runPaperCheck_fields_readNothing", async () => {
    const { answer, order } = await run(refused(400, "PAPER_CHECK_INCOMPLETE", "numbersUsed"));
    expect([answer, order]).toEqual([
      { kind: "fields", fields: ["numbersUsed"], message: { key: "errors.check-incomplete", correlationId: "c-1" } },
      ["send"],
    ]);
  });

  it("runPaperCheck_refusedTime_readsTheEvidenceAgain", async () => {
    // A stop recorded after the read is not on screen yet (P8-D18).
    const { answer, order } = await run(refused(400, "PAPER_CHECK_INCOMPLETE", "numbersUsed", "contactedAt"));
    expect([answer, order]).toEqual([
      { kind: "fields", fields: ["numbersUsed", "contactedAt"], message: { key: "errors.check-incomplete", correlationId: "c-1" } },
      ["send", "block", "context"],
    ]);
    // An unreadable time has nothing to do with a stop.
    expect((await run(refused(400, "VALIDATION_FAILED", "contactedAt"))).order).toEqual(["send"]);
  });

  it("runPaperCheck_refusedAnswerAboutAStoppedHome_readsTheEvidenceAgain", async () => {
    // A stop on another lead moves no version here: the server can ask for an answer that the form never showed.
    for (const field of ["stillWantsAdvertising", "stoppedPropertyCode"]) {
      const { answer, order } = await run(refused(400, "PAPER_CHECK_INCOMPLETE", field));
      expect([field, answer.kind, order]).toEqual([field, "fields", ["send", "block", "context"]]);
    }
  });

  it("runPaperCheck_agreementOpen_keepsTheForm", async () => {
    expect(await run(refused(409, "LANDLORD_AGREEMENT_OPEN"))).toEqual({
      answer: { kind: "message", message: { key: "errors.agreement-open", correlationId: "c-1" }, reload: false },
      order: ["send"],
    });
  });

  it("runPaperCheck_contactNotAccepted_readsAgainAndSaysWhatToDo", async () => {
    const { answer, order } = await run(refused(400, "LANDLORD_CONTACT_NOT_ACCEPTED", "phone"));
    expect([answer, order]).toEqual([
      { kind: "message", message: { key: "paperCheck.contactNotAccepted", correlationId: "c-1" }, reload: true },
      ["send", "block", "context"],
    ]);
  });

  it("runPaperCheck_cancellationOfADecidedCase_saysWhoMay", async () => {
    const { answer } = await run(refused(403, "CASE_NOT_ALLOWED"));
    expect(answer).toMatchObject({ kind: "message", message: { key: "paperCheck.cancelNotAllowed", correlationId: "c-1" } });
  });

  it("runPaperCheck_notAllowed_saysItToAChecker", async () => {
    const { answer } = await run(refused(403, "OWNER_CHECK_NOT_ALLOWED"));
    expect(answer).toMatchObject({ kind: "message", message: { key: "errors.check-not-allowed-paper" } });
  });

  it("runPaperCheck_gone_leavesWithoutAnotherRead", async () => {
    expect(await run(refused(404, "OWNER_LEAD_NOT_FOUND"))).toEqual({ answer: { kind: "leave" }, order: ["send"] });
  });

  it("runPaperCheck_chosenEvidenceGone_readsTheBlockAloneAndSaysSo", async () => {
    // It was refused or cancelled meanwhile: the block alone tells whether the lead is gone.
    const order: string[] = [];
    const answer = await runPaperCheck({
      send: async () => refused(404, "OWNER_LEAD_NOT_FOUND"),
      reload: async () => void order.push("block"),
      reread: async () => void order.push("context"),
      evidenceGone: () => void order.push("forgotten"),
    });
    expect([answer, order]).toEqual([
      { kind: "message", message: { key: "errors.stale", correlationId: "c-1" }, reload: true },
      // The evidence that the server picks can be another landlord's: a person asks for that look.
      ["block", "forgotten"],
    ]);
  });
});
