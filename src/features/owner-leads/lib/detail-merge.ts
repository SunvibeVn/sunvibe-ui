import { isLeadStatus, type LeadActivity, type LeadDetail, type LeadSummary } from "@/features/lead-shared";
import type { ChecklistStarted, SurveyCommandResult, SurveyHistoryEntry } from "@/features/surveys";

import type { LeadNoteResult } from "../types";

/**
 * Puts the fields a command answer (`LeadSummary`) carries onto the detail. Status and version stay when the answer
 * has none; the assignee and the next action are taken as given, because an absent value means "nobody" / "none" (a
 * close clears the next action). Everything the summary does not carry (contact data, consent, ...) stays.
 */
export function mergeSummary(detail: LeadDetail, summary: LeadSummary): LeadDetail {
  return {
    ...detail,
    status: summary.status ?? detail.status,
    version: summary.version ?? detail.version,
    possibleDuplicate: summary.possibleDuplicate ?? detail.possibleDuplicate,
    nextActionAt: summary.nextActionAt,
    assignedUserId: summary.assignedUserId,
    assignedUserName: summary.assignedUserName,
  };
}

/**
 * The lead after a note 201 (C-36): its fields come from the body's `lead`, so no detail reload is needed. The caller
 * gives the new `activity` to the History.
 */
export function mergeNoteResult(detail: LeadDetail, result: LeadNoteResult): LeadDetail {
  return result.lead === undefined ? detail : mergeSummary(detail, result.lead);
}

const statusOf = (value: string | null | undefined): LeadActivity["toStatus"] =>
  isLeadStatus(value) ? value : undefined;

type HistoryRowAnswer = NonNullable<SurveyHistoryEntry> | NonNullable<ChecklistStarted["historyEntry"]>;

/** The History row of a survey or checklist answer as a lead activity (no note, only the reference). */
export function surveyActivity(entry: HistoryRowAnswer): LeadActivity {
  return {
    type: entry.type ?? undefined,
    actorUserId: entry.actorUserId,
    actorName: entry.actorName,
    fromStatus: statusOf(entry.fromStatus),
    toStatus: statusOf(entry.toStatus),
    occurredAt: entry.occurredAt ?? undefined,
    referenceId: entry.referenceId,
    referenceNo: entry.referenceNo,
    ...("referenceDetail" in entry ? { referenceDetail: entry.referenceDetail ?? null } : {}),
  };
}

/**
 * The lead after a survey command answer (A-23): its status and version from `lead`. A no-op answer (no History row,
 * A-6) leaves the lead as it is. The caller gives the row to the History and replaces the survey block.
 */
export function applySurveyCommandResult(
  detail: LeadDetail,
  result: Pick<NonNullable<SurveyCommandResult>, "lead"> & { historyEntry?: HistoryRowAnswer | null },
): LeadDetail {
  const { lead, historyEntry } = result;
  if (historyEntry === null || historyEntry === undefined) return detail;
  return { ...detail, status: lead?.status ?? detail.status, version: lead?.version ?? detail.version };
}

/**
 * The lead after a started checklist or revision (survey-checklist spec 6.1, 4.9): status and version of the answer's
 * `lead`, which a start does not change (I-5); a revision answers without one, and the lead stays as it is. No reload;
 * the caller gives the row to the History.
 */
export function applyChecklistStart(detail: LeadDetail, result: Pick<ChecklistStarted, "lead" | "historyEntry">): LeadDetail {
  return applySurveyCommandResult(detail, { lead: result.lead, historyEntry: result.historyEntry ?? null });
}
