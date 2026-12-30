import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type { LandlordStopEntry, LandlordWithdrawalResult, LandlordWithdrawals } from "../types";

import {
  NO_WITHDRAWALS,
  stoppedLines,
  withdrawalOffer,
  withdrawalRefusal,
  type WithdrawalsAnswer,
  withdrawalsAfter,
} from "./landlord-withdrawal-model";

const t = createTranslator({ locale: "en", messages: en, namespace: "InventoryIntake" });

const answered = <T>(data: T): ApiResult<T> => ({ ok: true, data, status: 200, replayed: false });
const refused = (status: number, code: string, ...fields: string[]): ApiResult<never> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: fields.map((field) => ({ field, message: "server text" })),
  correlationId: "c-1",
});

const ENTRY: LandlordStopEntry = { channel: "MESSAGE", informant: "OTHER_PERSON", recordedAt: "2026-12-27T02:00:00Z", recordedByName: "Test Manager", toldOn: "2026-12-26" };
const VIEW: LandlordWithdrawals = {
  scopes: ["PROPERTY", "LANDLORD"],
  version: 5,
  landlord: { affectedProperties: 3, landlordVersion: 7, proofId: "PR1" },
  withdrawals: { newest: [ENTRY], total: 1 },
};
const OFFER = {
  property: true,
  everything: { homes: 3, proofId: "PR1", landlordVersion: 7 },
  version: 5,
  recorded: { newest: [ENTRY], total: 1 },
};

describe("what this person may record (paper owner 5.1, 7.1)", () => {
  it("withdrawalOffer_eachAnswer", () => {
    const sale: LandlordWithdrawals = { scopes: ["PROPERTY"] };
    const rows: [string, LandlordWithdrawals, unknown][] = [
      ["a manager", VIEW, OFFER],
      ["a Sale", sale, { property: true, everything: null, version: null, recorded: null }],
      ["a manager without accepted evidence", { ...VIEW, scopes: ["PROPERTY"], landlord: null }, { ...OFFER, everything: null }],
      // Without the record there is nothing to send back, so it is not offered.
      ["a scope without its record", { ...VIEW, landlord: null }, { ...OFFER, everything: null }],
      ["a record without its scope", { ...VIEW, scopes: ["PROPERTY"] }, { ...OFFER, everything: null }],
      ["no scope", { ...VIEW, scopes: [] }, null],
      ["no such field", {} as LandlordWithdrawals, null],
    ];
    for (const [name, view, wanted] of rows) expect([name, withdrawalOffer(view)]).toEqual([name, wanted]);
  });

  it("withdrawalsAfter_eachAnswer", () => {
    const before: WithdrawalsAnswer = { offer: withdrawalOffer({ scopes: ["PROPERTY"], version: 4 }), failed: null };
    expect(withdrawalsAfter(answered(VIEW), before)).toEqual({ offer: OFFER, failed: null });
    const nothing: ApiResult<LandlordWithdrawals>[] = [
      refused(409, "NOTHING_TO_WITHDRAW"),
      refused(404, "NOT_FOUND"),
      refused(403, "INTAKE_NOT_ASSIGNEE"),
      refused(403, "OWNER_CHECK_NOT_ALLOWED"),
      refused(403, "FORBIDDEN"),
      { ok: false, kind: "signed-out" },
      { ok: false, kind: "unavailable" },
      answered({ scopes: [] }),
    ];
    for (const result of nothing) expect(withdrawalsAfter(result, before)).toEqual(NO_WITHDRAWALS);
    // A failed read says so and leaves what an earlier one offered.
    for (const result of [refused(500, "INTERNAL_ERROR"), refused(409, "NEW_CONFLICT")]) {
      expect(withdrawalsAfter(result, before)).toEqual({ offer: before.offer, failed: { key: "withdrawal.loadFailed", correlationId: "c-1" } });
    }
    expect(withdrawalsAfter({ ok: false, kind: "network" }, NO_WITHDRAWALS)).toEqual({ offer: null, failed: { key: "withdrawal.loadFailed" } });
  });
});

describe("what became of a withdrawal", () => {
  const said = (result: Partial<LandlordWithdrawalResult>, everything: boolean) =>
    stoppedLines({ workStopped: false, resultStopped: false, propertyStoppedForOtherLeads: false, properties: 0, ...result }, everything).map(
      ({ key, count }) => t(key, { count: count ?? 0 }),
    );
  const NOTHING_RAN = "Nothing was running on this lead. The withdrawal counts all the same: a call from before it no longer does.";
  const WORK = "The open work on this lead has stopped.";
  const RESULT = "The result of this lead is suspended.";
  const OTHERS = "The property is paused for other leads too, if there are any.";

  it("stoppedLines_eachAnswer", () => {
    const rows: [Partial<LandlordWithdrawalResult>, boolean, string[]][] = [
      [{}, false, [NOTHING_RAN]],
      [{ workStopped: true }, false, [WORK]],
      [{ resultStopped: true, propertyStoppedForOtherLeads: true, properties: 1 }, false, [RESULT, OTHERS]],
      [{ workStopped: true, resultStopped: true, propertyStoppedForOtherLeads: true, properties: 1 }, false, [WORK, RESULT, OTHERS]],
      // The result had stopped before.
      [{ propertyStoppedForOtherLeads: true, properties: 1 }, false, [NOTHING_RAN, OTHERS]],
      [{}, true, [NOTHING_RAN]],
      [{ workStopped: true }, true, [WORK]],
      // This lead was recorded first, then everything: the number of homes is what this one stopped.
      [{ propertyStoppedForOtherLeads: true, properties: 3 }, true, ["3 properties of this landlord are stopped, for other leads too, if there are any."]],
      [
        { resultStopped: true, propertyStoppedForOtherLeads: true, properties: 1 },
        true,
        [RESULT, "1 property of this landlord is stopped, for other leads too, if there are any."],
      ],
    ];
    for (const [result, everything, wanted] of rows) expect([result, everything, said(result, everything)]).toEqual([result, everything, wanted]);
  });

  it("withdrawalRefusal_eachAnswer", () => {
    const changed = "withdrawal.failed.changed";
    const rows: [ApiResult<never>, boolean, unknown][] = [
      [refused(400, "VALIDATION_FAILED", "toldOn"), false, { kind: "day" }],
      [refused(400, "VALIDATION_FAILED", "affectedProperties"), true, { kind: "message", message: { key: changed, correlationId: "c-1" } }],
      [refused(409, "CONCURRENT_MODIFICATION"), false, { kind: "message", message: { key: changed, correlationId: "c-1" } }],
      [refused(409, "AFFECTED_PROPERTIES_CHANGED"), true, { kind: "message", message: { key: "errors.homes-changed", correlationId: "c-1" } }],
      [refused(409, "NOTHING_TO_WITHDRAW"), false, { kind: "message", message: { key: "errors.nothing-to-withdraw", correlationId: "c-1" } }],
      [refused(404, "NOT_FOUND"), true, { kind: "message", message: { key: "withdrawal.failed.evidenceGone", correlationId: "c-1" } }],
      [refused(404, "NOT_FOUND"), false, { kind: "message", message: { key: "withdrawal.failed.noRight", correlationId: "c-1" } }],
      [refused(403, "OWNER_CHECK_NOT_ALLOWED"), true, { kind: "message", message: { key: "withdrawal.failed.noRight", correlationId: "c-1" } }],
      [refused(403, "INTAKE_NOT_ASSIGNEE"), false, { kind: "message", message: { key: "withdrawal.failed.noRight", correlationId: "c-1" } }],
      [refused(403, "FORBIDDEN"), false, { kind: "message", message: { key: "withdrawal.failed.noRight", correlationId: "c-1" } }],
      [refused(503, "CHANGE_IN_PROGRESS"), false, { kind: "message", message: { key: "withdrawal.failed.unsure", correlationId: "c-1" } }],
      [{ ok: false, kind: "network" }, false, { kind: "message", message: { key: "withdrawal.failed.unsure" } }],
      [{ ok: false, kind: "signed-out" }, false, { kind: "session" }],
      [{ ok: false, kind: "unavailable" }, false, { kind: "session" }],
    ];
    for (const [result, everything, wanted] of rows) expect([result, withdrawalRefusal(result, everything)]).toEqual([result, wanted]);
  });

  it("withdrawalTexts_neverNameALeadOrTheOtherSide", () => {
    const leaves = (value: unknown): string[] => (typeof value === "string" ? [value] : Object.values(value as object).flatMap(leaves));
    const texts = [...leaves(en.InventoryIntake.withdrawal), en.InventoryIntake.errors["homes-changed"], en.InventoryIntake.errors["nothing-to-withdraw"]];
    expect(texts.length).toBeGreaterThan(20);
    for (const text of texts) {
      // No lead by a name, no duplicate case, nobody on its other side, no account that stopped something, nothing "verified".
      expect(text).not.toMatch(/duplicate|\bcase\b|other (side|party)|account (withdrew|stopped)|verified/i);
      const values = [...text.matchAll(/\{(\w+)[,}]/g)].map(([, name]) => name);
      expect(values.filter((name) => !["count", "shown", "day", "time", "staff"].includes(name))).toEqual([]);
    }
  });
});
