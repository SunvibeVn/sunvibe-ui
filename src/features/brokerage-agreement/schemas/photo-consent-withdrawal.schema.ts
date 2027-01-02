import { z } from "zod";

import { PHOTO_CONSENT_WITHDRAWAL_TYPES } from "../lib/photo-consent-text";
import { WITHDRAWAL_CHANNELS } from "../lib/stop-text";
import { withinStopTextBound } from "../lib/suspension-form";
import { EARLIEST_REPORTED_ON } from "../lib/termination-form";

/**
 * The record of a photo withdrawal as the server checks it (brokerage-agreement US-7 AC-1, BR-9, spec section 4.1), given
 * `today`, the calendar date in Vietnam: what the owner withdraws, a real date from 2000-01-01 to today, how the owner said
 * it, and a source that is not blank and at most 500 characters as its body sends it. An issue names its field; the form
 * turns the field into a text. The character rule of the source is the server's: its 400 names the field.
 */
export const photoConsentWithdrawalSchema = (today: string) =>
  z.object({
    type: z.enum(PHOTO_CONSENT_WITHDRAWAL_TYPES),
    // `z.iso.date()` takes real calendar dates only, so the string order is the date order.
    reportedOn: z.iso.date().refine((date) => date >= EARLIEST_REPORTED_ON && date <= today),
    channel: z.enum(WITHDRAWAL_CHANNELS),
    // zod `.max()` counts code points; the server counts UTF-16 units, as `withinStopTextBound` does.
    source: z.string().refine((source) => source.trim() !== "" && withinStopTextBound(source)),
  });
