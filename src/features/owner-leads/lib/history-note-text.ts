import { isClosedLeadStatus, type LeadActivity, type LeadDetail } from "@/features/lead-shared";

/**
 * The text of a history entry: its note, or, for the change that closed the lead by hand, the reason of the lead (US-6
 * AC-2, SV-007). The API keeps that reason on the lead only. It belongs to one entry: a closed lead never changes its
 * status again, and the server writes the reason with the change to that status. A survey that closed the lead has an
 * entry of another type, which names the event only (`survey BR-4`).
 */
export function historyNoteText(
  activity: Pick<LeadActivity, "type" | "note" | "toStatus">,
  lead: Pick<LeadDetail, "status" | "closeReason">,
): string | null {
  if (activity.note?.trim()) return activity.note;
  const closedTheLead =
    activity.type === "STATUS_CHANGED" && activity.toStatus === lead.status && isClosedLeadStatus(lead.status);
  return closedTheLead ? (lead.closeReason ?? null) : null;
}
