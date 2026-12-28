import { photoConsentWithdrawalSchema } from "../schemas/photo-consent-withdrawal.schema";
import type { BrokerageAgreementPhotoConsentWithdrawalRequest, PhotoConsentWithdrawalType, WithdrawalChannel } from "../types";

import type { EligibilityKey } from "./reason-text";
import { noteAsSent, serverFieldErrors } from "./suspension-form";

/**
 * The photo withdrawal form without JSX (brokerage-agreement US-7 AC-1, S9b-D13): what the owner withdraws, the date they
 * said it, how, and who reported it. The date, the channel and the source are private (BR-17): they live in the form and
 * the one request only.
 */
export type PhotoConsentWithdrawalValues = {
  type: PhotoConsentWithdrawalType | "";
  reportedOn: string;
  channel: WithdrawalChannel | "";
  source: string;
};

export type PhotoConsentWithdrawalField = keyof PhotoConsentWithdrawalValues;

/** The dialog's first values: nothing chosen, the date at `today`, the calendar date in Vietnam. */
export const initialPhotoConsentWithdrawal = (today: string): PhotoConsentWithdrawalValues => ({
  type: "",
  reportedOn: today,
  channel: "",
  source: "",
});

const FIELD_TEXT: Record<PhotoConsentWithdrawalField, EligibilityKey> = {
  type: "photoConsent.fieldErrors.type",
  reportedOn: "stop.fieldErrors.reportedOn",
  channel: "stop.fieldErrors.channel",
  source: "photoConsent.fieldErrors.source",
};

/** The browser's checks, by the rules of the schema: one text for each field that fails. */
export function photoConsentWithdrawalErrors(
  values: PhotoConsentWithdrawalValues,
  today: string,
): Partial<Record<PhotoConsentWithdrawalField, EligibilityKey>> {
  const result = photoConsentWithdrawalSchema(today).safeParse(values);
  const errors: Partial<Record<PhotoConsentWithdrawalField, EligibilityKey>> = {};
  for (const issue of result.error?.issues ?? []) {
    const field = issue.path[0] as PhotoConsentWithdrawalField;
    errors[field] = FIELD_TEXT[field];
  }
  return errors;
}

/** The one request of a record, built after the checks pass; the source goes as `noteAsSent` gives it (SV-326). */
export function photoConsentWithdrawalBody(
  values: PhotoConsentWithdrawalValues & { type: PhotoConsentWithdrawalType; channel: WithdrawalChannel },
): BrokerageAgreementPhotoConsentWithdrawalRequest {
  const { type, reportedOn, channel, source } = values;
  return { type, reportedOn, channel, source: noteAsSent(source) };
}

/** A source the browser already bounded is refused for its characters. */
const SERVER_TEXT: Record<PhotoConsentWithdrawalField, EligibilityKey> = { ...FIELD_TEXT, source: "stop.fieldErrors.badText" };

/** The fields of a server 400, as the form shows them (by field, never by message). */
export const photoConsentWithdrawalServerErrors = (fields: readonly string[]) => serverFieldErrors(fields, SERVER_TEXT);
