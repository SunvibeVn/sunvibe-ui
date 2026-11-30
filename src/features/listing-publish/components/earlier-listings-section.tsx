"use client";

import { useFormatter, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useId, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import { type EarlierListingLine, type EarlierListingsModel, earlierListingsModel } from "../lib/earlier-listings-model";
import { type ListingKey, phraseText } from "../lib/revision-text";
import { getListingEarlierListings } from "../services/takedown-api";

/** An instant on the staff page, as the review page formats its times (the workspace provider sets the zone). */
const TIME_FORMAT = { dateStyle: "medium", timeStyle: "short" } as const;

/** What the section shows and the read it answered (`refresh` and own attempt), so a re-read keeps it until it answers. */
type Shown = { model: EarlierListingsModel; read: string };

/** One list of the history under its own heading: each listing's line, its takedowns with their notes, its flag. */
function EarlierList({ headingKey, lines }: { headingKey: ListingKey; lines: EarlierListingLine[] }) {
  const t = useTranslations("ListingPublish");
  const format = useFormatter();
  const headingId = useId();
  const time = (instant: string) => format.dateTime(new Date(instant), TIME_FORMAT);
  return (
    <div className="space-y-2">
      <h3 id={headingId} className="font-semibold text-slate-900">
        {t(headingKey)}
      </h3>
      <ul aria-labelledby={headingId} className="divide-y divide-slate-100">
        {lines.map((line, index) => {
          const parts = [line.unit === null ? null : phraseText(t, line.unit), line.code, t(line.stateKey)];
          if (line.archiveGroupKey !== null) parts.push(t(line.archiveGroupKey));
          if (line.archiveTime !== null) parts.push(t(line.archiveTime.key, { time: time(line.archiveTime.time) }));
          return (
            <li key={`${index}:${line.code}`} className="space-y-1 py-2 first:pt-0 last:pb-0">
              <p className="break-words font-medium text-slate-900">{parts.filter((part) => part !== null).join(" · ")}</p>
              {line.takedowns.length === 0 ? (
                <p>{t("earlierListings.noTakedown")}</p>
              ) : (
                <ul className="space-y-2 pl-4">
                  {line.takedowns.map((takedown, number) => (
                    <li key={`${number}:${takedown.takenDownAt}`} className="space-y-0.5">
                      <p className="break-words">
                        {[t(takedown.reasonKey), time(takedown.takenDownAt), phraseText(t, takedown.by), t(takedown.statusKey)].join(" · ")}
                      </p>
                      <dl>
                        <dt className="text-slate-500">{t("earlierListings.note")}</dt>
                        <dd className="whitespace-pre-wrap break-words">{takedown.note}</dd>
                      </dl>
                    </li>
                  ))}
                </ul>
              )}
              {line.moreTakedownsKey !== null && <p className="text-slate-500">{t(line.moreTakedownsKey)}</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * "Earlier listings and takedowns" on the review page (listing-publish US-4 AC-2, BR-7, spec section 6, E06S9-D12, D14):
 * the earlier listings of the unit and mode with their state, archive and takedowns, and the listings of the property's
 * other units with an open takedown, each under its heading; the sentences of the bound flags that are true; the empty
 * sentence when both lists are empty. Notes and names are text only. Only the review page mounts it, which only the four
 * reviewing roles read, so no other role calls this read (spec section 6). It reads on mount, on "Try again" and on each
 * re-read of the page (`refresh`), keeping what it shows until the answer.
 */
export function EarlierListingsSection({ listingId, refresh = 0 }: { listingId: string; refresh?: number }) {
  const t = useTranslations("ListingPublish");
  const headingId = useId();
  const [shown, setShown] = useState<Shown | null>(null);
  /** Moves for "Try again". */
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let dropped = false;
    const read = `${refresh}:${attempt}`;
    void getListingEarlierListings(listingId).then((result) => {
      if (dropped) return;
      const next = earlierListingsModel(result);
      // A failed re-read keeps what is shown, as the page does.
      setShown((current) => (current !== null && current.model.kind === "ready" && next.kind === "error" ? { model: current.model, read } : { model: next, read }));
    });
    return () => {
      dropped = true;
    };
  }, [listingId, refresh, attempt]);

  const model: EarlierListingsModel = shown?.model ?? { kind: "loading" };
  if (model.kind === "none") return null;

  const retry = () => {
    setShown(null);
    setAttempt((count) => count + 1);
  };

  let body: ReactNode;
  switch (model.kind) {
    case "loading":
      body = (
        <p role="status" className="text-sm text-slate-500">
          {t("earlierListings.loading")}
        </p>
      );
      break;
    case "error":
      body = (
        <div className="space-y-2">
          <Alert tone="error">
            <p>{t("earlierListings.loadError")}</p>
          </Alert>
          <Button variant="secondary" className="px-4 py-2" onClick={retry}>
            {t("earlierListings.retry")}
          </Button>
        </div>
      );
      break;
    case "ready":
      body = (
        <div className="space-y-4 text-sm text-slate-700">
          {model.earlier.length > 0 && <EarlierList headingKey="earlierListings.earlier" lines={model.earlier} />}
          {model.otherUnits.length > 0 && <EarlierList headingKey="earlierListings.otherUnits" lines={model.otherUnits} />}
          {model.emptyKey !== null && <p>{t(model.emptyKey)}</p>}
          {model.flagKeys.map((key) => (
            <p key={key} className="text-slate-500">
              {t(key)}
            </p>
          ))}
        </div>
      );
      break;
  }

  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 id={headingId} className="text-base font-semibold text-slate-900">
        {t("earlierListings.title")}
      </h2>
      {body}
    </section>
  );
}
