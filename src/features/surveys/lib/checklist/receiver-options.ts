import type { ChecklistStaffMember } from "../../types";
import { sameUnit } from "./unit-equality";

// Who heard the owner (survey-checklist BR-21, BR-25, A-25): the receiver is picked from the lead's staff only, with
// "Me" as one option and nothing preselected; "How it reached you" is asked when someone else heard it.

export type ReceiverOption = { userId: string; me: boolean; name: string | null };

/** "Me" first, then the rest of `leadStaff` in its order; the control starts with no choice (W16-45). */
export function receiverOptions(leadStaff: readonly ChecklistStaffMember[], viewerUserId: string): ReceiverOption[] {
  const me = leadStaff.find((member) => member.userId === viewerUserId);
  const others = leadStaff
    .filter((member) => member.userId && member.userId !== viewerUserId)
    .map((member) => ({ userId: member.userId as string, me: false, name: member.name ?? null }));
  return [{ userId: viewerUserId, me: true, name: me?.name ?? null }, ...others];
}

type Statement = {
  source?: string | null;
  status?: string;
  receivedByUserId?: string | null;
  relayBasis?: string | null;
};

/** The unit's owner statement or owner fix report without its relay basis, or null when it holds neither. */
function statementOf(unit: unknown): Record<string, unknown> | null {
  if (unit === null || typeof unit !== "object") return null;
  const value = unit as Statement & Record<string, unknown>;
  const owner = value.source === "OWNER_STATED" || value.status === "OWNER_REPORTED_FIXED";
  if (!owner) return null;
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

/**
 * True exactly when the user creates or changes an owner statement or fix report that names someone else as the
 * receiver (A-18, W16-45); an unchanged unit keeps its stored line and asks nothing.
 */
export function needsRelayBasis(stored: unknown, next: unknown, viewerUserId: string): boolean {
  if (statementOf(next) === null) return false;
  const receiver = (next as Statement).receivedByUserId;
  if (!receiver || receiver === viewerUserId) return false;
  return !sameStatement(stored, next);
}

/**
 * A created or changed owner statement or fix report heard by the viewer keeps no relay basis (A-18: null when the
 * receiver is the caller). One put back to the stored statement is no edit, whoever heard it: the stored unit comes
 * back with its relay basis. A changed one that someone else heard keeps what was typed.
 */
export function withRelayRule<U>(next: U, stored: unknown, viewerUserId: string): U {
  if (statementOf(next) === null) return next;
  const unit = next as Statement;
  const storedRelay = statementOf(stored) === null ? undefined : ((stored as Statement).relayBasis ?? null);
  if (storedRelay !== undefined && sameUnit(stored, { ...unit, relayBasis: storedRelay })) return stored as U;
  if (unit.receivedByUserId !== viewerUserId || !unit.relayBasis) return next;
  return { ...unit, relayBasis: null } as U;
}

/** What a person typed at "How it reached you" for a statement that is put back to `stored` for now. */
export type TypedRelay = { stored: unknown; relayBasis: string | null };

/**
 * `withRelayRule` for one edit after another. An edit can pass through the stored value on its way (36 to 3 to 35):
 * the box closes there and opens again with what the person typed, not with the text of who entered the stored one.
 * `typed` is kept by the panel only, never in the draft: what is not on screen is not sent.
 */
export function settleRelay<U>(
  next: U,
  stored: unknown,
  viewerUserId: string,
  typed: TypedRelay | undefined,
): { unit: U; typed: TypedRelay | undefined } {
  const unit = withRelayRule(next, stored, viewerUserId);
  const before = typed !== undefined && sameUnit(typed.stored, stored) ? typed : undefined;
  if (statementOf(stored) !== null && unit === stored) {
    const heardByOther = (next as Statement).receivedByUserId !== viewerUserId;
    const changed = heardByOther && relayOf(next) !== relayOf(stored);
    return { unit, typed: changed ? { stored, relayBasis: relayOf(next) } : before };
  }
  if (before !== undefined && needsRelayBasis(stored, unit, viewerUserId) && relayOf(unit) === relayOf(stored)) {
    return { unit: { ...unit, relayBasis: before.relayBasis }, typed: undefined };
  }
  return { unit, typed: undefined };
}
