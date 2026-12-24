import type { ChecklistStaffMember, ChecklistUnitMeta } from "../../types";
import { sameUnit } from "./unit-equality";

// Who heard the owner (survey-checklist BR-21, BR-25, A-25): the receiver is picked from the lead's staff only, with
// "Me" as one option and nothing preselected; "How it reached you" is asked when someone else heard it. When its box
// is open and what stands in it: W16-45 with the amendment of 2026-12-24.

export type ReceiverOption = { userId: string; me: boolean; name: string | null };

/** "Me" first, then the rest of `leadStaff` in its order; the control starts with no choice (W16-45). */
export function receiverOptions(leadStaff: readonly ChecklistStaffMember[], viewerUserId: string): ReceiverOption[] {
  const me = leadStaff.find((member) => member.userId === viewerUserId);
  const others = leadStaff
    .filter((member) => member.userId && member.userId !== viewerUserId)
    .map((member) => ({ userId: member.userId as string, me: false, name: member.name ?? null }));
  return [{ userId: viewerUserId, me: true, name: me?.name ?? null }, ...others];
}

/** The name of a receiver: from the lead's staff, else as the stored risk names them (they may have left the staff). */
export function receiverNames(
  leadStaff: readonly ChecklistStaffMember[],
  metas: Iterable<ChecklistUnitMeta>,
  risks: readonly { receivedByUserId?: string | null; receivedByName?: string | null }[],
): (userId: string | null) => string | null {
  const names = new Map<string | null, string>();
  for (const { receivedByUserId, receivedByName } of risks) if (receivedByName) names.set(receivedByUserId ?? null, receivedByName);
  for (const { lastSource, observedByUserId, observedByName } of metas) {
    if (lastSource === "OWNER_STATED" && observedByName) names.set(observedByUserId ?? null, observedByName);
  }
  for (const member of leadStaff) if (member.name) names.set(member.userId ?? null, member.name);
  return (userId) => (userId === null ? null : (names.get(userId) ?? null));
}

type Statement = {
  source?: string | null;
  status?: string;
  receivedByUserId?: string | null;
  relayBasis?: string | null;
};

const isReport = (unit: unknown) => (unit as Statement | null | undefined)?.status === "OWNER_REPORTED_FIXED";

/** The facts of an owner's fix report. The risk's description, severity, space and link are not the owner's words. */
const REPORT_FACTS = ["status", "ownerReportedOn", "receivedByUserId", "statusNote"];

/** The unit's owner statement or owner fix report without its relay basis, or null when it holds neither. */
function statementOf(unit: unknown): Record<string, unknown> | null {
  if (unit === null || typeof unit !== "object") return null;
  const value = unit as Statement & Record<string, unknown>;
  if (isReport(value)) return Object.fromEntries(REPORT_FACTS.map((fact) => [fact, value[fact] ?? null]));
  if (value.source !== "OWNER_STATED") return null;
  const rest = { ...value };
  delete rest.relayBasis;
  return rest;
}

/** True when both hold the same owner statement or fix report, whatever they say about how it reached the person. */
export function sameStatement(a: unknown, b: unknown): boolean {
  const [one, other] = [statementOf(a), statementOf(b)];
  return one !== null && other !== null && sameUnit(one, other);
}

/** "How it reached you" of a unit; null for none. */
export const relayOf = (unit: unknown): string | null => (unit as Statement | null | undefined)?.relayBasis ?? null;

/** True when `unit` says what the stored statement or fix report says, and how it reached the person, too. */
export const statedAsStored = (stored: unknown, unit: unknown): boolean =>
  sameStatement(stored, unit) && sameUnit(relayOf(stored), relayOf(unit));

/** True when the stored unit names `userId` as the one who entered it; what a tab remembers never counts. */
export const enteredBy = (meta: ChecklistUnitMeta | null | undefined, userId: string | null): boolean =>
  userId !== null && meta?.enteredByUserId === userId;

/**
 * True when "How it reached you" is open: the user creates or changes an owner statement or fix report that names
 * someone else as the receiver (A-18), or goes on with the text of one that is `mine` (they entered the stored one).
 * Another person's unchanged one is a line and asks nothing (W16-45).
 */
export function needsRelayBasis(stored: unknown, next: unknown, viewerUserId: string, mine = false): boolean {
  if (statementOf(next) === null) return false;
  const receiver = (next as Statement).receivedByUserId;
  if (!receiver || receiver === viewerUserId) return false;
  return !sameStatement(stored, next) || (mine && Boolean(relayOf(stored)?.trim()));
}

/**
 * A created or changed owner statement or fix report heard by the viewer keeps no relay basis (A-18: null when the
 * receiver is the caller). One put back to the stored statement gets its relay basis back, whoever heard it, and is the
 * stored unit when nothing else of it changed. Only a text typed in the open box of a statement that is `mine` stays;
 * null is a box that nobody typed in, "" one that the person emptied.
 */
export function withRelayRule<U>(next: U, stored: unknown, viewerUserId: string, mine = false): U {
  if (statementOf(next) === null) return next;
  if (sameStatement(stored, next)) {
    const typed = relayOf(next) !== null && needsRelayBasis(stored, next, viewerUserId, mine);
    const unit = typed ? next : { ...next, relayBasis: relayOf(stored) };
    return sameUnit(stored, unit) ? (stored as U) : unit;
  }
  const { receivedByUserId, relayBasis } = next as Statement;
  return receivedByUserId === viewerUserId && relayBasis ? { ...next, relayBasis: null } : next;
}

/** What a person typed at "How it reached you" for a statement that is put back to `stored` for now. */
export type TypedRelay = { stored: unknown; relayBasis: string };

/** What `settleRelay` needs to know beside the units themselves. */
type RelaySituation = {
  /** The unit on screen. */
  current: unknown;
  /** The user entered the stored unit themselves. */
  mine: boolean;
  /** A save without an answer yet carries another statement, or another text of it, in place of the stored one. */
  inFlight: boolean;
  /** The draft was typed on an older version, and the person has not chosen in the compare view yet. */
  inConflict: boolean;
};

/**
 * `withRelayRule` for one edit after another. Only the first change of the stored statement empties the box, unless it
 * is `mine` or the person has typed in it. A risk names who last changed anything of it, so the box of its report is
 * emptied for everyone. An edit can pass through the stored value on its way (36 to 3 to 35): the box closes there and
 * opens again with what the person typed. `typed` is kept by the panel only, never in the draft: what is not on screen
 * is not sent.
 */
export function settleRelay<U>(
  next: U,
  stored: unknown,
  viewerUserId: string,
  typed: TypedRelay | undefined,
  { current, mine, inFlight, inConflict }: RelaySituation,
): { unit: U; typed: TypedRelay | undefined } {
  const unit = withRelayRule(next, stored, viewerUserId, mine);
  const before = typed !== undefined && sameUnit(typed.stored, stored) ? typed : undefined;
  const wasStored = sameStatement(stored, current);
  if (sameStatement(stored, unit)) {
    const text = relayOf(next);
    const closed = !needsRelayBasis(stored, unit, viewerUserId, mine);
    // Someone else stored the same statement meanwhile: the text waits for the choice in the compare view.
    if (inConflict && closed && text?.trim() && !sameUnit(text, relayOf(stored))) return { unit: next, typed: before };
    const closes = closed && !wasStored && statementOf(current) !== null && text !== null;
    // On the answer of that save this is a change of what it stored: it must not bring the words of someone else along.
    // Those of a risk that names the user may be someone else's too, unless they typed them.
    const bare = inFlight && (mine ? isReport(unit) && text === null : relayOf(unit) === relayOf(stored));
    return { unit: bare ? { ...unit, relayBasis: null } : unit, typed: closes ? { stored, relayBasis: text } : before };
  }
  const opens = statementOf(stored) !== null && statementOf(unit) !== null && (wasStored || statementOf(current) === null);
  const nobodyTyped = relayOf(unit) === null || relayOf(unit) === relayOf(stored);
  if (!opens || !nobodyTyped || (unit as Statement).receivedByUserId === viewerUserId) return { unit, typed: undefined };
  const ownText = wasStored && mine && !isReport(unit) ? relayOf(stored) : null;
  return { unit: { ...unit, relayBasis: before?.relayBasis ?? ownText }, typed: undefined };
}
