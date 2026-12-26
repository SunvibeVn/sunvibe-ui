"use client";

import { useTranslations } from "next-intl";

import { Alert } from "@/components/ui/alert";

/** In place of the owner steps when the server can't tell whose home the result is (paper-owner spec 4.8, P7-D2). */
export function OwnerUnknownNotice() {
  const t = useTranslations("InventoryIntake");
  return <Alert tone="warning">{t("landlord.unknown")}</Alert>;
}
