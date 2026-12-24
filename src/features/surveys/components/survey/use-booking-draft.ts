"use client";

import { useFormDraft } from "@/features/lead-shared/client";

import type { Place } from "../../lib/survey/appointment-view";
import { type BookingForm, bookingDefaults, standingBooking } from "../../lib/survey/booking-form";

/**
 * The booking as typed, kept in the tab's drafts, with the "Owner confirmed" tick as it stands for the surveyor now.
 * `confirmAgain`: a later read gave the lead another surveyor, so the tick was taken off and the dialog says why.
 */
export function useBookingDraft(key: { userId: string; leadId: string }, leadPlace: Place, surveyorId: string) {
  const defaults = { ...bookingDefaults(leadPlace), confirmedSurveyor: "" };
  const [draft, setDraft, clearDraft] = useFormDraft({ ...key, form: "surveyBook" }, defaults);
  const form = standingBooking(draft, surveyorId);
  return {
    form,
    confirmAgain: draft.ownerConfirmed && !form.ownerConfirmed,
    set: (change: Partial<BookingForm>) => setDraft({ ...draft, ...change }),
    confirm: (ownerConfirmed: boolean) => setDraft({ ...draft, ownerConfirmed, confirmedSurveyor: ownerConfirmed ? surveyorId : "" }),
    clear: () => clearDraft(draft),
  };
}
