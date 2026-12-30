import type { IntakeLandlord, LandlordCheckLeft, LandlordContactInput, LandlordReleaseInput } from "../types";

import { cleanText } from "./intake-text";
import type { IntakeViewer } from "./intake-viewer";
import { type EvidenceProblem, nameProblem, phoneDigits, phoneProblem } from "./landlord-evidence-form";

// A landlord's name and number as a manager changes them (property-create paper owner 4.6, BR-29, E-18, E-29). The server
// stays the authority: it alone knows whose number a new one is.

/** What was typed. A field nobody touched is absent and follows the record, also when that is read again. */
export type ContactValues = { fullName?: string; phone?: string };
export type ContactProblems = Partial<Record<keyof ContactValues, EvidenceProblem>>;

/** The contact once everything that waits was checked: what stands in the fields until somebody types. */
export function shownContact({ fullName, phone, managed }: IntakeLandlord): Required<ContactValues> {
  return { fullName: managed?.pendingName ?? fullName ?? "", phone: managed?.pendingPhone ?? phone ?? "" };
}

/** What differs from the shown contact; null leaves a value, and one that waits, as they are. */
function changesOf(values: ContactValues, landlord: IntakeLandlord): Record<keyof ContactValues, string | null> {
  const shown = shownContact(landlord);
  const { fullName = shown.fullName, phone = shown.phone } = values;
  return {
    fullName: cleanText(fullName) === cleanText(shown.fullName) ? null : cleanText(fullName),
    phone: phoneDigits(phone) === phoneDigits(shown.phone) ? null : phone.trim(),
  };
}

export function contactDiffers(values: ContactValues, landlord: IntakeLandlord): boolean {
  const { fullName, phone } = changesOf(values, landlord);
  return fullName !== null || phone !== null;
}

/** `{}` when what differs can be sent. */
export function contactProblems(values: ContactValues, landlord: IntakeLandlord): ContactProblems {
  const { fullName, phone } = changesOf(values, landlord);
  const name = fullName === null ? null : nameProblem(fullName);
  const number = phone === null ? null : phoneProblem(phone);
  return { ...(name === null ? {} : { fullName: name }), ...(number === null ? {} : { phone: number }) };
}

/** The record as it was on screen: the server refuses the command when one of these moved. */
function shownRecord({ managed }: IntakeLandlord, deadEndConfirmed: boolean) {
  return {
    proofId: managed?.proofId ?? "",
    landlordVersion: managed?.landlordVersion ?? 0,
    affectedProperties: managed?.affectedProperties ?? 0,
    deadEndConfirmed,
  };
}

export function contactBody(values: ContactValues, landlord: IntakeLandlord, deadEndConfirmed: boolean): LandlordContactInput {
  return { ...shownRecord(landlord, deadEndConfirmed), ...changesOf(values, landlord) };
}

export function releaseBody(basis: string, landlord: IntakeLandlord, deadEndConfirmed: boolean): LandlordReleaseInput {
  return { ...shownRecord(landlord, deadEndConfirmed), basis: cleanText(basis) };
}

/** Why the check after the command could not be made by phone, or by nobody at all; the worse of the two. Null: it can. */
export function deadEndOf({ checkersLeft, leadNumbersLeft }: LandlordCheckLeft): "checkers" | "numbers" | null {
  if (!checkersLeft) return "checkers";
  return leadNumbersLeft ? null : "numbers";
}

/**
 * Whether this viewer gets the contact of the landlord on this lead: the lead's withdrawals name a landlord's record, and the
 * viewer checks paper and does not work the lead. The row is not asked: one that reads as an account's can still speak for a
 * record, from evidence of an earlier row or with the paper path off (4.6, 4.8).
 */
export const showsLandlordContact = (namesLandlord: boolean, viewer: IntakeViewer): boolean => namesLandlord && viewer.checker === true;

/** The evidence that names each other landlord of the lead, the last accepted first. */
export const otherLandlords = ({ managed }: IntakeLandlord): string[] =>
  (managed?.otherLandlords ?? []).flatMap(({ proofId }) => (proofId === undefined ? [] : [proofId]));
