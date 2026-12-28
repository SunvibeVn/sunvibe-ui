"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useActionState, useEffect, useId, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { rereadAfter, type UnsureOutcome } from "@/features/lead-shared";
import { useUnsureAnswer } from "@/features/lead-shared/client";

import { type PaperRecordOutcome, submitPaperRecord } from "../lib/paper-record-flow";
import {
  allTicked,
  annexAllowed,
  EMPTY_PAPER_RECORD_VALUES,
  type PaperDocumentField,
  type PaperRecordItem,
  type PaperRecordValues,
  paperRecordBody,
  paperRecordErrors,
} from "../lib/paper-record-form";
import {
  PAPER_CANDIDATES_QUERY,
  type PaperCandidate,
  type PaperRecordPart,
  paperCandidates,
  paperRecordPart,
} from "../lib/paper-record-model";
import type { EligibilityKey } from "../lib/reason-text";
import { getAgreement, listAgreements } from "../services/agreement-api";
import type { PaperDocumentType } from "../types";

import { FeePolicyPanel } from "./fee-policy-panel";
import { UnsureNotice } from "./unsure-notice";
import { VersionTermsPanel } from "./version-terms-panel";

type PaperRecordDialogProps = {
  /** The version of this page that awaits its signed agreement, with its statement and data version. */
  part: PaperRecordPart;
  /** "Keep it", Esc or the backdrop, while no record runs: the section closes the dialog. */
  onClose: () => void;
  /** A 204: the page reads the agreement again. */
  onRecorded: () => void;
  /** "Reload" after a change made meanwhile: the page reads the agreement again. */
  onReload: () => void;
  /** After an outcome nobody knows: reads the page again in place, and answers whether it could (SV-523). */
  onUnknown: () => Promise<boolean>;
};

/** A version picked from the candidates: being read, read and shown in full, not readable here, or another Sale's. */
type PickedVersion =
  | { candidate: PaperCandidate; status: "loading" }
  | { candidate: PaperCandidate; status: "failed" }
  | { candidate: PaperCandidate; status: "notAssigned" }
  | { candidate: PaperCandidate; status: "ready"; part: PaperRecordPart };

/** The candidates of "Add another version of the same owner" (A-1): not asked yet, being read, failed or read. */
type CandidatesState =
  | { kind: "closed" }
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "loaded"; candidates: PaperCandidate[] };

/** What one press sends: the values and versions of the render on screen, their labels, and where a 204 goes. */
type Press = {
  values: PaperRecordValues;
  items: PaperRecordItem[];
  labels: string[];
  statementVersion: string;
  onRecorded: () => void;
  onUnknown: () => Promise<boolean>;
};

/** What the last record left on screen: the browser's checks, or the server's answer with the labels of what was sent. */
type RecordState = {
  errors: Partial<Record<PaperDocumentField, EligibilityKey>>;
  outcome: PaperRecordOutcome | UnsureOutcome | null;
  labels: string[];
  round: number;
};

const INITIAL: RecordState = { errors: {}, outcome: null, labels: [], round: 0 };

/** The server's bound on the versions of one record (spec section 4.1). */
const MAX_VERSIONS = 20;

const DOCUMENT_TYPES = ["CONTRACT", "ANNEX"] as const satisfies readonly PaperDocumentType[];

const TEXT_FIELDS = [
  { field: "ownerSignatoryName", label: "paperRecord.ownerSignatoryName" },
  { field: "sunvibeSignatoryName", label: "paperRecord.sunvibeSignatoryName" },
  { field: "sunvibeSignatoryTitle", label: "paperRecord.sunvibeSignatoryTitle" },
] as const satisfies readonly { field: PaperDocumentField & keyof PaperRecordValues; label: EligibilityKey }[];

const REFUSAL_TEXT = {
  reload: "paperRecord.errors.changed",
  statementOutdated: "paperRecord.errors.statementOutdated",
  ownersDiffer: "paperRecord.errors.ownersDiffer",
  notAssignee: "paperRecord.errors.notAssignee",
  notFound: "paperRecord.errors.notFound",
} as const satisfies Record<string, EligibilityKey>;

const itemOf = (part: PaperRecordPart): PaperRecordItem => ({
  agreementId: part.agreementId,
  versionNo: part.versionNo,
  dataVersion: part.dataVersion,
});

/**
 * "Record the signed agreement" (brokerage-agreement US-2 AC-1, AC-4, AC-5, S11-D3, S11-D4): the signed document's type,
 * number, signing date and both signatories as written on it; this version in full (its terms and fee policy) with the
 * server's statement and its own box; "Add another version of the same owner" lists the other agreements whose latest
 * version awaits its signed agreement (A-1), and each one picked is read and shown in full with its own statement and box.
 * A picked version that cannot be read, no longer awaits its record, or belongs to a lead assigned to someone else (the
 * server would refuse the whole record, S11-D4) shows why, has no box and holds "Record" until it is removed. "Record"
 * waits for every box and sends one request for every version in the order shown, once per click.
 * The browser checks each value's presence and bound; every refusal is shown by its code, never the server's text
 * (UF-8). The typed values are private (BR-17): they live in this form and its one request.
 */
export function PaperRecordDialog({ part, onClose, onRecorded, onReload, onUnknown }: PaperRecordDialogProps) {
  const t = useTranslations("BrokerageAgreement");
  const baseId = useId();
  const idOf = (name: string) => `${baseId}-${name}`;
  const [values, setValues] = useState<PaperRecordValues>(EMPTY_PAPER_RECORD_VALUES);
  const [picks, setPicks] = useState<PickedVersion[]>([]);
  const [candidates, setCandidates] = useState<CandidatesState>({ kind: "closed" });

  /** Set when "Record" is pressed, cleared when its action ends: a click meanwhile is not even queued. */
  const sending = useRef(false);
  /** Whether the dialog is still on screen when a read ends. */
  const mounted = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const typeRef = useRef<HTMLFieldSetElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // The action reads nothing of a render: what it sends comes with the press (see `submit`).
  const [state, dispatch, pending] = useActionState(async (prev: RecordState, press: Press): Promise<RecordState> => {
    const round = prev.round + 1;
    const { labels } = press;
    try {
      const errors = paperRecordErrors(press.values, press.items);
      if (Object.keys(errors).length > 0) return { errors, outcome: null, labels, round };
      const body = paperRecordBody(press.values, press.items, press.statementVersion);
      if (body === null) return { errors: {}, outcome: null, labels, round };
      const outcome = await rereadAfter(await submitPaperRecord(body), press.onUnknown);
      if (outcome.kind === "recorded") press.onRecorded();
      return { errors: {}, outcome, labels, round };
    } catch {
      return { errors: {}, outcome: { kind: "failed" }, labels, round };
    } finally {
      sending.current = false;
    }
  }, INITIAL);

  const { errors, outcome } = state;
  const done = outcome?.kind === "recorded";
  const busy = pending || done;
  const unsure = useUnsureAnswer(outcome, onUnknown);

  const labelOf = (versionNo: number, unitCode: string | null) =>
    unitCode === null
      ? t("paperRecord.versionNoCode", { number: versionNo })
      : t("paperRecord.versionOfUnit", { number: versionNo, code: unitCode });

  // This version first, then each one picked and read, in the order picked: the order shown and sent.
  const parts = [part, ...picks.flatMap((picked) => (picked.status === "ready" ? [picked.part] : []))];
  const items = parts.map(itemOf);
  const unresolved = picks.some((picked) => picked.status !== "ready");
  const annexOk = annexAllowed([
    part,
    ...picks.map((picked) => (picked.status === "ready" ? picked.part : picked.candidate)),
  ]);
  const full = 1 + picks.length >= MAX_VERSIONS;
  const ready = allTicked(values, items) && !unresolved;

  // A press sends the values of the render on screen: `dispatch` runs the action React stored in a passive effect, which
  // a press right after a render would find old, while the form's `action` is the committed render's.
  const submit = () => {
    if (sending.current || done || !ready || unsure.held) return;
    sending.current = true;
    dispatch({
      values,
      items,
      labels: parts.map((shown) => labelOf(shown.versionNo, shown.unitCode)),
      statementVersion: part.statement.version,
      onRecorded,
      onUnknown,
    });
  };

  const loadCandidates = () => {
    setCandidates({ kind: "loading" });
    void listAgreements(PAPER_CANDIDATES_QUERY).then(
      (result) => {
        if (!mounted.current) return;
        setCandidates(
          result.ok ? { kind: "loaded", candidates: paperCandidates(result.data, part.agreementId) } : { kind: "failed" },
        );
      },
      () => {
        if (mounted.current) setCandidates({ kind: "failed" });
      },
    );
  };

  /**
   * Adds a candidate and reads its detail; a failed read, a detail no longer awaiting its record, or one the viewer is not
   * the assigned Sale of (the list does not say) cannot be recorded.
   */
  const pick = (candidate: PaperCandidate) => {
    const settle = (read: PaperRecordPart | null, assigned = false) => {
      if (!mounted.current) return;
      setPicks((current) =>
        current.map((picked): PickedVersion => {
          if (picked.candidate.agreementId !== candidate.agreementId || picked.status !== "loading") return picked;
          if (read === null || read.agreementId !== candidate.agreementId) return { candidate, status: "failed" };
          return assigned ? { candidate, status: "ready", part: read } : { candidate, status: "notAssigned" };
        }),
      );
    };
    setPicks((current) =>
      current.some((picked) => picked.candidate.agreementId === candidate.agreementId)
        ? current
        : [...current, { candidate, status: "loading" }],
    );
    void getAgreement(candidate.agreementId).then(
      (result) => {
        if (result.ok) settle(paperRecordPart(result.data), result.data.viewerIsAssignedSale === true);
        else settle(null);
      },
      () => settle(null),
    );
  };

  const remove = (agreementId: string) => {
    setPicks((current) => current.filter((picked) => picked.candidate.agreementId !== agreementId));
    setValues((current) => ({
      ...current,
      ticked: Object.fromEntries(Object.entries(current.ticked).filter(([id]) => id !== agreementId)),
    }));
  };

  // After a refusal the message takes the focus; after a field's refusal, the first field in error: the type's first
  // choice still offered (the group carries its error; the annex it refuses is no longer offered), else the first text
  // or date in error.
  useEffect(() => {
    const { outcome: last } = state;
    if (state.round === 0 || last?.kind === "recorded") return;
    const fields = last?.kind === "refused" && last.reason === "fields" ? last.fields : {};
    if (state.errors.type !== undefined || fields.type !== undefined) {
      typeRef.current?.querySelector<HTMLElement>("input:not(:disabled)")?.focus();
    } else if (Object.keys(state.errors).length > 0 || Object.keys(fields).length > 0) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    } else if (last !== null) {
      messageRef.current?.focus();
    }
  }, [state]);

  const errorOf = (field: PaperDocumentField): string | undefined => {
    const key = errors[field] ?? (outcome?.kind === "refused" && outcome.reason === "fields" ? outcome.fields[field] : undefined);
    return key === undefined ? undefined : t(key);
  };
  const change = (field: Exclude<keyof PaperRecordValues, "documentType" | "ticked">) => (event: { target: { value: string } }) => {
    const { value } = event.target;
    setValues((current) => ({ ...current, [field]: value }));
  };
  const sentLabel = (index: number) => state.labels[index] ?? labelOf(part.versionNo, part.unitCode);
  const close = () => {
    if (busy) return;
    // The page still shows what it read before the command: leaving the form reads it, so that nothing is sent on it.
    if (unsure.held) onReload();
    else onClose();
  };

  let message: ReactNode = null;
  if (outcome?.kind === "refused" && outcome.reason === "notEligible") {
    message = (
      <Alert tone="error">
        {outcome.versions.length === 0 && <p>{t("paperRecord.errors.failed")}</p>}
        {outcome.versions.map(({ index, groupKeys }) => (
          <div key={index} className="mt-1 first:mt-0">
            <p>{t("paperRecord.errors.notEligible", { version: sentLabel(index) })}</p>
            {groupKeys.map((key, position) => (
              <p key={`${position}:${key}`} className="mt-1">
                {t(key)}
              </p>
            ))}
          </div>
        ))}
      </Alert>
    );
  } else if (outcome?.kind === "refused" && outcome.reason === "fields") {
    if (outcome.invalidVersions.length > 0) {
      message = (
        <Alert tone="error">
          {outcome.invalidVersions.map((index) => (
            <p key={index}>{t("paperRecord.errors.invalidVersion", { version: sentLabel(index) })}</p>
          ))}
        </Alert>
      );
    }
  } else if (outcome?.kind === "refused") {
    message = (
      <Alert tone="error">
        <p>{t(REFUSAL_TEXT[outcome.reason])}</p>
        {(outcome.reason === "reload" || outcome.reason === "statementOutdated") && (
          <Button variant="secondary" className="mt-2 px-4 py-2" onClick={onReload}>
            {t("paperRecord.reload")}
          </Button>
        )}
      </Alert>
    );
  } else if (outcome?.kind === "failed") {
    message = (
      <Alert tone="error">
        <p>{t("paperRecord.errors.failed")}</p>
        {outcome.correlationId !== undefined && (
          <p className="mt-1 text-xs">{t("paperRecord.supportCode", { code: outcome.correlationId })}</p>
        )}
      </Alert>
    );
  }

  const typeError = errorOf("type");
  const typeErrorId = idOf("type-error");
  const numberError = errorOf("number");
  const signedOnError = errorOf("signedOn");
  const picked = new Set(picks.map((entry) => entry.candidate.agreementId));
  const remaining = candidates.kind === "loaded" ? candidates.candidates.filter((c) => !picked.has(c.agreementId)) : [];

  const versionBlock = (shown: PaperRecordPart, removable: boolean) => {
    const boxId = idOf(`statement-${shown.agreementId}`);
    return (
      <fieldset key={shown.agreementId} className="min-w-0 space-y-3 rounded-lg border border-slate-200 p-3">
        <legend className="px-1 text-sm font-semibold text-slate-900">{labelOf(shown.versionNo, shown.unitCode)}</legend>
        <VersionTermsPanel content={shown.content} />
        <FeePolicyPanel view={shown.fee} />
        <p className="whitespace-pre-line break-words rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-800">
          {shown.statement.text}
        </p>
        <div className="flex items-start gap-2">
          <input
            id={boxId}
            type="checkbox"
            checked={values.ticked[shown.agreementId] === true}
            disabled={busy}
            onChange={(event) => {
              const { checked } = event.target;
              setValues((current) => ({ ...current, ticked: { ...current.ticked, [shown.agreementId]: checked } }));
            }}
            className="mt-0.5 h-4 w-4 shrink-0 accent-violet-600"
          />
          <label htmlFor={boxId} className="text-sm font-medium text-slate-800">
            {t("paperRecord.statementBox", { number: shown.versionNo })}
          </label>
        </div>
        {removable && (
          <Button variant="secondary" className="px-3 py-1" disabled={busy} onClick={() => remove(shown.agreementId)}>
            {t("paperRecord.remove")}
          </Button>
        )}
      </fieldset>
    );
  };

  return (
    <Dialog open onClose={close} title={t("paperRecord.dialogTitle")}>
      <form
        ref={formRef}
        action={submit}
        // Every field is controlled: the reset React makes after a form action would clear the choices on screen.
        onReset={(event) => event.preventDefault()}
        noValidate
        className="min-w-0 space-y-4"
      >
        {message !== null && (
          <div ref={messageRef} tabIndex={-1} className="outline-none">
            {message}
          </div>
        )}
        <UnsureNotice ref={messageRef} answer={unsure} />
        <fieldset className="min-w-0 space-y-3">
          <legend className="text-sm font-semibold text-slate-900">{t("paperRecord.document")}</legend>
          <fieldset ref={typeRef} className="space-y-2" aria-describedby={typeError === undefined ? undefined : typeErrorId}>
            <legend className="text-sm font-medium text-slate-700">{t("paperRecord.documentType")}</legend>
            {DOCUMENT_TYPES.map((type) => (
              <label key={type} className="flex items-start gap-2 text-sm text-slate-800">
                <input
                  type="radio"
                  name={idOf("type")}
                  value={type}
                  checked={values.documentType === type}
                  disabled={busy || (type === "ANNEX" && !annexOk)}
                  onChange={() => setValues((current) => ({ ...current, documentType: type }))}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-violet-600"
                />
                <span>{t(`paperRecord.${type}`)}</span>
              </label>
            ))}
            {typeError !== undefined && (
              <p id={typeErrorId} className="text-small text-error">
                {typeError}
              </p>
            )}
          </fieldset>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField id={idOf("number")} label={t("paperRecord.number")} error={numberError}>
              <Input
                id={idOf("number")}
                name="number"
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={values.number}
                invalid={numberError !== undefined}
                aria-describedby={describedBy(idOf("number"), numberError)}
                onChange={change("number")}
              />
            </FormField>
            <FormField id={idOf("signedOn")} label={t("paperRecord.signedOn")} error={signedOnError}>
              <Input
                id={idOf("signedOn")}
                name="signedOn"
                type="date"
                min="2000-01-01"
                value={values.signedOn}
                invalid={signedOnError !== undefined}
                aria-describedby={describedBy(idOf("signedOn"), signedOnError)}
                onChange={change("signedOn")}
              />
            </FormField>
            {TEXT_FIELDS.map(({ field, label }) => {
              const id = idOf(field);
              const error = errorOf(field);
              return (
                <FormField key={field} id={id} label={t(label)} error={error}>
                  <Input
                    id={id}
                    name={field}
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    value={values[field]}
                    invalid={error !== undefined}
                    aria-describedby={describedBy(id, error)}
                    onChange={change(field)}
                  />
                </FormField>
              );
            })}
          </div>
        </fieldset>
        {versionBlock(part, false)}
        {picks.map((entry) =>
          entry.status === "ready" ? (
            versionBlock(entry.part, true)
          ) : (
            <fieldset key={entry.candidate.agreementId} className="min-w-0 space-y-2 rounded-lg border border-slate-200 p-3">
              <legend className="px-1 text-sm font-semibold text-slate-900">
                {labelOf(entry.candidate.versionNo, entry.candidate.unitCode)}
              </legend>
              {entry.status === "loading" ? (
                <p role="status" className="text-sm text-slate-500">
                  {t("paperRecord.candidateLoading", { number: entry.candidate.versionNo })}
                </p>
              ) : (
                <>
                  <p className="text-small text-error">
                    {t(entry.status === "failed" ? "paperRecord.candidateFailed" : "paperRecord.errors.notAssignee")}
                  </p>
                  <Button
                    variant="secondary"
                    className="px-3 py-1"
                    disabled={busy}
                    onClick={() => remove(entry.candidate.agreementId)}
                  >
                    {t("paperRecord.remove")}
                  </Button>
                </>
              )}
            </fieldset>
          ),
        )}
        <div className="space-y-2">
          {candidates.kind === "closed" && (
            <Button variant="secondary" className="px-4 py-2" disabled={busy || full} onClick={loadCandidates}>
              {t("paperRecord.addAnother")}
            </Button>
          )}
          {candidates.kind === "loading" && (
            <p role="status" className="text-sm text-slate-500">
              {t("paperRecord.candidatesLoading")}
            </p>
          )}
          {candidates.kind === "failed" && (
            <div className="space-y-2">
              <p className="text-small text-error">{t("paperRecord.candidatesFailed")}</p>
              <Button variant="secondary" className="px-4 py-2" disabled={busy} onClick={loadCandidates}>
                {t("paperRecord.retry")}
              </Button>
            </div>
          )}
          {candidates.kind === "loaded" && (
            <div className="space-y-2">
              <p className="text-sm text-slate-600">{t("paperRecord.candidatesHint")}</p>
              {remaining.length === 0 ? (
                <p className="text-sm text-slate-700">{t("paperRecord.candidatesEmpty")}</p>
              ) : (
                <ul aria-label={t("paperRecord.addAnother")} className="divide-y divide-slate-100">
                  {remaining.map((candidate) => (
                    <li key={candidate.agreementId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span className="break-words text-sm text-slate-900">
                        {labelOf(candidate.versionNo, candidate.unitCode)}
                      </span>
                      <Button
                        variant="secondary"
                        className="px-3 py-1"
                        disabled={busy || full}
                        onClick={() => pick(candidate)}
                      >
                        {t("paperRecord.add")}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={close}>
            {t("paperRecord.keep")}
          </Button>
          <SubmitButton fullWidth={false} disabled={busy || !ready || unsure.held}>
            {t("paperRecord.submit")}
          </SubmitButton>
        </div>
      </form>
    </Dialog>
  );
}
