"use client";

import { useFormDraft } from "@/features/lead-shared/client";

import type { Place } from "../../lib/survey/appointment-view";
import { type BookingForm, bookingDefaults, placeTag, standingBooking } from "../../lib/survey/booking-form";

/**
 * The booking as typed, kept in the tab's drafts, with the "Owner confirmed" tick as it stands for the lead's place now.
 * `confirmAgain`: a later read gave another place, so the tick was taken off and the dialog says why.
 */
export function useBookingDraft(userId: string, leadId: string, leadPlace: Place) {
  const defaults = { ...bookingDefaults(leadPlace), confirmedPlace: "" };
  const [draft, setDraft, clearDraft] = useFormDraft({ userId, leadId, form: "surveyBook" }, defaults);
  const form: BookingForm = standingBooking(draft, leadPlace);
  return {
    form,
    confirmAgain: draft.ownerConfirmed && !form.ownerConfirmed,
    set: (change: Partial<BookingForm>) =>
      setDraft({ ...draft, ...change, ...(change.ownerConfirmed === undefined ? {} : { confirmedPlace: placeTag(leadPlace) }) }),
    clear: () => clearDraft(draft),
  };
}
