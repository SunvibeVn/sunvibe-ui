"use client";

import { useFormatter, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { UnsureOutcome } from "@/features/lead-shared";
import { useUnsureAnswer } from "@/features/lead-shared/client";

import type { ArchiveOutcome } from "../lib/archive-flow";
import { type ArchiveModel, archiveModel } from "../lib/archive-model";
import type { ListingKey } from "../lib/revision-text";
import { pageRead } from "../lib/unsure-state";
import { getListingArchive } from "../services/archive-api";

import { ArchiveDialog } from "./archive-dialog";
import { UnsureNotice } from "./unsure-notice";

/** An instant on the staff page, as the listing page formats its times (the workspace provider sets the zone). */
const TIME_FORMAT = { dateStyle: "medium", timeStyle: "short" } as const;

/** What the section shows and the read it answered (`refresh` and own attempt), so a re-read keeps it until it answers. */
type Shown = { model: ArchiveModel; read: string };

/**
 * "Archive" on the listing page (listing-publish US-9 AC-2, AC-3, spec section 6, E06S9-D4, D12, D14): whether and why
 * the listing is archived (the sentences of the archive read's answer, a person's group and private note as text), or
 * "Archive this listing" where the read's hint offers it, which opens the archive dialog with the listing read's data
 * version. It reads on mount, on "Try again" and on each re-read of the page (`refresh`), keeping what it shows until the
 * answer, and holds the command while the page reads the listing again. After a 200 the page reads again; a 403, 404 or
 * 409 `LISTING_ARCHIVED` closes the dialog with its sentence and reads again; a 409 `CONCURRENT_MODIFICATION` keeps the
 * dialog with its values and reads again. After an outcome nobody knows the page reads again before another send, and the
 * dialog goes with a sentence when the archive is no longer offered (SV-523). No text is a bare state label
 * (E06S8-D14). The server decides the archive.
 */
export function ListingArchiveSection({
  listingId,
  dataVersion,
  listingRereading,
  refresh,
  onListingChanged,
  onUnknown,
}: {
  listingId: string;
  /** The listing read's data version; the archive sends it back (listing BR-3). */
  dataVersion: number;
  /** The page reads the listing again: its data version may be old, so the archive waits. */
  listingRereading: boolean;
  /** The page's re-read counter: each change reads the section again. */
  refresh: number;
  /** The page reads the listing again (`reread("revision")`). */
  onListingChanged: () => void;
  /** After an outcome nobody knows: the page reads again, and answers whether it could (SV-523). */
  onUnknown: () => Promise<boolean>;
}) {
  const t = useTranslations("ListingPublish");
  const format = useFormatter();
  const headingId = useId();
  const [shown, setShown] = useState<Shown | null>(null);
  /** Moves for "Try again". */
  const [attempt, setAttempt] = useState(0);
  /** The sentence of the last refusal that closed the dialog, until a re-read the section did not ask for. */
  const [answerKey, setAnswerKey] = useState<ListingKey | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  /** The dialog was closed while nobody knew its outcome and the page could not be read: held until "Reload" has read. */
  const [leftUnread, setLeftUnread] = useState<UnsureOutcome | null>(null);
  /** Set when this section asked for the next read, whose answer then keeps the refusal's sentence on screen. */
  const asked = useRef(false);
  /** Whether the read on its way leaves the answer on screen: this section asked for it, or a command answered after it began. */
  const keepAnswer = useRef(false);
  /** Nobody knows the outcome of the last archive, and this section has not been read since. */
  const unsureArchive = useRef(false);
  const answerRef = useRef<HTMLDivElement>(null);
  const requested = `${refresh}:${attempt}`;

  // A layout effect, in the commit that draws the re-read: a later one could run after a command's answer arrived and
  // take `asked` for this re-read, and the section's own re-read would then drop that sentence.
  useLayoutEffect(() => {
    let dropped = false;
    keepAnswer.current = asked.current;
    asked.current = false;
    const read = `${refresh}:${attempt}`;
    void getListingArchive(listingId).then((result) => {
      if (dropped) return;
      const next = archiveModel(result);
      // A failed re-read keeps what is shown, as the page does; the next command answers if the data version is old.
      setShown((current) =>
        current !== null && (current.model.kind === "archived" || current.model.kind === "unarchived") && next.kind === "error"
          ? { model: current.model, read }
          : { model: next, read },
      );
      if (!keepAnswer.current) setAnswerKey(null);
      if (next.kind === "error") return;
      setLeftUnread(keepAnswer.current ? pageRead : null);
      if (next.kind === "none" || next.kind === "archived" || (next.kind === "unarchived" && !next.mayArchive)) {
        setDialogOpen(false);
        if (unsureArchive.current) {
          keepAnswer.current = true;
          setLeftUnread(null);
          setAnswerKey("unsure.unknown");
        }
      }
      unsureArchive.current = false;
    });
    return () => {
      dropped = true;
    };
  }, [listingId, refresh, attempt]);

  // A refusal's sentence takes the focus, so a screen reader hears it, after the dialog gives the focus back.
  useEffect(() => {
    if (answerKey !== null) answerRef.current?.focus();
  }, [answerKey]);

  const askListing = () => {
    asked.current = true;
    onListingChanged();
  };
  const rereadUnknown = () => {
    unsureArchive.current = true;
    asked.current = true;
    return onUnknown();
  };
  const unsure = useUnsureAnswer(leftUnread, rereadUnknown);
  useEffect(() => {
    if (leftUnread !== null) answerRef.current?.focus();
  }, [leftUnread]);

  const model: ArchiveModel = shown?.model ?? { kind: "loading" };
  if (model.kind === "none" || (model.kind === "unarchived" && !model.mayArchive && answerKey === null)) return null;

  const rereading = shown === null || shown.read !== requested;
  const held = rereading || listingRereading || unsure.held;

  /** Says a command's answer: a re-read drawn before it does not take it away. */
  const say = (next: ListingKey) => {
    keepAnswer.current = true;
    setAnswerKey(next);
  };
  const retry = () => {
    setShown(null);
    setAttempt((count) => count + 1);
  };
  /** The dialog's answer: a 200 closes it and reads the page again; a refusal that closes it is said here. */
  const answered = (outcome: ArchiveOutcome) => {
    switch (outcome.kind) {
      case "done":
        setDialogOpen(false);
        setAnswerKey(null);
        askListing();
        break;
      case "sentence":
        setDialogOpen(false);
        say(outcome.sentenceKey);
        askListing();
        break;
      case "reread":
        // The dialog keeps the values and its sentence; the page reads the new data version.
        askListing();
        break;
      default:
        break;
    }
  };
  const closeDialog = () => {
    setDialogOpen(false);
    if (!unsureArchive.current) return;
    setAnswerKey(null);
    setLeftUnread({ kind: "unknown", read: false });
  };
  const time = (instant: string) => format.dateTime(new Date(instant), TIME_FORMAT);

  let body: ReactNode;
  switch (model.kind) {
    case "loading":
      body = (
        <p role="status" className="text-sm text-slate-500">
          {t("archive.loading")}
        </p>
      );
      break;
    case "error":
      body = (
        <div className="space-y-2">
          <Alert tone="error">
            <p>{t("archive.loadError")}</p>
          </Alert>
          <Button variant="secondary" className="px-4 py-2" onClick={retry}>
            {t("archive.retry")}
          </Button>
        </div>
      );
      break;
    case "archived":
      body = (
        <div className="space-y-2 text-sm text-slate-700">
          {model.sentences.map((sentence) => (
            <p key={sentence.key} className={sentence.time === undefined ? "font-medium text-slate-900" : undefined}>
              {sentence.time === undefined ? t(sentence.key) : t(sentence.key, { time: time(sentence.time) })}
            </p>
          ))}
          {(model.groupKey !== null || model.note !== null) && (
            <dl className="space-y-1">
              {model.groupKey !== null && (
                <div>
                  <dt className="text-slate-500">{t("archive.reason")}</dt>
                  <dd>{t(model.groupKey)}</dd>
                </div>
              )}
              {model.note !== null && (
                <div>
                  <dt className="text-slate-500">{t("archive.note")}</dt>
                  <dd className="whitespace-pre-wrap break-words">{model.note}</dd>
                </div>
              )}
            </dl>
          )}
        </div>
      );
      break;
    case "unarchived":
      body = model.mayArchive && (
        <div>
          <Button
            variant="secondary"
            className="px-4 py-2"
            disabled={held}
            onClick={() => {
              setLeftUnread(null);
              setDialogOpen(true);
            }}
          >
            {t("archive.open")}
          </Button>
          {dialogOpen && (
            <ArchiveDialog
              listingId={listingId}
              dataVersion={dataVersion}
              held={held}
              open
              onClose={closeDialog}
              onDone={answered}
              onUnknown={rereadUnknown}
            />
          )}
        </div>
      );
      break;
  }

  return (
    <section aria-labelledby={headingId} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 id={headingId} className="text-base font-semibold text-slate-900">
        {t("archive.title")}
      </h2>
      {answerKey !== null && (
        <div ref={answerRef} tabIndex={-1} className="focus:outline-none">
          <Alert tone="error">
            <p>{t(answerKey)}</p>
          </Alert>
        </div>
      )}
      {answerKey === null && <UnsureNotice ref={answerRef} answer={unsure} />}
      {body}
    </section>
  );
}
