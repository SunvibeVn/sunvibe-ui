"use client";

import { useState } from "react";

import { useFormDraft } from "@/features/lead-shared/client";

import type { Place } from "../../lib/survey/appointment-view";
import { type BookingForm, bookingDefaults, standingBooking } from "../../lib/survey/booking-form";

/**
 * The booking as typed, kept in the tab's drafts, with the "Owner confirmed" tick as it stands for the surveyor now.
 * The tick is no draft: it is what the owner agreed to for the visit being booked, and the drafts of a lead's first
 * survey and of its re-surveys are one, so a dialog that opens again asks for it again.
 * `confirmAgain`: a later read gave the lead another surveyor, so the tick was taken off and the dialog says why.
 */
export function useBookingDraft(key: { userId: string; leadId: string }, leadPlace: Place, surveyorId: string) {
  const [draft, setDraft, clearDraft] = useFormDraft({ ...key, form: "surveyBook" }, bookingDefaults(leadPlace));
  const [tick, setTick] = useState({ ownerConfirmed: false, confirmedSurveyor: "" });
  const form = standingBooking({ ...draft, ...tick }, surveyorId);
  return {
    form,
    confirmAgain: tick.ownerConfirmed && !form.ownerConfirmed,
    set: (change: Partial<Omit<BookingForm, "ownerConfirmed">>) => setDraft({ ...draft, ...change }),
    confirm: (ownerConfirmed: boolean) => setTick({ ownerConfirmed, confirmedSurveyor: ownerConfirmed ? surveyorId : "" }),
    clear: () => clearDraft(draft),
  };
}
