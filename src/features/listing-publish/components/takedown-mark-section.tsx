"use client";

import { useFormatter, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useId, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { ApiResult } from "@/features/auth/client";

import { phraseText } from "../lib/revision-text";
import { type TakedownMarkModel, takedownMarkModel } from "../lib/takedown-mark-model";
import { getListingTakedownMarks } from "../services/takedown-api";
import type { ListingTakedownMarks } from "../types";

/** An instant on the staff page, as the listing page formats its times (the workspace provider sets the zone). */
const TIME_FORMAT = { dateStyle: "medium", timeStyle: "short" } as const;

/** A marks read a page made itself: its answer (null while it runs) and how the section's "Try again" asks for another. */
export type TakedownMarksRead = { result: ApiResult<ListingTakedownMarks> | null; onRetry: () => void };

/** What the section shows and the read it answered (`refresh` and own attempt), so a re-read keeps it until it answers. */
type Shown = { model: TakedownMarkModel; read: string };

/**
 * "Takedown mark" (listing-publish US-1 AC-6, US-4 AC-2, spec section 6, E06S9-D10, D14): nothing without a mark; the
 * Sale's sentence where the read gives no details; else one line per open mark with its earlier listing's code, safety
 * group, time and who took it down ("by a staff member" when the directory names nobody), and its private note as text.
 * On the listing page it reads on mount, on "Try again" and on each re-read of the page (`refresh`), keeping what it shows
 * until the answer. Where the page gives its own `read` (the review page, which needs the marks for the decision), the
 * section shows that read and reads nothing itself. The server decides who reads the details.
 */
export function TakedownMarkSection({
  listingId,
  refresh = 0,
  read,
}: {
  listingId: string;
  /** The page's re-read counter: each change reads the section again. */
  refresh?: number;
  /** The page's own marks read: given, the section shows it and reads nothing. */
  read?: TakedownMarksRead;
}) {
  const t = useTranslations("ListingPublish");
  const format = useFormatter();
  const headingId = useId();
  const [shown, setShown] = useState<Shown | null>(null);
  /** Moves for "Try again". */
  const [attempt, setAttempt] = useState(0);
  const ownRead = read === undefined;

  useEffect(() => {
    if (!ownRead) return;
    let dropped = false;
    const key = `${refresh}:${attempt}`;
    void getListingTakedownMarks(listingId).then((result) => {
      if (dropped) return;
      const next = takedownMarkModel(result);
      // A failed re-read keeps what is shown, as the page does.
      setShown((current) =>
        current !== null && (current.model.kind === "sale" || current.model.kind === "details") && next.kind === "error"
          ? { model: current.model, read: key }
          : { model: next, read: key },
      );
    });
    return () => {
      dropped = true;
    };
  }, [listingId, refresh, attempt, ownRead]);

  const model: TakedownMarkModel = read !== undefined ? takedownMarkModel(read.result) : (shown?.model ?? { kind: "loading" });
  if (model.kind === "none") return null;

  const retry = () => {
    if (read !== undefined) {
      read.onRetry();
      return;
    }
    setShown(null);
    setAttempt((count) => count + 1);
  };
  const time = (instant: string) => format.dateTime(new Date(instant), TIME_FORMAT);

  let body: ReactNode;
  switch (model.kind) {
    case "loading":
      body = (
        <p role="status" className="text-sm text-slate-500">
          {t("takedownMarks.loading")}
        </p>
      );
      break;
    case "error":
      body = (
        <div className="space-y-2">
          <Alert tone="error">
            <p>{t("takedownMarks.loadError")}</p>
          </Alert>
          <Button variant="secondary" className="px-4 py-2" onClick={retry}>
            {t("takedownMarks.retry")}
          </Button>
        </div>
      );
      break;
    case "sale":
      body = <p className="text-sm text-slate-700">{t(model.sentenceKey)}</p>;
      break;
    case "details":
      body = (
        <ul className="space-y-3 text-sm text-slate-700">
          {model.lines.map((line, index) => (
            <li key={`${index}:${line.code}`} className="space-y-1">
              <p className="break-words font-medium text-slate-900">
                {[line.code, t(line.reasonKey), time(line.takenDownAt), phraseText(t, line.by)].join(" · ")}
              </p>
              <dl>
                <dt className="text-slate-500">{t("takedownMarks.note")}</dt>
                <dd className="whitespace-pre-wrap break-words">{line.note}</dd>
              </dl>
            </li>
          ))}
        </ul>
      );
      break;
  }

  return (
    <section aria-labelledby={headingId} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 id={headingId} className="text-base font-semibold text-slate-900">
        {t("takedownMarks.title")}
      </h2>
      {body}
    </section>
  );
}
