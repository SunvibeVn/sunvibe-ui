"use client";

import { useFormDraft } from "@/features/lead-shared/client";

import type { Place } from "../../lib/survey/appointment-view";
import { type BookingForm, bookingDefaults, type OwnerTick, standingBooking, UNTICKED } from "../../lib/survey/booking-form";

/**
 * The booking as typed, kept in the tab's drafts, with the "Owner confirmed" tick as it stands for the surveyor now.
 * The tick is no draft: the drafts of a lead's first survey and of its re-surveys are one, and the owner's word is for
 * the visit being booked. The section holds it, from the press that opens the dialog on.
 * `confirmAgain`: a later read showed another surveyor, or the booking is for another visit now (a visit was made or
 * the requirement changed), so the tick was taken off: the text that says why.
 */
export function useBookingDraft(
  key: { userId: string; leadId: string },
  leadPlace: Place,
  surveyorId: string,
  visit: string,
  [tick, setTick]: readonly [OwnerTick, (tick: OwnerTick) => void],
) {
  const [draft, setDraft, clearDraft] = useFormDraft({ ...key, form: "surveyBook" }, bookingDefaults(leadPlace));
  const sameVisit = tick.confirmedVisit === visit;
  const form = standingBooking({ ...draft, ...tick, ownerConfirmed: tick.ownerConfirmed && sameVisit }, surveyorId);
  const why = sameVisit ? ("survey.form.ownerConfirmedAgain" as const) : ("survey.form.ownerConfirmedOtherVisit" as const);
  return {
    form,
    confirmAgain: tick.ownerConfirmed && !form.ownerConfirmed ? why : null,
    set: (change: Partial<Omit<BookingForm, "ownerConfirmed">>) => setDraft({ ...draft, ...change }),
    confirm: (ownerConfirmed: boolean) => setTick(ownerConfirmed ? { ownerConfirmed, confirmedSurveyor: surveyorId, confirmedVisit: visit } : UNTICKED),
    clear: () => clearDraft(draft),
  };
}
