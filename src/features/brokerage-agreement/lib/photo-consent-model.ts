import type { BrokerageAgreementDetail, BrokerageAgreementPhotoConsentWithdrawal } from "../types";

import { calendarDateText, vietnamTimeText } from "./date-text";
import { photoConsentScopeText } from "./photo-consent-text";
import { channelText } from "./stop-text";
import type { Phrase } from "./version-terms-model";

/** One recorded withdrawal and its source, null when the answer holds none. Private values (BR-17). */
export type PhotoConsentLine = { phrase: Phrase; source: string | null };

/**
 * "Photo permission" on the staff page (brokerage-agreement US-7, spec section 6): its records, newest first as the
 * server orders them, whether older ones are not shown, and whether the viewer may record one now (a hint, the server
 * decides).
 */
export type PhotoConsentModel = { lines: PhotoConsentLine[]; more: boolean; mayRecord: boolean };

const present = (value: string | null | undefined): value is string => typeof value === "string" && value.trim() !== "";

/**
 * The line of one record; a type or a channel this UI does not know reads its general text. The contract always sends
 * the date and the time: a record without one of them is not shown, since its line would hold an empty value.
 */
function recordLine(record: BrokerageAgreementPhotoConsentWithdrawal): PhotoConsentLine | null {
  const { reportedOn, recordedAt } = record;
  if (!present(reportedOn) || !present(recordedAt)) return null;
  return photoConsentLine({ ...record, reportedOn }, vietnamTimeText(recordedAt));
}

/** The line of a withdrawal with its recording time as text: a record of the answer, or one a form has sent. */
export function photoConsentLine(
  record: Pick<BrokerageAgreementPhotoConsentWithdrawal, "type" | "channel" | "source"> & { reportedOn: string },
  recordedAt: string,
): PhotoConsentLine {
  const { type, reportedOn, channel, source } = record;
  return {
    phrase: {
      key: "photoConsent.item",
      values: {
        scope: { key: photoConsentScopeText(type) },
        channel: { key: channelText(channel) },
        date: calendarDateText(reportedOn),
        recordedAt,
      },
    },
    source: present(source) ? source : null,
  };
}

/**
 * Turns the detail into the section's model, or undefined when the answer holds no record and the viewer may record
 * none, so the page shows no section. An absent list reads as none, an absent flag as false. The records stay after the
 * agreement ended, without the hint.
 */
export function photoConsentModel(detail: BrokerageAgreementDetail): PhotoConsentModel | undefined {
  const records = detail.photoConsentWithdrawals ?? [];
  const mayRecord = detail.viewerMayRecordPhotoConsentWithdrawal === true;
  if (records.length === 0 && !mayRecord) return undefined;
  return {
    lines: records.map(recordLine).filter((line): line is PhotoConsentLine => line !== null),
    more: detail.morePhotoConsentWithdrawals === true,
    mayRecord,
  };
}
