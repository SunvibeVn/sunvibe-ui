"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Fragment, useActionState, useEffect, useId, useRef } from "react";

import { describedBy, FormField } from "@/components/ui/form-field";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";

import { initialFormState } from "../lib/form-state";
import type { PhotoListRead } from "../lib/photo-model";
import {
  type DecisionFormValues,
  handlingNoteMissing,
  mayApprove,
  noteCount,
  PHOTO_NOT_ACCEPTED,
  photosMissing,
  shownDecision,
} from "../lib/review-decision-form";
import {
  DECISION_ANSWER_KEYS,
  type DecisionFormState,
  decisionFormStateOf,
  type ReviewDecisionInput,
  type ReviewDecisionOutcome,
  runReviewDecision,
} from "../lib/review-decision-flow";
import { changeReasonKey, checkKey, outcomeKey, rejectionGroupKey } from "../lib/review-text";
import { type ListingKey, phraseText } from "../lib/revision-text";
import type { TakedownMarkLine } from "../lib/takedown-mark-model";
import { CHANGE_REASONS, OUTCOMES, REJECTION_GROUPS, reviewDecisionSchema } from "../schemas/review-decision.schema";
import { decideListingRevision } from "../services/review-api";

import { ReviewAnswerNotice } from "./review-answer-notice";
import { useFieldErrors } from "./use-field-errors";

/** The open takedown marks the page's marks read answered: the count an approval answers, and the lines it shows. */
export type TakedownMarks = { count: number; lines: TakedownMarkLine[] };

const NO_MARKS: TakedownMarks = { count: 0, lines: [] };

/** An instant on the staff page, as the review page formats its times (the workspace provider sets the zone). */
const TIME_FORMAT = { dateStyle: "medium", timeStyle: "short" } as const;

type ReviewDecisionFormProps = {
  listingId: string;
  revisionNo: number;
  /** The listing's data version of the review read shown; the decision sends it back (listing BR-3). */
  dataVersion: number;
  /** The checklist of the review read, in its order: a box for each code, and an approval sends exactly these. */
  checklist: readonly string[];
  /** The review read's terms check: Approve waits while the terms equal no version (E06S4-D7). */
  termsMatch: string;
  /** The values, held by the page so a re-read in place keeps them (spec section 6). */
  values: DecisionFormValues;
  onValues: (values: DecisionFormValues) => void;
  /** The page read again, something the checks are about had changed, and their ticks went: the form says why. */
  checksAgain?: boolean;
  /** The page reads the review again: the data version may be old, so the decision waits. */
  held: boolean;
  /** Every answer reaches the page, which reads again after a 200, a 403 `REVIEWER_NOT_INDEPENDENT` or a 409. */
  onOutcome: (outcome: ReviewDecisionOutcome) => void;
  /**
   * The open takedown marks of the page's marks read (E06S9-D11, D14); none while that read is pending or failed, so the
   * form shows no "Handling reason" and sends today's body. A UX gate only: the server decides again.
   */
  marks?: TakedownMarks;
  /** The revision's photos as the page read them, which a return may name; without them it works as with no photo. */
  photos?: PhotoListRead;
};

/** What one press of "Send decision" hands its action: the request's input and where its answer goes. */
type DecisionPress = { input: ReviewDecisionInput; onOutcome: (outcome: ReviewDecisionOutcome) => void };

const CHOICE_CLASS = "mt-0.5 h-4 w-4 shrink-0 accent-violet-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600";

/** `list` with `code` added or removed, in the order of `order`. */
function toggled(list: readonly string[], code: string, order: readonly string[]): string[] {
  return list.includes(code) ? list.filter((entry) => entry !== code) : order.filter((entry) => entry === code || list.includes(entry));
}

/**
 * The decision of a Pending review revision (listing-publish US-4 AC-3 to AC-5, spec section 6, E06S4-D6, P10, P13):
 * "Decision" radios; for Approve the checklist's boxes, each required, sent only when all are ticked and the terms equal
 * a version; for a return the closed reasons and the note with its counter; for a rejection the group and the note.
 * A native form whose action checks the fields with the request's schema and sends one request with the chosen
 * outcome's fields; each answer shows its one sentence. The server decides the decision.
 * With open takedown marks (listing-publish E06-S9, US-4 AC-7, E06S9-D11, D14), Approve also shows the marks' lines and
 * "Handling reason" under them, which it waits for and sends; the other outcomes never show or send it.
 * "Photo not accepted" names photos (listing-publish E06-S13, S13-AC-12): it is offered while the page's list has some, waits
 * disabled until that list answers, and once ticked the return waits for at least one photo. Only what is on screen is
 * sent (`shownDecision`).
 */
export function ReviewDecisionForm({
  listingId,
  revisionNo,
  dataVersion,
  checklist,
  termsMatch,
  values,
  onValues,
  checksAgain = false,
  held,
  onOutcome,
  marks = NO_MARKS,
  photos,
}: ReviewDecisionFormProps) {
  const t = useTranslations("ListingPublish");
  const format = useFormatter();
  const baseId = useId();
  const idOf = (name: string) => `${baseId}-${name}`;
  /** Set when "Send decision" is pressed, cleared when its action ends: a submit meanwhile is not even queued. */
  const sending = useRef(false);
  const messageRef = useRef<HTMLDivElement>(null);

  // The action reads nothing of a render: what it sends comes with the press (see `submit`).
  const [state, dispatch, pending] = useActionState<DecisionFormState, DecisionPress>(async (_previous, press) => {
    try {
      const outcome = await runReviewDecision(press.input, { decide: decideListingRevision });
      press.onOutcome(outcome);
      return decisionFormStateOf(outcome);
    } catch {
      return { status: "error", messageKey: DECISION_ANSWER_KEYS.failed };
    } finally {
      sending.current = false;
    }
  }, initialFormState);

  const fields = useFieldErrors(reviewDecisionSchema, values, state.fieldErrors);

  const photoTiles = photos?.model?.kind === "ready" ? photos.model.tiles : [];
  const photoIds = photoTiles.map((tile) => tile.photoId);
  /** Why "Photo not accepted" cannot be ticked yet: the page's list has not answered, or failed ("Try again" is there). */
  let photosWait: ListingKey | null = null;
  if (photos?.model === null) photosWait = "photos.loading";
  else if (photos?.model?.kind === "error") photosWait = "photos.readFailed";
  /** Only what is on screen: a read again in place may list fewer checks or photos than were ticked. */
  const shown = shownDecision(values, checklist, photoIds);

  // An answer's sentence takes the focus, so a screen reader hears it.
  useEffect(() => {
    if (state.messageKey !== undefined) messageRef.current?.focus();
  }, [state]);

  // A press sends the values and the data version of the render on screen (listing BR-3). `dispatch` runs the action
  // React stored in the passive effect of a commit, which runs after the paint: a press just after a re-read enabled the
  // button would run the render before's action, with the old data version. The form's `action` (this function) is the
  // committed render's, so the press carries them.
  const submit = () => {
    if (sending.current) return;
    sending.current = true;
    dispatch({ input: { listingId, revisionNo, values: shown, dataVersion, markCount: marks.count }, onOutcome });
  };
  const set = (field: keyof DecisionFormValues, patch: Partial<DecisionFormValues>) => {
    fields.changed(field);
    onValues({ ...values, ...patch });
  };

  // A problem of any other field (a closed list, the checks, the photos) has no place beside its control: one sentence for
  // it, since what the page shows is out of date.
  const otherProblem = Object.keys(state.fieldErrors ?? {}).some((field) => field !== "note" && field !== "handlingNote");
  const noteId = idOf("note");
  const noteError = fields.errorFor("note") === undefined ? undefined : t(DECISION_ANSWER_KEYS.noteInvalid);
  const handlingId = idOf("handlingNote");
  const marksId = idOf("marks");
  const checksAgainId = idOf("checksAgain");
  const handlingError = fields.errorFor("handlingNote") === undefined ? undefined : t(DECISION_ANSWER_KEYS.handlingNoteInvalid);
  const outcome = values.outcome;
  const handlingShown = outcome === "APPROVED" && marks.count > 0;
  const blocked =
    pending ||
    held ||
    outcome === null ||
    photosMissing(shown) ||
    (outcome === "APPROVED" && (!mayApprove(values, checklist, termsMatch) || handlingNoteMissing(values, marks.count)));
  const time = (instant: string) => format.dateTime(new Date(instant), TIME_FORMAT);

  const reasonBox = (code: (typeof CHANGE_REASONS)[number], more: { disabled?: boolean; "aria-describedby"?: string } = {}) => (
    <label className="flex items-start gap-2 text-sm text-slate-800">
      <input
        type="checkbox"
        checked={shown.changeReasons.includes(code)}
        disabled={pending}
        onChange={() => set("changeReasons", { changeReasons: toggled(values.changeReasons, code, CHANGE_REASONS) })}
        className={CHOICE_CLASS}
        {...more}
      />
      <span>{t(changeReasonKey(code))}</span>
    </label>
  );
  /** "Photo not accepted": its hint, why it waits, and once ticked the photos it names; nothing when there is no photo. */
  const photoReason = () => {
    if (photosWait === null && photoTiles.length === 0) return null;
    const hintId = idOf("photoHint");
    const waitId = idOf("photoWait");
    const requiredId = idOf("photosRequired");
    const missing = photosMissing(shown);
    return (
      <div key={PHOTO_NOT_ACCEPTED} className="space-y-1.5">
        {/* Beside the label, not in it: the box is named by its reason alone. */}
        {reasonBox(PHOTO_NOT_ACCEPTED, {
          disabled: pending || photosWait !== null,
          "aria-describedby": photosWait === null ? hintId : `${hintId} ${waitId}`,
        })}
        <p id={hintId} className="pl-6 text-sm text-slate-600">
          {t("review.decision.photos.hint")}
        </p>
        {photosWait !== null && (
          <p id={waitId} className="pl-6 text-sm text-slate-700">
            {t(photosWait)}
          </p>
        )}
        {shown.changeReasons.includes(PHOTO_NOT_ACCEPTED) && (
          <fieldset aria-describedby={missing ? requiredId : undefined} className="min-w-0 space-y-1.5 pl-6">
            <legend className="text-sm font-medium text-slate-700">{t("review.decision.photos.which")}</legend>
            {photoTiles.map((tile) => (
              <label key={tile.photoId} className="flex items-start gap-2 text-sm text-slate-800">
                <input
                  type="checkbox"
                  checked={shown.notAcceptedPhotoIds?.includes(tile.photoId) ?? false}
                  disabled={pending}
                  onChange={() =>
                    set("notAcceptedPhotoIds", { notAcceptedPhotoIds: toggled(shown.notAcceptedPhotoIds ?? [], tile.photoId, photoIds) })
                  }
                  className={CHOICE_CLASS}
                />
                <span>{t("photos.name", { space: t(tile.labelKey), n: tile.number })}</span>
              </label>
            ))}
            {missing && (
              <p id={requiredId} className="text-sm text-slate-700">
                {t("review.decision.photos.required")}
              </p>
            )}
          </fieldset>
        )}
      </div>
    );
  };

  return (
    <form
      action={submit}
      // Every field is controlled: the reset React makes after a form action would clear the choices on screen while
      // the page keeps them, so a refused decision would look emptied. The values stay as chosen (spec section 6).
      onReset={(event) => event.preventDefault()}
      noValidate
      className="min-w-0 space-y-4"
    >
      {(state.messageKey !== undefined || otherProblem) && (
        <div ref={messageRef} tabIndex={-1} className="focus:outline-none">
          <ReviewAnswerNotice messageKey={state.messageKey ?? DECISION_ANSWER_KEYS.invalid} reasonKeys={state.reasonKeys} />
        </div>
      )}
      <fieldset className="min-w-0 space-y-1.5">
        <legend className="text-sm font-medium text-slate-700">{t("review.decision.outcome")}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {OUTCOMES.map((code) => (
            <label key={code} className="flex items-start gap-2 text-sm text-slate-800">
              <input
                type="radio"
                name={idOf("outcome")}
                checked={outcome === code}
                disabled={pending}
                onChange={() => set("outcome", { outcome: code })}
                className={CHOICE_CLASS}
              />
              <span>{t(outcomeKey(code))}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {outcome === "APPROVED" && (
        <fieldset aria-describedby={checksAgain ? checksAgainId : undefined} className="min-w-0 space-y-1.5">
          <legend className="text-sm font-medium text-slate-700">{t("review.decision.checks")}</legend>
          {checklist.map((code) => (
            <label key={code} className="flex items-start gap-2 text-sm text-slate-800">
              <input
                type="checkbox"
                checked={values.checks.includes(code)}
                // Not while the page reads again: a check is for what is on it then.
                disabled={pending || held}
                aria-required
                onChange={() => set("checks", { checks: toggled(values.checks, code, checklist) })}
                className={CHOICE_CLASS}
              />
              <span>{t(checkKey(code))}</span>
            </label>
          ))}
          {/* Always in the page, so that a screen reader says it when it fills. */}
          <p id={checksAgainId} role="status" className="text-sm font-medium text-warning">
            {checksAgain ? t("review.decision.checksAgain") : ""}
          </p>
        </fieldset>
      )}
      {handlingShown && (
        <div className="min-w-0 space-y-3">
          {marks.lines.length > 0 && (
            <div className="space-y-1.5 text-sm text-slate-700">
              <p id={marksId} className="font-medium text-slate-700">
                {t("review.decision.handlingNoteMarks")}
              </p>
              <ul aria-labelledby={marksId} className="space-y-2">
                {marks.lines.map((line, index) => (
                  <li key={`${index}:${line.code}`} className="space-y-0.5">
                    <p className="break-words">{[line.code, t(line.reasonKey), time(line.takenDownAt), phraseText(t, line.by)].join(" · ")}</p>
                    <p className="whitespace-pre-wrap break-words text-slate-600">{line.note}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <FormField
            id={handlingId}
            label={t("review.decision.handlingNote")}
            error={handlingError}
            hint={t("review.decision.handlingNoteCount", { count: noteCount(values.handlingNote ?? "") })}
          >
            <Textarea
              id={handlingId}
              rows={4}
              value={values.handlingNote ?? ""}
              disabled={pending}
              aria-required
              invalid={handlingError !== undefined}
              aria-describedby={describedBy(handlingId, handlingError, true)}
              onChange={(event) => set("handlingNote", { handlingNote: event.target.value })}
              onBlur={() => fields.onBlur("handlingNote")}
            />
          </FormField>
        </div>
      )}
      {outcome === "NEEDS_CHANGES" && (
        <fieldset className="min-w-0 space-y-1.5">
          <legend className="text-sm font-medium text-slate-700">{t("review.decision.changeReasons")}</legend>
          {CHANGE_REASONS.map((code) => (code === PHOTO_NOT_ACCEPTED ? photoReason() : <Fragment key={code}>{reasonBox(code)}</Fragment>))}
        </fieldset>
      )}
      {outcome === "REJECTED" && (
        <fieldset className="min-w-0 space-y-1.5">
          <legend className="text-sm font-medium text-slate-700">{t("review.decision.rejectionGroup")}</legend>
          {REJECTION_GROUPS.map((code) => (
            <label key={code} className="flex items-start gap-2 text-sm text-slate-800">
              <input
                type="radio"
                name={idOf("rejectionGroup")}
                checked={values.rejectionGroup === code}
                disabled={pending}
                onChange={() => set("rejectionGroup", { rejectionGroup: code })}
                className={CHOICE_CLASS}
              />
              <span>{t(rejectionGroupKey(code))}</span>
            </label>
          ))}
        </fieldset>
      )}
      {(outcome === "NEEDS_CHANGES" || outcome === "REJECTED") && (
        <FormField id={noteId} label={t("review.decision.note")} error={noteError} hint={t("review.decision.noteCount", { count: noteCount(values.note) })}>
          <Textarea
            id={noteId}
            rows={4}
            value={values.note}
            disabled={pending}
            invalid={noteError !== undefined}
            aria-describedby={describedBy(noteId, noteError, true)}
            onChange={(event) => set("note", { note: event.target.value })}
            onBlur={() => fields.onBlur("note")}
          />
        </FormField>
      )}
      <SubmitButton fullWidth={false} disabled={blocked}>
        {t("review.decision.submit")}
      </SubmitButton>
    </form>
  );
}
