"use client";

import { useFormatter, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { rereadAfter, type UnsureOutcome } from "@/features/lead-shared";
import { useUnsureAnswer } from "@/features/lead-shared/client";

import type { StopOutcome } from "../lib/pause-flow";
import { runResumption } from "../lib/resumption-flow";
import type { ListingKey } from "../lib/revision-text";
import { dialogStands, type StopModel, stopModel } from "../lib/stop-model";
import { pageRead } from "../lib/unsure-state";
import { getListingStops, resumeListing } from "../services/stop-api";

import { ReinstatementDialog } from "./reinstatement-dialog";
import { StopReasonDialog } from "./stop-reason-dialog";
import { UnsureNotice } from "./unsure-notice";
import { useAwaitedRead } from "./use-awaited-read";

/** An instant on the staff page, as the listing page formats its times (the workspace provider sets the zone). */
const TIME_FORMAT = { dateStyle: "medium", timeStyle: "short" } as const;

/** What the section shows and the read it answered (`refresh` and own attempt), so a re-read keeps it until it answers. */
type Shown = { model: StopModel; read: string };

type Command = "pause" | "resume" | "takedown" | "reinstate";

/** The answer of the last command, until the next one or a re-read the section did not ask for. */
type Answer = { kind: "done"; sentenceKey: ListingKey; wentLiveRevisionNo: number | null } | { kind: "refused"; sentenceKey: ListingKey };

const DONE_KEYS: Record<Command, ListingKey> = {
  pause: "stops.answers.paused",
  resume: "stops.answers.resumed",
  takedown: "stops.answers.takenDown",
  reinstate: "stops.answers.reinstated",
};

/** One open record: its sentence and its private note, as text only (listing BR-2). */
function StopRecord({ sentence, note }: { sentence: string; note: string }) {
  const t = useTranslations("ListingPublish");
  return (
    <div className="space-y-1">
      <p className="font-medium text-slate-900">{sentence}</p>
      <dl>
        <dt className="text-slate-500">{t("stops.note")}</dt>
        <dd className="whitespace-pre-wrap break-words">{note}</dd>
      </dl>
    </div>
  );
}

/**
 * "Pause and urgent unpublish" on the listing page (listing-publish US-8, spec section 6, E06S8-D10, D14): what stops
 * the listing (its open pause and takedown, each with its reason, time and private note), the state a reinstatement
 * returns it to, and the commands the controls read's hints allow: "Pause", "Resume" with an inline confirmation,
 * "Urgently unpublish", and "Reinstate" or the reasons the viewer may not. It reads on mount, on "Try again" and on each
 * re-read of the page (`refresh`), keeping what it shows until the answer, and holds its commands meanwhile, since the
 * read's data version is the one they send. After a 200 it says so and the page reads again (header, "Publication" and
 * this section). After an outcome nobody knows the page reads again before a command may be sent again, and a dialog whose
 * command is no longer offered then goes with a sentence (SV-523). No text is a bare state label: E2E tests find the
 * header's state by its exact text. The hints are hints: the server decides every command.
 */
export function ListingStopSection({
  listingId,
  refresh,
  onListingChanged,
}: {
  listingId: string;
  /** The page's re-read counter: each change reads the section again. */
  refresh: number;
  /** The page reads the listing again (`reread("revision")`). */
  onListingChanged: () => void;
}) {
  const t = useTranslations("ListingPublish");
  const format = useFormatter();
  const headingId = useId();
  const [shown, setShown] = useState<Shown | null>(null);
  /** Moves for "Try again". */
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);
  /** The dialog on screen, if any. */
  const [dialog, setDialog] = useState<"pause" | "takedown" | "reinstate" | null>(null);
  /** "Resume this listing? …" is asked. */
  const [confirming, setConfirming] = useState(false);
  const [resuming, setResuming] = useState(false);
  /**
   * The last resume ended with a busy server or with an outcome nobody knows, or a dialog whose outcome nobody knows was
   * closed while the page could not be read: the section says it and holds its commands until "Reload" has read.
   */
  const [unsureOutcome, setUnsureOutcome] = useState<UnsureOutcome | null>(null);
  /** The dialog whose command ended so, until the page was read. */
  const unsureDialog = useRef<{ command: "pause" | "takedown" | "reinstate"; sentOn: StopModel } | null>(null);
  const reads = useAwaitedRead();
  /** Set while the resume runs: a second press meanwhile sends nothing. */
  const sending = useRef(false);
  /** Set when this section asked for the next read, whose answer then keeps the command's answer on screen. */
  const asked = useRef(false);
  /** Whether the read on its way leaves the answer on screen: this section asked for it, or a command answered after it began. */
  const keepAnswer = useRef(false);
  const answerRef = useRef<HTMLDivElement>(null);
  const requested = `${refresh}:${attempt}`;
  const askListing = () => {
    asked.current = true;
    onListingChanged();
  };
  const unsure = useUnsureAnswer(unsureOutcome, () => reads.ask(askListing));

  // A layout effect, in the commit that draws the re-read: a later one could run after a command's answer arrived and
  // take `asked` for this re-read, and the section's own re-read would then drop that answer.
  useLayoutEffect(() => {
    let dropped = false;
    keepAnswer.current = asked.current;
    asked.current = false;
    const read = `${refresh}:${attempt}`;
    const heard = reads.begin();
    void getListingStops(listingId).then((result) => {
      if (dropped) return;
      const next = stopModel(result);
      // A failed re-read keeps what is shown, as the page does; the next command answers if the data version is old.
      setShown((current) =>
        current !== null && (current.model.kind === "ready" || current.model.kind === "archived") && next.kind === "error"
          ? { model: current.model, read }
          : { model: next, read },
      );
      const unread = next.kind === "error";
      if (!keepAnswer.current) {
        setAnswer(null);
        if (!unread) setUnsureOutcome(null);
      } else if (!unread) setUnsureOutcome(pageRead);
      if (next.kind === "none" || next.kind === "archived") {
        setDialog(null);
        setConfirming(false);
      }
      if (!unread && unsureDialog.current !== null) {
        if (!dialogStands(unsureDialog.current.sentOn, next, unsureDialog.current.command)) {
          setDialog(null);
          keepAnswer.current = true;
          setAnswer({ kind: "refused", sentenceKey: "unsure.unknown" });
        }
        unsureDialog.current = null;
      }
      heard(!unread);
    });
    return () => {
      dropped = true;
    };
  }, [listingId, refresh, attempt, reads]);

  // An answer takes the focus, so a screen reader hears it: after the dialog's own clean-up gives it back to its opener.
  useEffect(() => {
    if (answer !== null || unsureOutcome !== null) answerRef.current?.focus();
  }, [answer, unsureOutcome]);

  const model: StopModel = shown?.model ?? { kind: "loading" };
  if (model.kind === "none") return null;

  const rereading = shown === null || shown.read !== requested;
  const held = rereading || resuming || unsure.held;

  /** Says a command's answer: a re-read drawn before it does not take it away. */
  const say = (next: Answer) => {
    keepAnswer.current = true;
    setUnsureOutcome(null);
    setAnswer(next);
  };
  const retry = () => {
    setShown(null);
    setAttempt((count) => count + 1);
  };
  /** A command's answer: a 200 closes the dialog and reads the page again; a refusal the dialog cannot keep is said here. */
  const answered = (command: Command, outcome: StopOutcome) => {
    switch (outcome.kind) {
      case "done":
        setDialog(null);
        setConfirming(false);
        say({ kind: "done", sentenceKey: DONE_KEYS[command], wentLiveRevisionNo: outcome.wentLiveRevisionNo });
        askListing();
        break;
      case "sentence":
        // A dialog keeps the values and its sentence when they can be sent again; else the section says it.
        if (command === "resume" || !outcome.keepValues) {
          setDialog(null);
          setConfirming(false);
          say({ kind: "refused", sentenceKey: outcome.sentenceKey });
        }
        if (outcome.reread) askListing();
        break;
      case "notIndependent":
        // The dialog lists the reasons; the section reads its hints again.
        askListing();
        break;
      case "fields":
        // The resume has no field: an entry it cannot show.
        setConfirming(false);
        say({ kind: "refused", sentenceKey: "stops.answers.failed" });
        break;
      case "silent":
        break;
    }
  };
  const rereadForDialog = (command: "pause" | "takedown" | "reinstate") => {
    unsureDialog.current ??= { command, sentOn: model };
    return reads.ask(askListing);
  };
  const closeDialog = () => {
    setDialog(null);
    if (unsureDialog.current === null) return;
    unsureDialog.current = null;
    setAnswer(null);
    setUnsureOutcome({ kind: "unknown", read: false });
  };
  const resume = async (dataVersion: number) => {
    if (sending.current) return;
    sending.current = true;
    setResuming(true);
    setAnswer(null);
    setUnsureOutcome(null);
    const outcome = await rereadAfter(await runResumption({ resume: resumeListing }, { listingId, dataVersion }), () => reads.ask(askListing));
    sending.current = false;
    setResuming(false);
    if (outcome.kind === "busy" || outcome.kind === "unknown") {
      setConfirming(false);
      keepAnswer.current = true;
      setUnsureOutcome(outcome);
    } else {
      answered("resume", outcome);
    }
  };
  const time = (instant: string) => format.dateTime(new Date(instant), TIME_FORMAT);

  let body: ReactNode;
  switch (model.kind) {
    case "loading":
      body = (
        <p role="status" className="text-sm text-slate-500">
          {t("stops.loading")}
        </p>
      );
      break;
    case "error":
      body = (
        <div className="space-y-2">
          <Alert tone="error">
            <p>{t("stops.loadError")}</p>
          </Alert>
          <Button variant="secondary" className="px-4 py-2" onClick={retry}>
            {t("stops.retry")}
          </Button>
        </div>
      );
      break;
    case "archived":
      body = (
        <div className="space-y-4 text-sm text-slate-700">
          {answer?.kind === "refused" && answer.sentenceKey === "unsure.unknown" ? (
            <div ref={answerRef} tabIndex={-1} className="focus:outline-none">
              <Alert tone="error">
                <p>{t(answer.sentenceKey)}</p>
              </Alert>
            </div>
          ) : (
            <UnsureNotice ref={answerRef} answer={unsure} />
          )}
          <p>{t("stops.archived")}</p>
        </div>
      );
      break;
    case "ready": {
      const { pause, takedown, dataVersion } = model;
      let notice: ReactNode = null;
      if (answer?.kind === "done") {
        notice = (
          <Alert tone="success">
            <p>{t(answer.sentenceKey)}</p>
            {answer.wentLiveRevisionNo !== null && <p>{t("stops.answers.wentLive", { revisionNo: answer.wentLiveRevisionNo })}</p>}
          </Alert>
        );
      } else if (answer?.kind === "refused") {
        notice = (
          <Alert tone="error">
            <p>{t(answer.sentenceKey)}</p>
          </Alert>
        );
      }
      body = (
        <div className="space-y-4 text-sm text-slate-700">
          {notice !== null && (
            <div ref={answerRef} tabIndex={-1} className="focus:outline-none">
              {notice}
            </div>
          )}
          {notice === null && <UnsureNotice ref={answerRef} answer={unsure} />}
          {model.sentenceKey !== null && <p>{t(model.sentenceKey)}</p>}
          {takedown !== null && (
            <StopRecord sentence={t("stops.takenDownSince", { time: time(takedown.takenDownAt), reason: t(takedown.reasonKey) })} note={takedown.note} />
          )}
          {pause !== null && <StopRecord sentence={t("stops.pausedSince", { time: time(pause.pausedAt), reason: t(pause.reasonKey) })} note={pause.note} />}
          {takedown !== null && <p>{t(takedown.returnKey)}</p>}
          {!model.mayReinstate && model.notEligibleKeys.length > 0 && (
            <div className="space-y-1">
              <p>{t("stops.notEligible")}</p>
              <ul className="list-disc space-y-0.5 pl-5">
                {model.notEligibleKeys.map((key, index) => (
                  <li key={`${index}:${key}`}>{t(key)}</li>
                ))}
              </ul>
            </div>
          )}
          {confirming ? (
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p>{t("stops.resumeConfirm")}</p>
              <div className="flex flex-wrap gap-2">
                <Button className="px-4 py-2" pending={resuming} disabled={held} onClick={() => void resume(dataVersion)}>
                  {t("stops.actions.resume")}
                </Button>
                <Button variant="secondary" className="px-4 py-2" disabled={resuming} onClick={() => setConfirming(false)}>
                  {t("stops.actions.keepPaused")}
                </Button>
              </div>
            </div>
          ) : (
            (model.mayPause || model.mayResume || model.mayTakeDown || model.mayReinstate) && (
              <div className="flex flex-wrap gap-2">
                {model.mayPause && (
                  <Button variant="secondary" className="px-4 py-2" disabled={held} onClick={() => setDialog("pause")}>
                    {t("stops.actions.pause")}
                  </Button>
                )}
                {model.mayResume && (
                  <Button variant="secondary" className="px-4 py-2" disabled={held} onClick={() => setConfirming(true)}>
                    {t("stops.actions.resume")}
                  </Button>
                )}
                {model.mayTakeDown && (
                  <Button variant="secondary" className="px-4 py-2" disabled={held} onClick={() => setDialog("takedown")}>
                    {t("stops.actions.takeDown")}
                  </Button>
                )}
                {model.mayReinstate && (
                  <Button variant="secondary" className="px-4 py-2" disabled={held} onClick={() => setDialog("reinstate")}>
                    {t("stops.actions.reinstate")}
                  </Button>
                )}
              </div>
            )
          )}
          {(dialog === "pause" || dialog === "takedown") && (
            <StopReasonDialog
              key={dialog}
              kind={dialog}
              listingId={listingId}
              dataVersion={dataVersion}
              held={rereading}
              open
              onClose={closeDialog}
              onDone={(outcome) => answered(dialog, outcome)}
              onUnknown={() => rereadForDialog(dialog)}
            />
          )}
          {dialog === "reinstate" && takedown !== null && (
            <ReinstatementDialog
              listingId={listingId}
              dataVersion={dataVersion}
              takedown={takedown}
              mayReinstate={model.mayReinstate}
              notEligibleKeys={model.notEligibleKeys}
              liveRevisionNo={model.liveRevisionNo}
              approvedRevisionNo={model.approvedRevisionNo}
              held={rereading}
              open
              onClose={closeDialog}
              onDone={(outcome) => answered("reinstate", outcome)}
              onUnknown={() => rereadForDialog("reinstate")}
            />
          )}
        </div>
      );
      break;
    }
  }

  return (
    <section aria-labelledby={headingId} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 id={headingId} className="text-base font-semibold text-slate-900">
        {t("stops.title")}
      </h2>
      {body}
    </section>
  );
}
