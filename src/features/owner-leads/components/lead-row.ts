import {
  formatDateTime,
  intentLabelKey,
  type LeadSummary,
  type OwnerLeadsKey,
  propertyTypeLabelKey,
} from "@/features/lead-shared";

import { isOverdue } from "../lib/call-back-state";

/**
 * One list row, shared by the table and the cards: the ten fields of C-46 (ACTION opens `id`). Never holds phone,
 * email, address or assignee (lead-queue BR-7, C-47); the call-back stands in NOTE (acquisition-owner-lead-queue-ui
 * DS-13). Labels are message keys; times are already
 * `dd/MM/yyyy HH:mm` in Vietnam time (C-51).
 */
export type LeadRow = {
  /** Detail id; undefined when the API sent none (no "View" link then). */
  id: string | undefined;
  code: string;
  owner: string;
  ward: string;
  /** Intent label key; null for none or an unknown value (the cell stays empty). */
  requirementKey: OwnerLeadsKey | null;
  /** Property type label key; null for none or an unknown value (W13). */
  propertyTypeKey: OwnerLeadsKey | null;
  status: string | undefined;
  /** `createdAt`. */
  created: string;
  /** `lastActivityAt`: the latest entry of the lead's history (C-49). */
  lastUpdate: string;
  /** The next action of the lead; `overdue` when it had passed at the time the list was read. */
  callBack: { time: string; overdue: boolean } | null;
  possibleDuplicate: boolean;
};

function time(iso: string | undefined): string {
  return iso === undefined ? "" : formatDateTime(iso);
}

/** `readAt`: when the answer that brought the lead came, so that a mark and its place in the list agree. */
export function toLeadRow(lead: LeadSummary, readAt: number): LeadRow {
  const callBackAt = lead.nextActionAt ?? undefined;
  return {
    id: lead.id,
    code: lead.requestCode ?? "",
    owner: lead.contactName ?? "",
    ward: lead.wardName ?? "",
    requirementKey: intentLabelKey(lead.intent),
    propertyTypeKey: propertyTypeLabelKey(lead.propertyType),
    status: lead.status,
    created: time(lead.createdAt),
    lastUpdate: time(lead.lastActivityAt),
    callBack: callBackAt === undefined ? null : { time: time(callBackAt), overdue: isOverdue(callBackAt, readAt) },
    possibleDuplicate: lead.possibleDuplicate === true,
  };
}
