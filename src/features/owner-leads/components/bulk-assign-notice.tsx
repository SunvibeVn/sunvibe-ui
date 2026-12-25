"use client";

import { useTranslations } from "next-intl";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import type { BulkAssignEnd, BulkAssignRefusal } from "../lib/bulk-assign-flow";

type BulkAssignNoticeProps = {
  end: Exclude<BulkAssignEnd, { kind: "result" }> | BulkAssignRefusal;
  onDismiss(): void;
};

/**
 * How a bulk assignment without a result ended, above the list (acquisition-owner-lead-bulk-assign D-11): a conflict, an
 * outcome nobody can tell, or a refusal whose dialog was closed before the answer came, with its reason (SV-297).
 */
export function BulkAssignNotice({ end, onDismiss }: BulkAssignNoticeProps) {
  const t = useTranslations("OwnerLeads");
  const session = useTranslations("Session");

  let refused = true;
  let texts: string[];
  switch (end.kind) {
    case "conflict":
    case "unknown":
      refused = false;
      texts = [t(end.kind === "conflict" ? "bulkAssign.conflict" : "bulkAssign.unknownResult")];
      break;
    case "fields":
      texts = [
        ...(end.fields.includes("assigneeUserId") ? [t("errors.fields.assigneeUserId")] : []),
        ...(end.fields.includes("note") ? [t("errors.fields.note")] : []),
      ];
      break;
    case "rejected":
      texts = [t("errors.badRequest")];
      break;
    case "ineligible":
      texts = [t("bulkAssign.ineligible")];
      break;
    case "busy":
      texts = [t("errors.busy", end.busy)];
      break;
    case "forbidden":
      texts = [session("forbiddenNotice")];
      break;
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="min-w-0 flex-1">
        <Alert tone={refused ? "error" : "info"}>
          {refused && <p>{t("bulkAssign.refused")}</p>}
          {texts.map((text) => (
            <p key={text}>{text}</p>
          ))}
          {end.correlationId !== null && (
            <p className="mt-1 text-xs">{t("errors.supportCode", { correlationId: end.correlationId })}</p>
          )}
        </Alert>
      </div>
      <Button variant="ghost" onClick={onDismiss}>
        {t("notice.dismiss")}
      </Button>
    </div>
  );
}
