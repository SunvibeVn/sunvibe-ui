import { isLeadStatus, type LeadActivity, type LeadDetail, type LeadSummary } from "@/features/lead-shared";
import type { ChecklistStarted, SurveyCommandResult, SurveyHistoryEntry } from "@/features/surveys";

import type { LeadNoteResult } from "../types";

/**
 * Puts the fields a command answer (`LeadSummary`) carries onto the detail. Status and version stay when the answer
 * has none; the assignee and the next action are taken as given, because an absent value means "nobody" / "none" (a
 * close clears the next action). Everything the summary does not carry (contact data, history, ...) stays.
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

/** Absent and null are the same: an older server or entry has no ended time. */
const sameActivity = (a: LeadActivity, b: LeadActivity): boolean =>
  a.type === b.type &&
  a.occurredAt === b.occurredAt &&
  a.note === b.note &&
  a.actorUserId === b.actorUserId &&
  a.nextActionAt === b.nextActionAt &&
  (a.completedNextActionAt ?? null) === (b.completedNextActionAt ?? null);

/**
 * The page after a note 201 (C-36): the new `activity` is appended (once) and the lead fields come from the body's
 * `lead`, so no detail reload is needed.
 */
export function mergeNoteResult(detail: LeadDetail, result: LeadNoteResult): LeadDetail {
  const merged = result.lead === undefined ? detail : mergeSummary(detail, result.lead);
  const { activity } = result;
  if (activity === undefined) return merged;
  const history = merged.activities ?? [];
  if (history.some((entry) => sameActivity(entry, activity))) return merged;
  return { ...merged, activities: [...history, activity] };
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
 * The page after a survey command answer (A-23): the lead's status and version from `lead`, the History row appended
 * once. A no-op answer (no History row, A-6) leaves the lead as it is. The survey block is replaced by the caller.
 */
export function applySurveyCommandResult(
  detail: LeadDetail,
  result: Pick<NonNullable<SurveyCommandResult>, "lead"> & { historyEntry?: HistoryRowAnswer | null },
): LeadDetail {
  const entry = result.historyEntry;
  if (entry === null || entry === undefined) return detail;
  const lead = result.lead;
  const merged: LeadDetail = {
    ...detail,
    status: lead?.status ?? detail.status,
    version: lead?.version ?? detail.version,
  };
  const activity = surveyActivity(entry);
  const history = merged.activities ?? [];
  const known = history.some(
    (row) => row.type === activity.type && row.occurredAt === activity.occurredAt && row.referenceId === activity.referenceId,
  );
  return known ? merged : { ...merged, activities: [...history, activity] };
}

/**
 * The page after a checklist start (survey-checklist spec 6.1, 4.9): the History row is appended once, which is what
 * moves LAST UPDATE; the lead row, its status and version do not change (I-5). No reload.
 */
export function applyChecklistStart(detail: LeadDetail, result: Pick<ChecklistStarted, "lead" | "historyEntry">): LeadDetail {
  return applySurveyCommandResult(detail, { lead: result.lead, historyEntry: result.historyEntry ?? null });
}
