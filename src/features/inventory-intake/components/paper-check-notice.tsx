"use client";

import { useTranslations } from "next-intl";

import { Alert } from "@/components/ui/alert";

import type { CheckHint } from "../lib/paper-check-model";

/** What a checker has to know before calling anybody (paper-owner spec 7.2, PL-29). */
export function PaperCheckNotice({ hints }: { hints: readonly CheckHint[] }) {
  const t = useTranslations("InventoryIntake");
  if (hints.length === 0) return null;
  const settled = hints.includes("accepted") || hints.includes("acceptedForGood");
  return (
    <Alert tone={settled ? "info" : "warning"}>
      <div className="space-y-1">
        {hints.map((hint) => (
          <p key={hint}>{t(`paperCheck.hints.${hint}`)}</p>
        ))}
      </div>
    </Alert>
  );
}
