import { type OwnerLeadsTranslate, propertyTypeLabelKey } from "@/features/lead-shared";

import type { ChecklistInput } from "../../types";
import type { RentalScope } from "./group-input";

type PropertyType = NonNullable<ChecklistInput["identification"]["propertyType"]["value"]>;

/** The only scope the inventory intake takes for each type; null when it takes both. */
const ONLY_SCOPE: Record<PropertyType, RentalScope | null> = {
  HOUSE: "WHOLE",
  VILLA: "WHOLE",
  APARTMENT: "WHOLE",
  CONDOTEL: "WHOLE",
  WHOLE_BUILDING: "PARTS",
  HOMESTAY: null,
};

/**
 * What the survey says early about a pair of G1 answers that the inventory intake refuses after a pass, with
 * TYPE_SCOPE_MISMATCH (SV-116; property-create US-4 AC-1, intake D5-13). The table is the server's `AssetLayoutRule`, and
 * the server decides: this only warns, and holds back no save, submit or decision. A type recorded as not applicable is
 * refused too. Null while either answer is open (a type not checked is a gap the readiness lists) and for a type this
 * page does not know.
 */
export function typeScopeWarning(
  type: { state?: string; value?: string | null } | null | undefined,
  scope: RentalScope | null | undefined,
  t: OwnerLeadsTranslate,
): string | null {
  if (!scope) return null;
  if (type?.state === "NOT_APPLICABLE") return t("checklist.identification.typeMissing");
  const label = propertyTypeLabelKey(type?.value);
  if (type?.state !== "VALUE" || label === null) return null;
  const only = ONLY_SCOPE[type.value as PropertyType];
  if (only === null || only === scope) return null;
  return t(only === "WHOLE" ? "checklist.identification.typeOnlyWhole" : "checklist.identification.typeOnlyParts", { type: t(label) });
}
