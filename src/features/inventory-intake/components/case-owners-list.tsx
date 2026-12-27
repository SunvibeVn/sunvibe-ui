"use client";

import { useTranslations } from "next-intl";

import { formatDate } from "@/lib/format/vietnam-time";

import { paperOf } from "../lib/case-owner-answer-model";
import type { CaseOwner } from "../types";

import { Fact } from "./step-card";

function OwnerText({ owner }: { owner: CaseOwner }) {
  const t = useTranslations("InventoryIntake");
  if (owner.kind === "ACCOUNT") return t("cases.owners.account");
  const paper = paperOf(owner);
  return (
    <>
      <span className="block font-medium">{owner.fullName ?? t("cases.detail.none")}</span>
      {paper !== null && <span className="block text-slate-600">{t("cases.owners.paper", { document: t(paper.document), date: formatDate(paper.date) })}</span>}
    </>
  );
}

/** The two owners side by side, for whoever says whether they are one person (E-23). An account has no name here. */
export function CaseOwnersList({ waiting, other }: { waiting: CaseOwner; other: CaseOwner | null }) {
  const t = useTranslations("InventoryIntake");
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      <Fact label={t("cases.owners.waiting")}>
        <OwnerText owner={waiting} />
      </Fact>
      <Fact label={t("cases.owners.other")}>{other === null ? t("cases.answer.otherUnknown") : <OwnerText owner={other} />}</Fact>
    </dl>
  );
}
