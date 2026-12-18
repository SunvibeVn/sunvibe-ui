"use client";

import { useFormatter, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import { type ListingHistoryOutcome, listingHistoryOutcome, type ListingHistoryRow } from "../lib/listing-history-model";
import { getListingHistory } from "../services/history-api";

/** An instant on the staff page, as the listing page formats its times (the workspace provider sets the zone). */
const TIME_FORMAT = { dateStyle: "medium", timeStyle: "short" } as const;

/** The address of the History link of the listing list (E06S16a-D11). */
const HISTORY_HASH = "#history";

/** The rows read so far, where the next page starts (null: none), and what "Load more" is doing. */
type Ready = {
  kind: "ready";
  rows: ListingHistoryRow[];
  nextCursor: string | null;
  more: "idle" | "loading" | "failed";
};
type Body = { kind: "hidden" } | { kind: "error" } | Ready;

/** What the section shows and the read it answered (`refresh` and own attempt), so a re-read keeps it until it answers. */
type Shown = { read: string; body: Body };

function bodyOf(outcome: ListingHistoryOutcome): Body {
  return outcome.kind === "page" ? { kind: "ready", rows: outcome.rows, nextCursor: outcome.nextCursor, more: "idle" } : outcome;
}

/**
 * "History" on the listing page (listing-publish US-10 AC-1, spec section 6, E06S16a-D6, D7, D11, D13): the listing's
 * events newest first, each with its label, its revision when the event names one, who did it and when; "Load more"
 * appends the next page. It reads its first page on mount, on "Try again" and on each re-read of the page (`refresh`),
 * keeping what it shows until the answer. Its heading is one element in every state of the section.
 * Opened at `#history` (the list's History link), once per mount, the section scrolls itself to the top of the view
 * below the sticky header (`scroll-mt-20`) and its heading takes the focus. It promises the address and the focus, not a
 * place on the screen: the sections above it answer on their own and can move it down.
 */
export function ListingHistorySection({
  listingId,
  refresh,
}: {
  listingId: string;
  /** The page's re-read counter: each change reads the first page again. */
  refresh: number;
}) {
  const t = useTranslations("ListingPublish");
  const format = useFormatter();
  const headingId = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  /** Set once this mount has looked at the address: no later render scrolls or takes the focus again (E06S16a-D11). */
  const arrived = useRef(false);
  const [shown, setShown] = useState<Shown | null>(null);
  /** Moves for "Try again" on the first page. */
  const [attempt, setAttempt] = useState(0);
  const requested = `${refresh}:${attempt}`;

  useEffect(() => {
    let dropped = false;
    const read = `${refresh}:${attempt}`;
    void getListingHistory(listingId, null).then((result) => {
      if (!dropped) setShown({ read, body: bodyOf(listingHistoryOutcome(result)) });
    });
    return () => {
      dropped = true;
    };
  }, [listingId, refresh, attempt]);

  // The History link's address: after the first commit only, whatever renders follow (E06S16a-D11).
  useEffect(() => {
    if (arrived.current) return;
    arrived.current = true;
    if (window.location.hash !== HISTORY_HASH) return;
    sectionRef.current?.scrollIntoView({ block: "start" });
    headingRef.current?.focus({ preventScroll: true });
  });

  const retry = () => {
    setShown(null);
    setAttempt((count) => count + 1);
  };
  /** Reads the page after the rows shown and appends it; a failure keeps the rows and offers the same page again. */
  const loadMore = (cursor: string) => {
    const from = requested;
    setShown((current) =>
      current !== null && current.read === from && current.body.kind === "ready"
        ? { read: from, body: { ...current.body, more: "loading" } }
        : current,
    );
    void getListingHistory(listingId, cursor).then((result) => {
      const outcome = listingHistoryOutcome(result);
      setShown((current) => {
        if (current === null || current.read !== from || current.body.kind !== "ready") return current;
        if (outcome.kind === "page") {
          const rows = [...current.body.rows, ...outcome.rows];
          return { read: from, body: { kind: "ready", rows, nextCursor: outcome.nextCursor, more: "idle" } };
        }
        if (outcome.kind === "hidden") return { read: from, body: { kind: "hidden" } };
        return { read: from, body: { ...current.body, more: "failed" } };
      });
    });
  };
  const time = (instant: string) => format.dateTime(new Date(instant), TIME_FORMAT);

  const body = shown?.body ?? null;
  let content: ReactNode;
  if (body === null) {
    content = (
      <p role="status" className="text-sm text-slate-500">
        {t("history.loading")}
      </p>
    );
  } else if (body.kind === "hidden") {
    // Signed out or a session that is unavailable: the session screens answer.
    content = null;
  } else if (body.kind === "error") {
    content = (
      <div className="space-y-2">
        <Alert tone="error">
          <p>{t("history.loadFailed")}</p>
        </Alert>
        <Button variant="secondary" className="px-4 py-2" onClick={retry}>
          {t("history.retry")}
        </Button>
      </div>
    );
  } else {
    const { rows, nextCursor, more } = body;
    content = (
      <div className="space-y-3">
        {rows.length === 0 ? (
          <p className="text-sm text-slate-500">{t("history.empty")}</p>
        ) : (
          <ol className="divide-y divide-slate-100">
            {rows.map((row, index) => (
              <li
                // The rows only grow at the end until the next first page replaces them all.
                key={index}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-sm first:pt-0 last:pb-0"
              >
                <span className="font-semibold text-slate-900">{t(row.key)}</span>
                {row.revisionNo !== null && (
                  <span className="text-slate-700">{t("history.revision", { revisionNo: row.revisionNo })}</span>
                )}
                <span className="break-words text-slate-700">
                  {row.actor.kind === "name" ? row.actor.name : t(row.actor.key)}
                </span>
                <time dateTime={row.occurredAt} className="text-slate-500">
                  {time(row.occurredAt)}
                </time>
              </li>
            ))}
          </ol>
        )}
        {nextCursor !== null &&
          (more === "failed" ? (
            <div className="space-y-2">
              <Alert tone="error">
                <p>{t("history.loadFailed")}</p>
              </Alert>
              <Button variant="secondary" className="px-4 py-2" onClick={() => loadMore(nextCursor)}>
                {t("history.retry")}
              </Button>
            </div>
          ) : (
            <Button variant="secondary" className="px-4 py-2" pending={more === "loading"} onClick={() => loadMore(nextCursor)}>
              {t("history.loadMore")}
            </Button>
          ))}
      </div>
    );
  }

  return (
    <section
      ref={sectionRef}
      id="history"
      aria-labelledby={headingId}
      className="scroll-mt-20 space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
    >
      <h2 ref={headingRef} id={headingId} tabIndex={-1} className="text-base font-semibold text-slate-900 focus:outline-none">
        {t("history.title")}
      </h2>
      {content}
    </section>
  );
}
