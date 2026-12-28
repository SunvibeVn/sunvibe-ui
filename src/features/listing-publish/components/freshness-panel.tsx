"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ApiResult } from "@/features/auth/client";
import type { UnsureOutcome } from "@/features/lead-shared";
import { useUnsureAnswer } from "@/features/lead-shared/client";

import { freshnessPanelModel } from "../lib/freshness-model";
import type { ListingChange } from "../lib/freshness-record-flow";
import { pageRead } from "../lib/unsure-state";
import { getListingFreshness } from "../services/freshness-api";
import type { ListingFreshness } from "../types";

import { FreshnessRecordForm } from "./freshness-record-form";
import { UnsureNotice } from "./unsure-notice";
import { useAwaitedRead } from "./use-awaited-read";

type FreshnessPanelProps = {
  listingId: string;
  /** The listing's data version the page read last, which a record sends back. */
  dataVersion: number;
  /** The assigned Sale of a listing that is not archived: a hint, the server decides every record. */
  viewerMayRecord: boolean;
  /** The agreement's page, where E05's termination "The unit is let" is recorded (E06S3-D11). */
  agreementHref: string;
  /** The page's listing re-read has not answered: "Save contact" waits for the new data version. */
  listingRereading: boolean;
  /** What a record or a read means for the listing; the page decides its re-read (E06S3-D12, P8). */
  onListingChanged: (change: ListingChange) => void;
  /** After a record whose outcome nobody knows: the page reads the listing again, and answers whether it could (SV-523). */
  onUnknown: () => Promise<boolean>;
  /** A contact sent from this page may be stored at a later data version than the one read (SV-523). */
  contactUnsure?: boolean;
};

const LINK_CLASS =
  "font-semibold text-violet-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600";

/**
 * "Freshness" on the listing page (listing-publish US-6 AC-1, AC-2, AC-6, spec section 6): the latest valid
 * confirmation with the day reconfirmation is due and the last valid day, their flags, and the latest contact with
 * its answers and its private note, shown as text only. A latest "No longer available" shows the prompt to record
 * E05's termination on the agreement. The assigned Sale records a contact inline; after a record the panel reads
 * again. After an outcome nobody knows the page and the panel read again, and a new record closes the form with a
 * sentence, since a second one would be recorded too (SV-523). It reads on mount, after a record and on "Try again"; a
 * 404 shows nothing and asks the page to read the listing again. Nothing here is public, and the panel repeats none of
 * the revision panel's or the page's texts.
 */
export function FreshnessPanel({
  listingId,
  dataVersion,
  viewerMayRecord,
  agreementHref,
  listingRereading,
  onListingChanged,
  onUnknown,
  contactUnsure = false,
}: FreshnessPanelProps) {
  const t = useTranslations("ListingPublish");
  const headingId = useId();
  const [read, setRead] = useState<ApiResult<ListingFreshness> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [recording, setRecording] = useState(false);
  /** A record nobody knows the outcome of closed its form: the panel says to check it. */
  const [unsure, setUnsure] = useState(false);
  const unsureRef = useRef<HTMLDivElement>(null);
  /**
   * The newest contact before a record nobody knows the outcome of. It may be stored after the read that followed it, so
   * every later read is compared too: a contact read since closes the form.
   */
  const [before, setBefore] = useState<{ recordedAt: string | undefined } | null>(null);
  /** The listing's data version the contacts on screen were read for. */
  const [readFor, setReadFor] = useState<number | null>(null);
  /** That read brought a contact the open form had not seen: it stays, with what was typed, and the panel says so. */
  const [recordedMeanwhile, setRecordedMeanwhile] = useState(false);
  /** That read failed: what is shown and typed stays, with "Try again". */
  const [rereadFailed, setRereadFailed] = useState(false);
  const reads = useAwaitedRead();
  /** Nobody knows the outcome of the last record, and this panel has not been read since. */
  const unread = useRef(false);
  /** The next read holds the contact this panel has just stored: a form opened meanwhile stays. */
  const ownStored = useRef(false);
  /** The read under way is the one the record asked for, after the listing's. */
  const forRecord = useRef(false);
  /** The form was closed while that was so: no contact may be recorded until "Reload" has read. */
  const [leftUnread, setLeftUnread] = useState<UnsureOutcome | null>(null);

  const typing = recording && viewerMayRecord;

  const answered = useEffectEvent((result: ApiResult<ListingFreshness>, version: number) => {
    const gone = !result.ok && result.kind === "http" && result.status === 404;
    // The one 404 of an unknown or out-of-scope listing: the page reads the listing again (E06S3-D12).
    if (gone) onListingChanged("gone");
    // A read that fails keeps what is shown and typed, except the one after a stored contact: what is shown is old then.
    const failed = !result.ok && (result.kind === "http" || result.kind === "network") && !gone;
    if (failed && read?.ok === true && (unread.current || !ownStored.current)) {
      setRereadFailed(!unread.current);
      return;
    }
    setRead(result);
    setReadFor(version);
    setRereadFailed(false);
    if (!result.ok) return;
    if (forRecord.current) {
      forRecord.current = false;
      unread.current = false;
      setLeftUnread(pageRead);
    }
    const newest = result.data.latest?.recordedAt;
    // The refusal of a data version keeps what was typed (E06S3-D12); what is there now may be the same contact.
    if (typing && !ownStored.current && read?.ok === true && newest !== read.data.latest?.recordedAt) setRecordedMeanwhile(true);
    ownStored.current = false;
    if (before !== null && newest !== before.recordedAt) {
      unread.current = false;
      setBefore(null);
      setRecording(false);
      setLeftUnread(null);
      setUnsure(true);
    }
  });

  // While a form is open, or once a contact was sent, the contacts are read again for each new data version of the
  // listing: one stored late shows before another is saved. "Save contact" waits for that read once a contact was sent,
  // or when the read failed.
  const version = typing || contactUnsure ? dataVersion : (readFor ?? dataVersion);
  const behind = (contactUnsure || rereadFailed) && read?.ok === true && readFor !== version;
  useEffect(() => {
    let dropped = false;
    const heard = reads.begin();
    void getListingFreshness(listingId).then((result) => {
      if (dropped) return;
      answered(result, version);
      heard(result.ok);
    });
    return () => {
      dropped = true;
    };
  }, [listingId, attempt, version, reads]);

  // The form goes with the right to record; after an outcome nobody knows the panel says why.
  const unsureShown = unsure || (before !== null && recording && !viewerMayRecord);
  // The sentence takes the focus of the form that went, never that of a person who works elsewhere on the page.
  useEffect(() => {
    const free = document.activeElement === null || document.activeElement === document.body;
    if (free && (unsureShown || leftUnread !== null)) unsureRef.current?.focus();
  }, [unsureShown, leftUnread]);

  const retry = () => {
    setRead(null);
    setAttempt((count) => count + 1);
  };
  // A record answered: the form closes and the panel reads again, keeping what it shows until the answer.
  const recorded = () => {
    ownStored.current = true;
    setBefore(null);
    setRecording(false);
    setAttempt((count) => count + 1);
  };

  // The listing first: a record that lands after it is refused by the data version, one that landed before shows here.
  const rereadUnknown = async () => {
    unread.current = true;
    setBefore((current) => current ?? { recordedAt: read?.ok === true ? read.data.latest?.recordedAt : undefined });
    forRecord.current = false;
    if (!(await onUnknown())) return false;
    forRecord.current = true;
    return reads.ask(() => setAttempt((count) => count + 1));
  };

  const left = useUnsureAnswer(leftUnread, rereadUnknown);
  const closeForm = () => {
    setRecording(false);
    if (unread.current) setLeftUnread({ kind: "unknown", read: false });
  };

  const model = read === null ? null : freshnessPanelModel(read);
  if (model?.kind === "hidden" || model?.kind === "not-found") return null;

  const record =
    viewerMayRecord &&
    (recording ? (
      <FreshnessRecordForm
        listingId={listingId}
        dataVersion={dataVersion}
        agreementHref={agreementHref}
        listingRereading={listingRereading || behind}
        onDone={recorded}
        onCancel={closeForm}
        onListingChanged={onListingChanged}
        onUnknown={rereadUnknown}
      />
    ) : (
      <Button
        className="px-4 py-2"
        disabled={left.held}
        onClick={() => {
          setUnsure(false);
          setRecordedMeanwhile(false);
          setLeftUnread(null);
          setRecording(true);
        }}
      >
        {t("freshness.record")}
      </Button>
    ));

  let body;
  if (model === null) {
    body = (
      <p role="status" className="text-sm text-slate-500">
        {t("freshness.loading")}
      </p>
    );
  } else if (model.kind === "error") {
    body = (
      <div className="space-y-2">
        <Alert tone="error">
          <p>{t("freshness.loadFailed")}</p>
        </Alert>
        <Button variant="secondary" className="px-4 py-2" onClick={retry}>
          {t("freshness.retry")}
        </Button>
      </div>
    );
  } else if (model.kind === "empty") {
    body = <p className="text-sm text-slate-700">{t("freshness.none")}</p>;
  } else {
    const { latest } = model;
    body = (
      <div className="space-y-3">
        <div className="space-y-1 text-sm text-slate-900">
          <p className="font-medium">
            {model.confirmedOn === null ? t("freshness.noValid") : t("freshness.lastValid", { date: model.confirmedOn })}
          </p>
          {model.reconfirmFrom !== null && (
            <p className="flex flex-wrap items-center gap-2">
              <span>{t("freshness.reconfirmFrom", { date: model.reconfirmFrom })}</span>
              {model.reconfirmationDue && <Badge tone="warning">{t("freshness.due")}</Badge>}
            </p>
          )}
          {model.validThrough !== null && (
            <p className="flex flex-wrap items-center gap-2">
              <span>{t("freshness.validThrough", { date: model.validThrough })}</span>
              {model.deadlinePassed && <Badge tone="danger">{t("freshness.expired")}</Badge>}
            </p>
          )}
        </div>
        <div className="space-y-1 text-sm text-slate-700">
          <p>{t("freshness.latest", { date: latest.date, channel: t(latest.channelKey), outcome: t(latest.outcomeKey) })}</p>
          {latest.answers !== null && (
            <>
              <p>{t("freshness.termsStillApply", { answer: t(latest.answers.termsStillApply ? "freshness.yes" : "freshness.no") })}</p>
              <p>{t("freshness.unitUnchanged", { answer: t(latest.answers.unitUnchanged ? "freshness.yes" : "freshness.no") })}</p>
            </>
          )}
          {!latest.valid && <p>{t("freshness.notValid")}</p>}
          {latest.note !== null && (
            <div>
              <p className="text-slate-500">{t("freshness.privateNote")}</p>
              <p className="whitespace-pre-line break-words text-slate-900">{latest.note}</p>
            </div>
          )}
        </div>
        {latest.prompt && (
          <p className="text-sm text-slate-700">
            {t("freshness.prompt")}{" "}
            <Link href={agreementHref} prefetch={false} className={LINK_CLASS}>
              {t("freshness.goToAgreement")}
            </Link>
          </p>
        )}
      </div>
    );
  }

  return (
    <section aria-labelledby={headingId} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 id={headingId} className="text-base font-semibold text-slate-900">
        {t("freshness.heading")}
      </h2>
      {unsureShown && (
        <div ref={unsureRef} tabIndex={-1} className="focus:outline-none">
          <Alert tone="info">
            <p>{t("unsure.unknown")}</p>
          </Alert>
        </div>
      )}
      <UnsureNotice ref={unsureRef} answer={left} />
      {recordedMeanwhile && typing && (
        <Alert tone="info">
          <p>{t("freshness.recordedMeanwhile")}</p>
        </Alert>
      )}
      {rereadFailed && (
        <div className="space-y-2">
          <Alert tone="error">
            <p>{t("freshness.loadFailed")}</p>
          </Alert>
          <Button variant="secondary" className="px-4 py-2" onClick={() => setAttempt((count) => count + 1)}>
            {t("freshness.retry")}
          </Button>
        </div>
      )}
      {body}
      {/* One place for the form, whatever the contacts say: the first contact read must not take what is typed. */}
      {model !== null && model.kind !== "error" && record}
    </section>
  );
}
