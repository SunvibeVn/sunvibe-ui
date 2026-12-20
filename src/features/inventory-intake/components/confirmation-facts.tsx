"use client";

import { useTranslations } from "next-intl";

import { ASSET_TYPE_LABEL, labelOf } from "../lib/labels";
import type { OwnerConfirmationSnapshot } from "../types";

/** What a request is about: no limitations, notes, terms or contact (spec 4.6 step 3). */
export function ConfirmationFacts({ details }: { details: OwnerConfirmationSnapshot }) {
  const t = useTranslations("InventoryIntake");
  const type = labelOf(ASSET_TYPE_LABEL, details.assetType);
  // The same markup as the staff screens' `Fact` (step-card.tsx), in the V9-19 tokens: the account page is a public
  // surface (design-system-foundation spec 5.6, AC-A2), the staff intake screens keep their look.
  const facts = [
    { key: "lead", label: t("account.lead"), value: details.leadCode },
    { key: "ward", label: t("account.ward"), value: details.wardName },
    { key: "assetType", label: t("account.assetType"), value: type === null ? null : t(type) },
    { key: "address", label: t("account.address"), value: details.address },
  ].filter((fact) => Boolean(fact.value));
  return (
    <div className="space-y-3">
      <dl className="grid gap-3 sm:grid-cols-2">
        {facts.map((fact) => (
          <div key={fact.key} className="min-w-0">
            <dt className="text-sm text-ink-muted">{fact.label}</dt>
            <dd className="mt-0.5 break-words text-sm text-ink">{fact.value}</dd>
          </div>
        ))}
      </dl>
      {(details.parts ?? []).length > 0 && (
        <div>
          <p className="text-sm text-ink-muted">{t("account.parts")}</p>
          <ul className="text-sm text-ink">
            {(details.parts ?? []).map((part) => (
              <li key={part.code} className="break-words">
                {[part.code, part.location].filter(Boolean).join(" · ")}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
