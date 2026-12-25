"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useEffectEvent, useId, useLayoutEffect, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ApiResult } from "@/features/auth/client";
import { LISTING_REVIEWS_PATH } from "@/features/workspace";

import { listingPath } from "../lib/listing-model";
import type { PhotoListRead } from "../lib/photo-model";
import { type DecisionFormValues, EMPTY_DECISION_FORM } from "../lib/review-decision-form";
import { type DecisionFormState, decisionFormStateOf, type ReviewDecisionOutcome } from "../lib/review-decision-flow";
import { rereadOutcome, type ReviewReady, reviewPageModel, revisionNoOf } from "../lib/revision-review-model";
import { type Phrase, phraseText } from "../lib/revision-text";
import { type CheckedState, checkedStateChanged, checkedStateOf } from "../lib/review-checks-state";
import { takedownMarkModel } from "../lib/takedown-mark-model";
import { getListingRevisionReview } from "../services/review-api";
import { getListingRevision } from "../services/revision-api";
import { getListingTakedownMarks } from "../services/takedown-api";
import type { ListingRevisionDetail, ListingRevisionReview, ListingTakedownMarks } from "../types";

import { EarlierListingsSection } from "./earlier-listings-section";
import { LiveDifferenceSection } from "./live-difference-section";
import { ReviewAnswerNotice } from "./review-answer-notice";
import { ReviewDecisionForm, type TakedownMarks } from "./review-decision-form";
import { ReviewPhotosSection } from "./review-photos-section";
import { RevisionContentSection } from "./revision-content-section";
import { TakedownMarkSection } from "./takedown-mark-section";
import { UnitLocationSection } from "./unit-location-section";
import { useRevisionPhotos } from "./use-revision-photos";

/** The two reads of the page and the attempt they were started for. */
type Reads = { review: ApiResult<ListingRevisionReview> | null; revision: ApiResult<ListingRevisionDetail> | null };

const NO_READS: Reads = { review: null, revision: null };

const LINK_CLASS =
  "inline-flex text-sm font-semibold text-violet-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600";

/** One section of the page: a region named by its own heading. */
function ReviewSection({ heading, children }: { heading: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 id={headingId} className="text-base font-semibold text-slate-900">
        {heading}
      </h2>
      {children}
    </section>
  );
}

function Lines({ lines }: { lines: Phrase[] }) {
  const t = useTranslations("ListingPublish");
  return (
    <ul className="space-y-0.5 text-sm text-slate-700">
      {lines.map((line, index) => (
        <li key={`${index}:${line.key}`} className="break-words">
          {phraseText(t, line)}
        </li>
      ))}
    </ul>
  );
}

/** "Agreement": E05's answer for the listing's unit and agreement (E06S4-D11, D13); E05's terms are its content. */
function AgreementSection({ agreement }: { agreement: ReviewReady["agreement"] }) {
  const t = useTranslations("ListingPublish");
  if (agreement === null) return <p className="text-sm text-slate-700">{t("review.agreement.noAnswer")}</p>;
  const answer = (yes: boolean) => t(yes ? "review.agreement.yes" : "review.agreement.no");
  return (
    <div className="space-y-3 text-sm text-slate-700">
      {agreement.allowed ? (
        <p>{t("review.agreement.allowed")}</p>
      ) : (
        <div className="space-y-1">
          <p>{t("review.agreement.notAllowed")}</p>
          <ul className="list-disc space-y-0.5 pl-5">
            {agreement.reasonKeys.map((key) => (
              <li key={key}>{t(key)}</li>
            ))}
          </ul>
        </div>
      )}
      <p>{agreement.endDate === null ? t("review.agreement.noEnd") : t("review.agreement.endsOn", { date: agreement.endDate })}</p>
      <p>{t("review.agreement.interiorPhotos", { answer: answer(agreement.interiorPhotos) })}</p>
      <p>{t("review.agreement.exteriorPhotos", { answer: answer(agreement.exteriorPhotos) })}</p>
      <div className="space-y-1">
        <h3 className="font-semibold text-slate-900">{t("review.agreement.termsInEffect")}</h3>
        {agreement.termsInEffect === null ? <p>{t("review.agreement.noTermsInEffect")}</p> : <Lines lines={agreement.termsInEffect} />}
      </div>
      {agreement.pending !== null && (
        <div className="space-y-1">
          <h3 className="font-semibold text-slate-900">{t("review.agreement.pending", { date: agreement.pending.startDate })}</h3>
          <Lines lines={agreement.pending.lines} />
        </div>
      )}
    </div>
  );
}

/**
 * The page once both reads answered: header, the answers of a decision, eligibility, content, the changes from the live
 * revision (read again on each `rereadAttempt`, E06-S6), the photos (E06-S13), the five sections of context, the takedown
 * mark and the earlier listings (`history`, E06-S9), and `decision` (the form) last.
 */
function ReviewBody({
  listingId,
  model,
  rereadAttempt,
  photos,
  notices,
  history,
  decision,
}: {
  listingId: string;
  model: ReviewReady;
  rereadAttempt: number;
  photos: PhotoListRead;
  notices: ReactNode;
  history: ReactNode;
  decision: ReactNode;
}) {
  const t = useTranslations("ListingPublish");
  const { unit, freshness } = model;
  return (
    <div className="space-y-4">
      <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <h1 className="break-words text-xl font-semibold text-slate-900">{t("review.heading", { code: model.code })}</h1>
        <p className="text-sm font-medium text-slate-900">
          {t("review.statusLine", { revisionNo: model.revisionNo, status: t(model.statusKey) })}
        </p>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <Link href={LISTING_REVIEWS_PATH} prefetch={false} className={LINK_CLASS}>
            {t("review.backToQueue")}
          </Link>
          <Link href={listingPath(listingId)} prefetch={false} className={LINK_CLASS}>
            {t("review.openListing")}
          </Link>
        </div>
      </div>
      {notices}
      {!model.mayDecide && (
        <Alert tone="info">
          <p>{t("review.notEligible")}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {model.reasonKeys.map((key) => (
              <li key={key}>{t(key)}</li>
            ))}
          </ul>
        </Alert>
      )}
      <ReviewSection heading={t("review.content")}>
        <RevisionContentSection screen={model.screen} />
      </ReviewSection>
      <LiveDifferenceSection listingId={listingId} revisionNo={model.revisionNo} rereadAttempt={rereadAttempt} photos={photos} />
      <ReviewPhotosSection listingId={listingId} photos={photos} />
      <ReviewSection heading={t("review.agreement.heading")}>
        <AgreementSection agreement={model.agreement} />
      </ReviewSection>
      <ReviewSection heading={t("review.termsCheck")}>
        <p className="text-sm text-slate-700">{t(model.termsMatchKey)}</p>
      </ReviewSection>
      <ReviewSection heading={t("review.unit.heading")}>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-slate-500">{t("review.unit.code")}</dt>
            <dd className="break-words text-slate-900">{unit.code ?? t("review.unit.notKnown")}</dd>
          </div>
          <div>
            <dt className="text-slate-500">{t("review.unit.ward")}</dt>
            <dd className="break-words text-slate-900">{unit.ward ?? t("review.unit.notKnown")}</dd>
          </div>
          <div>
            <dt className="text-slate-500">{t("review.unit.availability")}</dt>
            <dd className="text-slate-900">{unit.availabilityKey === null ? t("review.unit.notKnown") : t(unit.availabilityKey)}</dd>
          </div>
        </dl>
        {unit.availabilityDiffers && <p className="text-sm text-slate-700">{t("review.unit.availabilityDiffers")}</p>}
        {model.mayDecide && <UnitLocationSection listingId={listingId} revisionNo={model.revisionNo} />}
      </ReviewSection>
      <ReviewSection heading={t("review.freshness.heading")}>
        <div className="space-y-1 text-sm text-slate-700">
          {freshness.confirmedOn === null ? (
            <p>{t("review.freshness.noValid")}</p>
          ) : (
            <p>{t("review.freshness.latestValid", { date: freshness.confirmedOn })}</p>
          )}
          {freshness.validThrough !== null && (
            <p className="flex flex-wrap items-center gap-2">
              <span>{t("review.freshness.validThrough", { date: freshness.validThrough })}</span>
              {freshness.deadlinePassed && <Badge tone="danger">{t("review.freshness.expired")}</Badge>}
            </p>
          )}
          {freshness.validThrough === null && freshness.deadlinePassed && <Badge tone="danger">{t("review.freshness.expired")}</Badge>}
          {freshness.latestValid === false && <p>{t("review.freshness.notValid")}</p>}
        </div>
      </ReviewSection>
      <ReviewSection heading={t("review.checklist")}>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
          {model.checklist.map((item) => (
            <li key={item.code}>{t(item.key)}</li>
          ))}
        </ol>
      </ReviewSection>
      {history}
      {decision}
    </div>
  );
}

/** The model a re-read in place replaced the first one with, and whether that re-read failed. */
type Shown = { model: ReviewReady; rereadFailed: boolean };

/**
 * The review of one revision (listing-publish US-4 AC-2 to AC-5, spec section 6, E06S4-D11, D12, D17): both the review
 * read (eligibility, E05's answer, the terms check, the unit, the freshness, the checklist, the data version and the
 * listing's code) and the revision read (the content) start together, and the page shows nothing of either until both
 * answered. The real location is opened only on request, and only where the server says the reader may decide. The
 * revision number of the address is read only in canonical form; anything else is the 404 with no request.
 *
 * Where the reader may decide, the decision form follows. After a 200, a 403 `REVIEWER_NOT_INDEPENDENT` or a 409 both
 * reads run again in place: what is shown stays (no loading state) and the form waits until they answer; then the
 * form keeps what was chosen and typed exactly when the re-read says the reader may still decide, and sends the
 * re-read's data version. The ticks of the checks go when the re-read brings anything they are about in another state than
 * before (`checkedStateOf`): a tick says that the reviewer checked what is on screen (SV-485). An answer that removes the form keeps its sentence on the page; a failed re-read keeps what is shown, without the
 * form, with "Try again".
 *
 * The open takedown marks (listing-publish E06-S9, US-4 AC-2, AC-7, spec section 6, E06S9-D11, D14) are read once with
 * the review and again on each re-read in place, keeping the last answer until the next; "Takedown mark" shows that read
 * and the decision form takes its count and lines. While it is pending or failed the count is 0, so the form shows no
 * "Handling reason" and sends today's body: the server's 409 `TAKEDOWN_HANDLING_MISMATCH` is the backstop, and its
 * re-read reads the marks again: after that answer the form also waits for them (SV-347). "Earlier listings and
 * takedowns" reads on its own, on each re-read too.
 *
 * The page reads the revision's photo list once for all its sections (listing-publish E06-S13, spec section 6, E06S13-P14):
 * with the first reads and on each re-read in place, for "Photos", the added photos of the difference and the photos a
 * return names.
 */
export function RevisionReviewView({ listingId, revisionNo }: { listingId: string; revisionNo: string }) {
  const t = useTranslations("ListingPublish");
  const number = revisionNoOf(revisionNo);
  const [reads, setReads] = useState<Reads>(NO_READS);
  const [attempt, setAttempt] = useState(0);
  /** The last marks read's answer; null until one answered (or while "Try again" of its section reads again). */
  const [marksRead, setMarksRead] = useState<ApiResult<ListingTakedownMarks> | null>(null);
  /** Moves for the "Try again" of "Takedown mark". */
  const [marksAttempt, setMarksAttempt] = useState(0);
  /** The re-read in place the last marks answer belongs to. */
  const [marksAnsweredFor, setMarksAnsweredFor] = useState(0);
  /** Set by a 409 `TAKEDOWN_HANDLING_MISMATCH`: the marks on screen are old, so the form waits for their re-read too. */
  const [waitsForMarks, setWaitsForMarks] = useState(false);
  /** What a re-read in place answered last; null until one did. */
  const [shown, setShown] = useState<Shown | null>(null);
  /** Moves for each re-read in place; `rereading` until both its reads answered. */
  const [rereadAttempt, setRereadAttempt] = useState(0);
  const [rereading, setRereading] = useState(false);
  const [values, setValues] = useState<DecisionFormValues>(EMPTY_DECISION_FORM);
  /** What the checks were about before the re-read in place; null until there is one. */
  const [checkedBefore, setCheckedBefore] = useState<CheckedState | null>(null);
  /** A re-read took ticks off, and none was set since: the form says why. */
  const [checksAgain, setChecksAgain] = useState(false);
  /** The sentence of the last answer that asked for a re-read, shown by the page when the form is gone. */
  const [answer, setAnswer] = useState<DecisionFormState | null>(null);
  const [recorded, setRecorded] = useState(false);

  useEffect(() => {
    if (number === null) return;
    let dropped = false;
    void getListingRevisionReview(listingId, number).then((review) => {
      if (!dropped) setReads((current) => ({ ...current, review }));
    });
    void getListingRevision(listingId, number).then((revision) => {
      if (!dropped) setReads((current) => ({ ...current, revision }));
    });
    return () => {
      dropped = true;
    };
  }, [listingId, number, attempt]);

  // The marks: with the first reads, on their "Try again", and again with each re-read in place (a 409
  // TAKEDOWN_HANDLING_MISMATCH among them); the last answer stays until the next one.
  useEffect(() => {
    if (number === null) return;
    let dropped = false;
    void getListingTakedownMarks(listingId).then((result) => {
      if (dropped) return;
      setMarksRead(result);
      setMarksAnsweredFor(rereadAttempt);
    });
    return () => {
      dropped = true;
    };
  }, [listingId, number, attempt, rereadAttempt, marksAttempt]);

  // The photo list: with the first reads and again with each re-read in place; its "Try again" reads it alone.
  const photos = useRevisionPhotos(listingId, number, attempt + rereadAttempt);

  const first = number === null ? ({ kind: "notFound" } as const) : reviewPageModel(reads.review, reads.revision);
  const current = shown?.model ?? (first.kind === "ready" ? first : null);

  const rereadAnswered = useEffectEvent(
    (review: ApiResult<ListingRevisionReview>, revision: ApiResult<ListingRevisionDetail>) => {
      setRereading(false);
      if (current === null) return;
      const outcome = rereadOutcome(current, review, revision);
      setShown({ model: outcome.model, rereadFailed: outcome.rereadFailed });
      // The form's values go only when the re-read says the reader may no longer decide; a failed re-read keeps them.
      if (outcome.rereadFailed) return;
      if (!outcome.keepForm) setValues(EMPTY_DECISION_FORM);
    },
  );

  useEffect(() => {
    if (rereadAttempt === 0 || number === null) return;
    let dropped = false;
    let review: ApiResult<ListingRevisionReview> | null = null;
    let revision: ApiResult<ListingRevisionDetail> | null = null;
    const settle = () => {
      if (!dropped && review !== null && revision !== null) rereadAnswered(review, revision);
    };
    void getListingRevisionReview(listingId, number).then((result) => {
      review = result;
      settle();
    });
    void getListingRevision(listingId, number).then((result) => {
      revision = result;
      settle();
    });
    return () => {
      dropped = true;
    };
  }, [listingId, number, rereadAttempt]);

  // Next keeps this route hidden (Activity): nothing of the review stays in it, and the next read starts as the first.
  useLayoutEffect(
    () => () => {
      setReads(NO_READS);
      setShown(null);
      setValues(EMPTY_DECISION_FORM);
      setCheckedBefore(null);
      setChecksAgain(false);
      setAnswer(null);
      setRecorded(false);
      setMarksRead(null);
    },
    [],
  );

  const retry = () => {
    setReads(NO_READS);
    setMarksRead(null);
    setAttempt((count) => count + 1);
  };
  const retryMarks = () => {
    setMarksRead(null);
    setMarksAttempt((count) => count + 1);
  };
  const marksModel = takedownMarkModel(marksRead);
  const checkedNow = current === null ? null : checkedStateOf(current, marksModel, photos.model);
  // The reads of a re-read answer one after the other, and each may bring a change; a failed one keeps what was before.
  if (checkedBefore !== null && checkedNow !== null && checkedStateChanged(checkedBefore, checkedNow)) {
    setCheckedBefore({ review: checkedNow.review, marks: checkedNow.marks ?? checkedBefore.marks, photos: checkedNow.photos ?? checkedBefore.photos });
    if (values.checks.length > 0) {
      setValues({ ...values, checks: [] });
      setChecksAgain(true);
    }
  }
  /** The marks the form answers: none while the read is pending or failed (E06S9-D14). */
  let marks: TakedownMarks = { count: 0, lines: [] };
  if (marksModel.kind === "details") marks = { count: marksModel.count, lines: marksModel.lines };
  else if (marksModel.kind === "sale") marks = { count: marksModel.count, lines: [] };
  const reread = () => {
    setCheckedBefore(checkedNow);
    setRereading(true);
    setRereadAttempt((count) => count + 1);
  };
  const decisionAnswered = (outcome: ReviewDecisionOutcome) => {
    setWaitsForMarks(outcome.kind === "reread" && outcome.answer === "handlingMismatch");
    if (outcome.kind === "decided") {
      setRecorded(true);
      setAnswer(null);
      setValues(EMPTY_DECISION_FORM);
      reread();
    } else if (outcome.kind === "reread") {
      setAnswer(decisionFormStateOf(outcome));
      reread();
    } else {
      setAnswer(null);
    }
  };

  if (current !== null) {
    const rereadFailed = shown?.rereadFailed === true;
    const formShown = current.mayDecide && !recorded && !rereadFailed;
    const notices = (
      <>
        {recorded && (
          <Alert tone="success">
            <p>{t("review.recorded")}</p>
          </Alert>
        )}
        {!formShown && answer?.messageKey !== undefined && <ReviewAnswerNotice messageKey={answer.messageKey} reasonKeys={answer.reasonKeys} />}
        {rereadFailed && (
          <div className="space-y-2">
            <Alert tone="error">
              <p>{t("review.rereadFailed")}</p>
            </Alert>
            <Button variant="secondary" className="px-4 py-2" disabled={rereading} onClick={reread}>
              {t("review.retry")}
            </Button>
          </div>
        )}
      </>
    );
    const decision = formShown && (
      <ReviewSection heading={t("review.decision.heading")}>
        <ReviewDecisionForm
          listingId={listingId}
          revisionNo={current.revisionNo}
          dataVersion={current.dataVersion}
          checklist={current.checklist.map((item) => item.code)}
          termsMatch={current.termsMatch}
          values={values}
          checksAgain={checksAgain && values.checks.length === 0}
          onValues={(next) => {
            if (next.checks.length > 0) setChecksAgain(false);
            setValues(next);
          }}
          held={rereading || (waitsForMarks && marksAnsweredFor !== rereadAttempt)}
          onOutcome={decisionAnswered}
          marks={marks}
          photos={photos}
        />
      </ReviewSection>
    );
    const history = (
      <>
        <TakedownMarkSection listingId={listingId} read={{ result: marksRead, onRetry: retryMarks }} />
        <EarlierListingsSection listingId={listingId} refresh={rereadAttempt} />
      </>
    );
    return (
      <ReviewBody
        listingId={listingId}
        model={current}
        rereadAttempt={rereadAttempt}
        photos={photos}
        notices={notices}
        history={history}
        decision={decision}
      />
    );
  }

  switch (first.kind) {
    case "ready":
      // Shown above, as `current`.
      return null;
    case "hidden":
      return null;
    case "loading":
      return (
        <p role="status" className="text-sm text-slate-500">
          {t("review.loading")}
        </p>
      );
    case "forbidden":
      return (
        <Alert tone="info">
          <p>{t("review.forbidden")}</p>
        </Alert>
      );
    case "notFound":
      return (
        <div className="space-y-3">
          <Alert tone="info">
            <p>{t("review.notFound")}</p>
          </Alert>
          <Link href={LISTING_REVIEWS_PATH} prefetch={false} className={LINK_CLASS}>
            {t("review.backToQueue")}
          </Link>
        </div>
      );
    case "error":
      return (
        <div className="space-y-3">
          <Alert tone="error">
            <p>{t("review.loadFailed")}</p>
          </Alert>
          <Button variant="secondary" onClick={retry}>
            {t("review.retry")}
          </Button>
        </div>
      );
  }
}
