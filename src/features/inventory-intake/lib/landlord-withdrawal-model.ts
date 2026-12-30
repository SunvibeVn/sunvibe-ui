import type { ApiResult } from "@/features/auth/client";

import { type IntakeUiErrorKind, toIntakeUiError } from "../services/intake-api";
import type { LandlordStopEntries, LandlordWithdrawalResult, LandlordWithdrawals } from "../types";

import type { IntakeMessage } from "./intake-command";
import type { IntakeKey } from "./labels";

// What this person may record about a landlord who withdraws, and what became of it (property-create paper owner 4.7, 5.1,
// 7.1). It holds no name and no phone of a landlord.

export type WithdrawalOffer = {
  /** This lead's property. */
  property: boolean;
  /** Every home of the landlord: how many would stop, and what goes back with the answer. */
  everything: { homes: number; proofId: string; landlordVersion: number } | null;
  /** The version of the lead's intake; null without one. */
  version: number | null;
  /** What staff recorded on this lead before; managers alone get it. */
  recorded: LandlordStopEntries | null;
};

/** Null, and no panel, when neither of the two can be recorded. */
export function withdrawalOffer(view: LandlordWithdrawals): WithdrawalOffer | null {
  const scopes = view.scopes ?? [];
  const target = scopes.includes("LANDLORD") ? view.landlord : null;
  const property = scopes.includes("PROPERTY");
  if (!property && !target) return null;
  return {
    property,
    everything: target ? { homes: target.affectedProperties, proofId: target.proofId, landlordVersion: target.landlordVersion } : null,
    version: view.version ?? null,
    recorded: view.withdrawals ?? null,
  };
}

/** What a read left: an offer or none, and what to say when it failed. */
export type WithdrawalsAnswer = { offer: WithdrawalOffer | null; failed: IntakeMessage | null };

export const NO_WITHDRAWALS: WithdrawalsAnswer = { offer: null, failed: null };

/** Nothing to record, or nobody who may: no panel and no title. The session screens answer the session states. */
const NOTHING: ReadonlySet<IntakeUiErrorKind> = new Set([
  "nothing-to-withdraw",
  "not-found",
  "forbidden",
  "not-assignee",
  "check-not-allowed",
  "case-not-allowed",
  "signed-out",
  "unavailable",
]);

/** A failed read says so and leaves what an earlier one offered. */
export function withdrawalsAfter(result: ApiResult<LandlordWithdrawals>, before: WithdrawalsAnswer): WithdrawalsAnswer {
  if (result.ok) return { offer: withdrawalOffer(result.data), failed: null };
  const error = toIntakeUiError(result);
  if (error !== null && NOTHING.has(error.kind)) return NO_WITHDRAWALS;
  return { offer: before.offer, failed: message("withdrawal.loadFailed", error?.correlationId) };
}

export type StoppedLine = { key: IntakeKey; count?: number };

/**
 * What a withdrawal ended, in the words of the answer (P8-D15). It never says that another lead exists, nor what became of
 * a duplicate case. After a stop of everything the number of homes counts, also when this lead's own had stopped before.
 */
export function stoppedLines(result: LandlordWithdrawalResult, everything: boolean): StoppedLine[] {
  const here: StoppedLine[] = [
    ...(result.workStopped ? [{ key: "withdrawal.stopped.work" } as const] : []),
    ...(result.resultStopped ? [{ key: "withdrawal.stopped.result" } as const] : []),
  ];
  if (everything && result.properties > 0) return [...here, { key: "withdrawal.stopped.properties", count: result.properties }];
  const ran: StoppedLine[] = here.length > 0 ? here : [{ key: "withdrawal.stopped.nothing" }];
  return result.propertyStoppedForOtherLeads ? [...ran, { key: "withdrawal.stopped.otherLeads" }] : ran;
}

export const isNotFound = (result: ApiResult<unknown>): boolean => toIntakeUiError(result)?.kind === "not-found";

/** What a refused withdrawal means: the session screens answer, the day is not accepted, or words above the form. */
export type WithdrawalRefusal = { kind: "session" } | { kind: "day" } | { kind: "message"; message: IntakeMessage };

/** What is known about a withdrawal that was sent, for a page that forgets its lead. */
export type WithdrawalEnd = "stored" | "notStored" | "unsure";

/** A lost answer, or one that says "in progress", does not tell; every other refusal stored nothing. */
export function withdrawalEnd(result: ApiResult<unknown>): WithdrawalEnd {
  if (result.ok) return "stored";
  return toIntakeUiError(result)?.kind === "retry" ? "unsure" : "notStored";
}

/** What became of a press, to be shown. */
export type WithdrawalSaid = { kind: "stopped"; lines: StoppedLine[] } | { kind: "refused"; message: IntakeMessage };

/**
 * Words of this panel in place of the general ones, which speak of the intake or of an owner check. Whoever lost the lead
 * while the landlord was on the phone reads that nothing was stored.
 */
const WORDS: Partial<Record<IntakeUiErrorKind, IntakeKey>> = {
  validation: "withdrawal.failed.changed",
  stale: "withdrawal.failed.changed",
  state: "withdrawal.failed.changed",
  // Lost, or not taken: the server never refuses the same one again (4.7).
  retry: "withdrawal.failed.unsure",
  "not-found": "withdrawal.failed.noRight",
  forbidden: "withdrawal.failed.noRight",
  "not-assignee": "withdrawal.failed.noRight",
  "check-not-allowed": "withdrawal.failed.noRight",
};

export function withdrawalRefusal(result: ApiResult<unknown>, everything: boolean): WithdrawalRefusal {
  const { kind, fields, correlationId } = toIntakeUiError(result) ?? { kind: "retry" as const };
  if (kind === "signed-out" || kind === "unavailable") return { kind: "session" };
  if (kind === "validation" && fields?.includes("toldOn")) return { kind: "day" };
  // The evidence that named the landlord can be cancelled meanwhile; the same answer says that the lead is gone.
  if (kind === "not-found" && everything) return { kind: "message", message: message("withdrawal.failed.evidenceGone", correlationId) };
  return { kind: "message", message: message(WORDS[kind] ?? (`errors.${kind}` as IntakeKey), correlationId) };
}

function message(key: IntakeKey, correlationId: string | undefined): IntakeMessage {
  return correlationId === undefined ? { key } : { key, correlationId };
}
