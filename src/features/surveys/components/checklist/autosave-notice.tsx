"use client";

import { useTranslations } from "next-intl";

import { Alert } from "@/components/ui/alert";

import { CHECKLIST_GROUP_NAME, CHECKLIST_GROUP_NUMBER } from "../../types";

import { useChecklistPage } from "./checklist-context";

/**
 * The one line of the page while it cannot save for want of a connection or a session (survey-checklist autosave spec,
 * section 5): which groups are not saved, and that what was typed is only on this page. Gone once all is saved.
 */
export function AutosaveNotice() {
  const t = useTranslations("OwnerLeads");
  const { offline } = useChecklistPage().autosave;
  if (offline.length === 0) return null;
  const groups = offline
    .map((group) => t("checklist.panel.groupTitle", { no: CHECKLIST_GROUP_NUMBER[group], name: t(`checklist.groups.${CHECKLIST_GROUP_NAME[group]}`) }))
    .join(", ");
  return <Alert tone="warning">{t("checklist.panel.notSavedGroups", { groups })}</Alert>;
}
