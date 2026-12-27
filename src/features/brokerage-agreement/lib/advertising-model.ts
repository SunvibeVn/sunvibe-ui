import type { BrokerageAgreementAdvertising } from "../types";

import { advertisingReasonText } from "./advertising-text";
import { calendarDateText } from "./date-text";
import type { Phrase } from "./version-terms-model";

/**
 * What the advertising panel shows (brokerage-agreement US-4 AC-1, S6-D7): may Sunvibe advertise the unit now, until the
 * end of which date and with which public photos; or, when not, one line per group that stops it.
 */
export type AdvertisingModel = { allowed: true; line: Phrase; photos: Phrase } | { allowed: false; lines: Phrase[] };

const present = (value: string | null | undefined): value is string => typeof value === "string" && value.trim() !== "";

/**
 * The photo line, interior first (brokerage-agreement BR-9, BR-12, S9b-D4): both items, one of them, or none. Each item is
 * answered on its own: after the owner withdrew the interior photos, the exterior ones may still be allowed.
 */
function photoLine(answer: BrokerageAgreementAdvertising): Phrase {
  const interior = answer.photoConsent?.interior === true;
  const exterior = answer.photoConsent?.exterior === true;
  if (interior && exterior) return { key: "advertising.photos.interiorAndExterior" };
  if (interior) return { key: "advertising.photos.interior" };
  if (exterior) return { key: "advertising.photos.exterior" };
  return { key: "advertising.photos.none" };
}

/**
 * Turns the detail's advertising answer into the panel's model (brokerage-agreement S6-D7, S6-D8). Only an answer whose
 * `allowed` is true reads as allowed; an absent `allowed` is false, and an answer that is not allowed and names no group
 * reads "Another reason stops it.", so nothing absent ever reads as allowed. The groups keep the answer's order. The
 * agreement's `state`, when given, chooses the ENDED line (E05-S8, S8-D16); not given, the line is today's.
 */
export function advertisingModel(answer: BrokerageAgreementAdvertising, state?: string | null): AdvertisingModel {
  if (answer.allowed === true) {
    return {
      allowed: true,
      line: present(answer.endDate)
        ? { key: "advertising.allowed", values: { date: calendarDateText(answer.endDate) } }
        : { key: "advertising.allowedNoEnd" },
      photos: photoLine(answer),
    };
  }
  const lines = (answer.reasonGroups ?? []).map((group) => advertisingReasonText(group, answer, state));
  return { allowed: false, lines: lines.length === 0 ? [{ key: "eligibility.reasons.OTHER" }] : lines };
}
