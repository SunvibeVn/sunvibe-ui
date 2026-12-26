import { containsSeparatedPhoneNumber } from "@/lib/text/phone-in-text";

import type { IntakeBlock, IntakeTargetInput, InventorySearchItem, InventorySearchQuery, InventorySearchUnit } from "../types";

import { targetModes } from "./intake-steps";
import { cleanText, QUERY_MAX, type TextProblem, textProblem } from "./intake-text";

// The target step (property-create intake 4.7, 4.8): a new property, or a link to one the owner holds, each selected
// space mapped one to one to a unit of it. The server checks every link again.

export type TargetForm = {
  mode: "" | "CREATE" | "LINK";
  /** The part whose unit takes the property code; PARTS only. */
  canonicalSpaceId: string;
  propertyId: string;
  propertyCode: string;
  units: readonly InventorySearchUnit[];
  /** The code the block bound the link to when the property was picked (`boundCode`). */
  pickedFor: string;
  /** Space id -> unit id. */
  mappings: Readonly<Record<string, string>>;
};

export type TargetProblems = {
  mode?: "required";
  canonical?: "required";
  property?: "required";
  mappings?: "required" | "overlap";
};

/** The code of the property this intake must link to; "" when any of the owner's will do. */
export const boundCode = (block: IntakeBlock): string => block.forcedPropertyCode ?? block.earlierResult?.propertyCode ?? "";

export function initialTarget(block: IntakeBlock): TargetForm {
  const modes = targetModes(block);
  const stored = block.target?.mode;
  const mode = modes.length === 1 ? modes[0] : (stored ?? "");
  return { mode, canonicalSpaceId: block.target?.canonicalSpaceId ?? "", propertyId: "", propertyCode: "", units: [], pickedFor: "", mappings: {} };
}

/** A new property to link to: its units and nothing of the last one's mappings. */
export function pickProperty(form: TargetForm, item: InventorySearchItem): TargetForm {
  return {
    ...form,
    propertyId: item.propertyId ?? "",
    propertyCode: item.propertyCode ?? "",
    units: item.units ?? [],
    mappings: {},
  };
}

/**
 * The form as it stands for the block read last. Only the link may be left: the form then shows and sends that, not the
 * choice that is gone. A property picked before the block was bound to another code goes with its mappings, as the server
 * refuses it (SV-485).
 */
export function standingTarget(typed: TargetForm, block: IntakeBlock): TargetForm {
  const modes = targetModes(block);
  const form = modes.length > 1 ? typed : { ...typed, mode: modes[0] };
  const bound = boundCode(block);
  if (form.propertyId === "" || form.pickedFor === bound || form.propertyCode === bound) return form;
  return { ...form, propertyId: "", propertyCode: "", units: [], mappings: {} };
}

const selectedSpaces = (block: IntakeBlock): readonly string[] => block.selection?.spaceIds ?? [];

/** What is missing before the target can be sent; `{}` when it can. */
export function targetProblems(form: TargetForm, block: IntakeBlock): TargetProblems {
  if (form.mode === "") return { mode: "required" };
  const selected = selectedSpaces(block);
  if (form.mode === "CREATE") {
    const needsMain = block.source?.rentalScope === "PARTS";
    return needsMain && !selected.includes(form.canonicalSpaceId) ? { canonical: "required" } : {};
  }
  if (form.propertyId === "") return { property: "required" };
  const units = selected.map((spaceId) => form.mappings[spaceId] ?? "");
  if (units.some((unitId) => unitId === "")) return { mappings: "required" };
  return new Set(units).size === units.length ? {} : { mappings: "overlap" };
}

/** The body of a checked form: `canonicalSpaceId` only with CREATE, `propertyId` only with LINK. */
export function targetBody(form: TargetForm, block: IntakeBlock): IntakeTargetInput {
  const expectedVersion = block.version ?? undefined;
  if (form.mode === "LINK") {
    const mappings = selectedSpaces(block).map((spaceId) => ({ spaceId, unitId: form.mappings[spaceId] ?? "" }));
    return { mode: "LINK", propertyId: form.propertyId, mappings, expectedVersion };
  }
  const main = block.source?.rentalScope === "PARTS" ? { canonicalSpaceId: form.canonicalSpaceId } : {};
  return { mode: "CREATE", ...main, expectedVersion };
}

/** The text goes into a query string: a phone number must not reach a URL, even to be refused there. */
export function searchProblem(input: { propertyCode: string; q: string }): TextProblem | null {
  const inAddress = (text: string) => (containsSeparatedPhoneNumber(text) ? "phone" : null);
  const code = input.propertyCode.trim();
  if (code !== "") return inAddress(code);
  return cleanText(input.q) === "" ? null : (textProblem(input.q, QUERY_MAX) ?? inAddress(input.q));
}

/**
 * The search of the owner's properties (spec 4.7): a code, else text over all their properties, so an older one with no
 * ward code is found, else the lead's ward. Null with nothing to search by.
 */
export function searchQuery(
  input: { propertyCode: string; q: string; page: number },
  wardCode: string | null,
): InventorySearchQuery | null {
  const propertyCode = input.propertyCode.trim();
  if (propertyCode !== "") return { propertyCode };
  const q = cleanText(input.q);
  if (q !== "") return { q, page: input.page };
  return wardCode === null ? null : { wardCode, page: input.page };
}
