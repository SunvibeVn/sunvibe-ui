import type { LandlordWithdrawalInput, WithdrawalChannel, WithdrawalInformant } from "../types";

import type { WithdrawalOffer } from "./landlord-withdrawal-model";

// What staff write when a landlord withdraws (property-create paper owner 4.7, 7.1, BR-30). It has no free text, and the
// server stays the authority on the day.

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The earliest day the server stores. */
const EARLIEST = "1900-01-01";

export type WithdrawalValues = {
  /**
   * Every property of the landlord: the id of the evidence that named them when it was chosen. Null for this property alone,
   * which it also is until somebody chooses.
   */
  everything?: string | null;
  /** `yyyy-MM-dd`, Vietnam. */
  toldOn: string;
  channel: WithdrawalChannel | "";
  informant: WithdrawalInformant | "";
};
export type WithdrawalProblem = "required" | "tooLate" | "invalid";
export type WithdrawalProblems = Partial<Record<"toldOn" | "channel" | "informant", WithdrawalProblem>>;

/** A form nobody has touched; `today` is the day in Vietnam. */
export function newWithdrawal(today: string): WithdrawalValues {
  return { toldOn: today, channel: "", informant: "" };
}

function dayProblem(value: string, today: string): WithdrawalProblem | undefined {
  if (value === "") return "required";
  // A date field takes years of up to six digits, which no longer compare as text.
  if (!DAY.test(value) || value > today) return "tooLate";
  return value < EARLIEST ? "invalid" : undefined;
}

/** `{}` when the withdrawal can be sent. */
export function withdrawalProblems(values: WithdrawalValues, today: string): WithdrawalProblems {
  const toldOn = dayProblem(values.toldOn, today);
  return {
    ...(toldOn === undefined ? {} : { toldOn }),
    ...(values.channel === "" ? { channel: "required" } : {}),
    ...(values.informant === "" ? { informant: "required" } : {}),
  };
}

/** "Everything" was chosen, whether or not it still stands. */
const choseEverything = ({ everything }: WithdrawalValues): boolean => typeof everything === "string";

/**
 * After "everything" was chosen, a newer read no longer offers it, or offers it for other evidence, which can name another
 * landlord. Nothing is sent until the person chooses again: it would be another stop, and nobody can take one back.
 */
export function everythingGone(values: WithdrawalValues, offer: WithdrawalOffer): boolean {
  return choseEverything(values) && offer.everything?.proofId !== values.everything;
}

/** What the next press stops beside this property; null for this property alone, and for a choice that no longer stands. */
export function chosenTarget(values: WithdrawalValues, offer: WithdrawalOffer): WithdrawalOffer["everything"] {
  if (everythingGone(values, offer)) return null;
  return choseEverything(values) || !offer.property ? offer.everything : null;
}

/**
 * The body of checked values; null when what was chosen is no longer offered. The record's fields are refused for one
 * property, so they are left out there.
 */
export function withdrawalBody(values: WithdrawalValues, offer: WithdrawalOffer): LandlordWithdrawalInput | null {
  if (everythingGone(values, offer)) return null;
  const said = {
    toldOn: values.toldOn,
    channel: values.channel as WithdrawalChannel,
    informant: values.informant as WithdrawalInformant,
    expectedVersion: offer.version,
  };
  const target = chosenTarget(values, offer);
  if (target === null) return { scope: "PROPERTY", ...said };
  return { scope: "LANDLORD", ...said, proofId: target.proofId, landlordVersion: target.landlordVersion, affectedProperties: target.homes };
}
