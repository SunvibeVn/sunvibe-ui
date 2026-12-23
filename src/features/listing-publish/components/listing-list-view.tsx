"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LISTINGS_PATH } from "@/features/workspace";

import { type ListingListOutcome, type ListingListRow, listingListOutcome } from "../lib/listing-list-model";
import {
  hasListingFilter,
  type ListingListFilters,
  parseListingListFilters,
  serializeListingListFilters,
  toListingListQuery,
  withListingFilter,
} from "../lib/listing-list-state";
import { listingHistoryPath } from "../lib/listing-model";
import { getListings } from "../services/listing-api";

import { CodeLookupPanel } from "./code-lookup-panel";
import { ListingFilterPanel } from "./listing-filter-panel";

const LINK_CLASS =
  "break-words text-sm font-semibold text-violet-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600";
/** A calendar day of E05 (`yyyy-mm-dd`): read and shown in UTC, so no time zone shifts the day (E06S16a-P10). */
const DAY_FORMAT = { dateStyle: "medium", timeZone: "UTC" } as const;
/** An instant, in the zone of the workspace provider (E06S16a-P10). */
const DATE_FORMAT = { dateStyle: "medium" } as const;

/** The rows read so far, where the next answer starts, and what "Load more" is doing. */
type Ready = {
  kind: "ready";
  rows: ListingListRow[];
  hasMore: boolean;
  nextCursor: string | null;
  more: "idle" | "loading" | "failed";
};
type ListScreen = { kind: "hidden" } | { kind: "forbidden" } | { kind: "error" } | Ready;

/** What the first read of one address and attempt answered; another key never shows it. */
type Read = { key: string; screen: ListScreen };

function firstScreen(outcome: ListingListOutcome): ListScreen {
  switch (outcome.kind) {
    case "page":
      return { kind: "ready", rows: outcome.rows, hasMore: outcome.hasMore, nextCursor: outcome.nextCursor, more: "idle" };
    case "hidden":
    case "forbidden":
      return { kind: outcome.kind };
    case "cursorRefused":
    case "error":
      return { kind: "error" };
  }
}

function hrefOf(filters: ListingListFilters): string {
  const query = serializeListingListFilters(filters);
  return query === "" ? LISTINGS_PATH : `${LISTINGS_PATH}?${query}`;
}

/**
 * The listing list `/workspace/listings` (listing-publish US-7 AC-5, spec section 6, E06S16a-D2, D4, D5, D11): the
 * listings the server answers for the signed-in staff member, newest first, each with its state, whether it is shown and
 * why not, its flags, its agreement's end date, and links to its page and its history. The filters live in the address;
 * the cursor of "Load more" is this view's state, and a filter change starts again from the first answer. A "Load more"
 * whose cursor the server refuses reads the first answer again and says so; any other failure keeps the rows.
 */
export function ListingListView() {
  const t = useTranslations("ListingPublish");
  const router = useRouter();
  const query = useSearchParams().toString();
  const filters = useMemo(() => parseListingListFilters(new URLSearchParams(query)), [query]);
  const filterKey = serializeListingListFilters(filters);
  const headingId = useId();

  // A new attempt reads the first answer again: "Try again", or a refused cursor, after which the notice says so.
  const [attempt, setAttempt] = useState<{ count: number; readAgainOf: string | null }>({ count: 0, readAgainOf: null });
  // The notice is that read's only: once another filter is on screen it does not come back with the first one.
  if (attempt.readAgainOf !== null && attempt.readAgainOf !== filterKey) setAttempt({ ...attempt, readAgainOf: null });
  const key = `${attempt.count}|${filterKey}`;
  const [read, setRead] = useState<Read | null>(null);
  const keyRef = useRef(key);
  useEffect(() => {
    keyRef.current = key;
  }, [key]);

  useEffect(() => {
    let dropped = false;
    void getListings(toListingListQuery(filters, null)).then((result) => {
      if (!dropped) setRead({ key, screen: firstScreen(listingListOutcome(result)) });
    });
    return () => {
      dropped = true;
    };
  }, [key, filters]);

  // Next keeps this route hidden (Activity): nothing of the list stays in it, and the next read starts as the first.
  useLayoutEffect(
    () => () => {
      setRead(null);
      setAttempt((previous) => (previous.readAgainOf === null ? previous : { ...previous, readAgainOf: null }));
    },
    [],
  );

  const retry = () => setAttempt((previous) => ({ count: previous.count + 1, readAgainOf: null }));

  const loadMore = (cursor: string) => {
    const from = key;
    setRead((current) =>
      current !== null && current.key === from && current.screen.kind === "ready"
        ? { key: from, screen: { ...current.screen, more: "loading" } }
        : current,
    );
    void getListings(toListingListQuery(filters, cursor)).then((result) => {
      if (keyRef.current !== from) return;
      const outcome = listingListOutcome(result);
      if (outcome.kind === "cursorRefused") {
        setAttempt((previous) => ({ count: previous.count + 1, readAgainOf: filterKey }));
        return;
      }
      setRead((current) => {
        if (current === null || current.key !== from || current.screen.kind !== "ready") return current;
        if (outcome.kind === "page") {
          const rows = [...current.screen.rows, ...outcome.rows];
          return { key: from, screen: { kind: "ready", rows, hasMore: outcome.hasMore, nextCursor: outcome.nextCursor, more: "idle" } };
        }
        if (outcome.kind === "hidden") return { key: from, screen: { kind: "hidden" } };
        return { key: from, screen: { ...current.screen, more: "failed" } };
      });
    });
  };

  const screen = read !== null && read.key === key ? read.screen : null;
  // Signed out or a session that is unavailable: the session screens answer, the list shows nothing.
  if (screen?.kind === "hidden") return null;

  const replaceWith = (next: ListingListFilters) => router.replace(hrefOf(next), { scroll: false });

  let body: ReactNode;
  if (screen === null) {
    body = (
      <p role="status" className="text-sm text-slate-500">
        {t("list.loading")}
      </p>
    );
  } else if (screen.kind === "error") {
    body = (
      <div className="space-y-3">
        <Alert tone="error">
          <p>{t("list.loadFailed")}</p>
        </Alert>
        <Button variant="secondary" onClick={retry}>
          {t("list.retry")}
        </Button>
      </div>
    );
  } else if (screen.kind === "forbidden") {
    body = (
      <Alert tone="info">
        <p>{t("list.forbidden")}</p>
      </Alert>
    );
  } else {
    body = (
      <ListingResults
        ready={screen}
        filtered={hasListingFilter(filters)}
        readAgain={attempt.readAgainOf === filterKey}
        headingId={headingId}
        onLoadMore={loadMore}
      />
    );
  }

  return (
    <div className="space-y-4">
      <h1 id={headingId} className="text-xl font-semibold text-slate-900">
        {t("list.title")}
      </h1>
      <p className="text-sm text-slate-600">{t("list.note")}</p>
      <CodeLookupPanel />
      <ListingFilterPanel
        filters={filters}
        onChange={(change) => replaceWith(withListingFilter(filters, change))}
        onClear={() => replaceWith({})}
      />
      {body}
    </div>
  );
}

function ListingResults({
  ready,
  filtered,
  readAgain,
  headingId,
  onLoadMore,
}: {
  ready: Ready;
  filtered: boolean;
  readAgain: boolean;
  headingId: string;
  onLoadMore: (cursor: string) => void;
}) {
  const t = useTranslations("ListingPublish");
  const { rows, hasMore, nextCursor, more } = ready;
  // An empty answer that may have more (a cursor, or the window of E06S16a-D4 (c)) says what it read, not "no listing".
  const emptyKey = nextCursor !== null || hasMore ? "list.noMatchSoFar" : filtered ? "list.emptyFiltered" : "list.empty";

  return (
    <div className="space-y-3">
      {readAgain && (
        <Alert tone="info">
          <p>{t("list.readAgain")}</p>
        </Alert>
      )}
      {rows.length > 0 ? (
        <ol
          aria-labelledby={headingId}
          className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white shadow-sm"
        >
          {rows.map((row) => (
            <ListingRow key={row.listingId} row={row} />
          ))}
        </ol>
      ) : (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-slate-700 shadow-sm">{t(emptyKey)}</p>
      )}
      {nextCursor !== null &&
        (more === "failed" ? (
          <div className="space-y-3">
            <Alert tone="error">
              <p>{t("list.loadFailed")}</p>
            </Alert>
            <Button variant="secondary" onClick={() => onLoadMore(nextCursor)}>
              {t("list.retry")}
            </Button>
          </div>
        ) : (
          <Button variant="secondary" pending={more === "loading"} onClick={() => onLoadMore(nextCursor)}>
            {t("list.loadMore")}
          </Button>
        ))}
      {hasMore && nextCursor === null && (
        <div className="space-y-1 text-sm text-slate-600">
          <p>{t("list.windowNotice")}</p>
          <p>{t("list.windowFilters")}</p>
        </div>
      )}
    </div>
  );
}

function ListingRow({ row }: { row: ListingListRow }) {
  const t = useTranslations("ListingPublish");
  const format = useFormatter();
  const formatted = (value: string, options: typeof DAY_FORMAT | typeof DATE_FORMAT) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : format.dateTime(date, options);
  };

  return (
    <li className="space-y-2 p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link href={row.href} prefetch={false} className={LINK_CLASS}>
          {row.code}
        </Link>
        <Badge>{t(row.stateKey)}</Badge>
        <Badge tone={row.shownKey === "list.shown" ? "info" : "neutral"}>{t(row.shownKey)}</Badge>
        {row.badgeKeys.map((badgeKey) => (
          <Badge key={badgeKey} tone={badgeKey === "list.takedownMarked" ? "danger" : "warning"}>
            {t(badgeKey)}
          </Badge>
        ))}
      </div>
      {row.lines.length > 0 && (
        <ul className="space-y-0.5 text-sm text-slate-700">
          {row.lines.map((line, index) => (
            <li key={`${index}:${line.key}`} className="break-words">
              {t(line.key)}
              {line.kind === "reason" && line.groupKeys.length > 0 && (
                <ul className="mt-0.5 list-disc space-y-0.5 pl-6 text-slate-600">
                  {line.groupKeys.map((groupKey, groupIndex) => (
                    <li key={`${groupIndex}:${groupKey}`}>{t(groupKey)}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
        <span>
          {row.agreementEndDate === null
            ? t("list.noAgreementEnd")
            : t("list.agreementEnds", { date: formatted(row.agreementEndDate, DAY_FORMAT) })}
        </span>
        <span>{t("list.created", { date: formatted(row.createdAt, DATE_FORMAT) })}</span>
        <Link
          href={listingHistoryPath(row.listingId)}
          prefetch={false}
          aria-label={t("list.historyOf", { code: row.code })}
          className={LINK_CLASS}
        >
          {t("list.history")}
        </Link>
      </div>
    </li>
  );
}
