"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";

import { formatDateTime } from "@/lib/format/vietnam-time";

import type { PaperCheckContext } from "../types";

/** When a number of the landlord was given up or taken back, and why, so that nobody calls one by mistake (E-18, 7.2). */
export function LandlordPhoneNotesSection({ context }: { context: PaperCheckContext }) {
  const t = useTranslations("InventoryIntake");
  const id = useId();
  const lists = [
    { key: "releases", notes: context.phoneReleases },
    { key: "restorations", notes: context.phoneRestorations },
  ] as const;
  return lists.map(({ key, notes }) => {
    const newest = notes?.newest ?? [];
    const total = notes?.total ?? 0;
    if (newest.length === 0) return null;
    return (
      <div key={key}>
        <h3 id={`${id}-${key}`} className="text-sm font-semibold text-slate-900">
          {t(`phoneNotes.${key}`)}
        </h3>
        <ul aria-labelledby={`${id}-${key}`} className="mt-1 space-y-1 text-sm text-slate-700">
          {newest.map(({ recordedAt, basis, ofThisLead }, index) => (
            <li key={`${recordedAt}-${index}`} className="break-words">
              {t(ofThisLead === true ? "phoneNotes.entryOfThisLead" : "phoneNotes.entry", {
                time: recordedAt ? formatDateTime(recordedAt) : "",
                basis: basis ?? "",
              })}
            </li>
          ))}
        </ul>
        {total > newest.length && <p className="text-xs text-slate-500">{t("withdrawal.recorded.newest", { shown: newest.length, count: total })}</p>}
      </div>
    );
  });
}
