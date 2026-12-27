import type { PhotoConsentWithdrawalType } from "../types";

import type { EligibilityKey } from "./reason-text";

/**
 * What the owner withdrew, inside a record's line ("Interior and common areas withdrawn …"), and as a choice of the
 * dialog. `Record` over the generated union: a type without a text fails `npm run typecheck` (brokerage-agreement US-7).
 */
const TYPE_TEXT: Record<PhotoConsentWithdrawalType, readonly [EligibilityKey, EligibilityKey]> = {
  INTERIOR: ["photoConsent.scope.INTERIOR", "photoConsent.dialog.typeOption.INTERIOR"],
  EXTERIOR: ["photoConsent.scope.EXTERIOR", "photoConsent.dialog.typeOption.EXTERIOR"],
  BOTH: ["photoConsent.scope.BOTH", "photoConsent.dialog.typeOption.BOTH"],
};

/** The choices of the dialog, in the contract's order. */
export const PHOTO_CONSENT_WITHDRAWAL_TYPES = Object.keys(TYPE_TEXT) as PhotoConsentWithdrawalType[];

/** What a record withdrew, in its line; a code this UI does not know reads "Some photos", never dropped. */
export function photoConsentScopeText(code: string | null | undefined): EligibilityKey {
  return typeof code === "string" && Object.hasOwn(TYPE_TEXT, code)
    ? TYPE_TEXT[code as PhotoConsentWithdrawalType][0]
    : "photoConsent.scope.OTHER";
}

/** What the owner withdraws, as a choice of the dialog. */
export function photoConsentTypeChoiceText(code: PhotoConsentWithdrawalType): EligibilityKey {
  return TYPE_TEXT[code][1];
}
