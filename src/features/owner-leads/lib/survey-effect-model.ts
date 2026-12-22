import type { LeadDetail, LeadStatus } from "@/features/lead-shared";
import { scheduledAppointment } from "@/features/surveys";
import type { SurveyState } from "@/features/surveys/client";

import { isClosing } from "./transitions";

/**
 * What a lead command does to the survey visit that is still scheduled, for the person to read before they send it
 * (SV-197). The API decides; this only says it ahead: `OwnerLeadCommandService` moves or cancels the appointment in the
 * transaction of the command. "unknown" is a lead that may have a scheduled survey while its survey is loading or could
 * not be read.
 */
export type SurveyEffect =
  | { kind: "cancels"; startAt: string }
  | { kind: "moves"; startAt: string; confirmed: boolean }
  | { kind: "unknown" };

/** Only On Hold and a close from Survey Scheduled cancel the scheduled visit (survey-schedule BR-3); null = no effect. */
export function stopEffect(
  status: string | undefined,
  target: LeadStatus,
  survey: SurveyState,
): Extract<SurveyEffect, { kind: "cancels" | "unknown" }> | null {
  if (status !== "SURVEY_SCHEDULED" || !(target === "ON_HOLD" || isClosing(target))) return null;
  if (survey.state !== "ready") return { kind: "unknown" };
  const visit = scheduledAppointment(survey.block);
  if (visit === undefined) return null;
  return visit.startAt ? { kind: "cancels", startAt: visit.startAt } : { kind: "unknown" };
}

/**
 * A reassignment gives the scheduled visit to the new person and removes the owner's confirmation (survey-schedule US-2
 * AC-3). A first assignment and a visit that already is the new person's change nothing; null = no effect.
 */
export function reassignEffect(
  lead: Pick<LeadDetail, "status" | "assignedUserId">,
  pickedId: string,
  survey: SurveyState,
): Extract<SurveyEffect, { kind: "moves" | "unknown" }> | null {
  if (!lead.assignedUserId || pickedId === "" || pickedId === lead.assignedUserId) return null;
  if (survey.state !== "ready") return lead.status === "SURVEY_SCHEDULED" ? { kind: "unknown" } : null;
  const visit = scheduledAppointment(survey.block);
  if (visit === undefined || visit.surveyorUserId === pickedId) return null;
  if (!visit.startAt) return { kind: "unknown" };
  return { kind: "moves", startAt: visit.startAt, confirmed: visit.confirmation?.state === "CONFIRMED" };
}
