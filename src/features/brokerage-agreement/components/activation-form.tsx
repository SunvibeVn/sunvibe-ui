"use client";

import { useFormatter, useTranslations } from "next-intl";
import { type ReactNode, useActionState, useEffect, useId, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { rereadAfter, type UnsureOutcome } from "@/features/lead-shared";
import { useUnsureAnswer } from "@/features/lead-shared/client";
import { keepFormValues } from "@/lib/utils/keep-form-values";

import { type ActivationOutcome, activateVersion } from "../lib/activation-flow";
import {
  type ActivationField,
  type ActivationValues,
  activationBody,
  activationErrors,
  EMPTY_ACTIVATION_VALUES,
} from "../lib/activation-form";
import type { ActivationModel } from "../lib/activation-model";
import type { EligibilityKey } from "../lib/reason-text";

import { ActivationRefusalDialog } from "./activation-refusal-dialog";
import { PaperRecordPanel } from "./paper-record-panel";
import { UnsureNotice } from "./unsure-notice";

type DecideModel = Extract<ActivationModel, { kind: "decide" }>;

type ActivationFormProps = {
  agreementId: string;
  /** The data version the page read, sent back as `expectedDataVersion` (brokerage-agreement BR-5, S6-D1). */
  dataVersion: number;
  /**
   * The version awaiting activation and its deadline: on the paper basis with its record and the statement the manager
   * makes (`decide`), or confirmed online before signed agreements were recorded, refuse only (`refuseOnly`, S11-D16).
   */
  model: Extract<ActivationModel, { kind: "decide" | "refuseOnly" }>;
  /** A 204 of the activation or of the refusal: the page reads the agreement again. */
  onDecided: () => void;
  /**
   * The version no longer awaits activation, the statement changed, or the version has no recorded signed agreement: the
   * page shows the text given (its default without one) and reads again.
   */
  onChanged: (key?: EligibilityKey) => void;
  /** "Reload" after a change made meanwhile: the page reads the agreement again. */
  onReload: () => void;
  /** After an outcome nobody knows: reads the page again in place, and answers whether it could (SV-523). */
  onUnknown: () => Promise<boolean>;
};

/** What the last activation left on screen: the browser's checks, or the server's answer. */
type ActivateState = {
  errors: Partial<Record<ActivationField, EligibilityKey>>;
  outcome: ActivationOutcome | UnsureOutcome | null;
  round: number;
};

/**
 * What one press of "Activate" sends, taken from the render that showed the button: the action React runs may be the
 * one of an earlier render, so it reads nothing of its own closure.
 */
type Press = {
  values: ActivationValues;
  model: DecideModel;
  dataVersion: number;
  onDecided: () => void;
  onChanged: (key?: EligibilityKey) => void;
  onUnknown: () => Promise<boolean>;
};

const INITIAL: ActivateState = { errors: {}, outcome: null, round: 0 };

/** An instant on the staff page, as the version list formats its times (the page's provider sets the zone). */
const TIME_FORMAT = { dateStyle: "medium", timeStyle: "short" } as const;

const REFUSAL_TEXT = {
  notIndependent: "activation.errors.notIndependent",
  paperRecordRequired: "activation.errors.paperRecordRequired",
  periodEnded: "activation.errors.periodEnded",
  notFound: "activation.errors.notFound",
  concurrent: "activation.errors.concurrent",
} as const satisfies Record<string, EligibilityKey>;

/**
 * "Activation" on the staff page (brokerage-agreement US-3 AC-1, AC-2, BR-6, BR-7, S6-D1, S6-D22; E05-S11, S11-D6,
 * S11-D16). For a version whose signed agreement was recorded: when it was recorded and until when it may be activated;
 * for a free fee, the line to check against the signed document; the record's values, read-only, to compare with the
 * original Sunvibe holds; which number the manager calls (E05-S12, S12-D12), in the same words for every owner; the time
 * the manager called the owner; the server's statement and its box. "Activate" stays disabled until the box is ticked
 * and sends one request per click with the statement version, the data version the page read and the call time; "Refuse
 * activation" opens the refusal dialog, and a hint says not to refuse an owner who could not be reached. For a version
 * the owner confirmed online before signed agreements were recorded: its line and "Refuse activation" only. The browser
 * checks only that the call time is there; every refusal is shown by its code. The call time is private (BR-17): it
 * lives in this form and its one request.
 */
export function ActivationForm({
  agreementId,
  dataVersion,
  model,
  onDecided,
  onChanged,
  onReload,
  onUnknown,
}: ActivationFormProps) {
  const t = useTranslations("BrokerageAgreement");
  const format = useFormatter();
  const [values, setValues] = useState<ActivationValues>(EMPTY_ACTIVATION_VALUES);
  const [refusing, setRefusing] = useState(false);
  const titleId = useId();
  const baseId = useId();
  const idOf = (name: string) => `${baseId}-${name}`;

  /** Set when "Activate" is pressed, cleared when its action ends: a click meanwhile is not even queued. */
  const sending = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);

  const [state, dispatch, pending] = useActionState(async (prev: ActivateState, press: Press): Promise<ActivateState> => {
    const round = prev.round + 1;
    try {
      const errors = activationErrors(press.values);
      if (Object.keys(errors).length > 0) return { errors, outcome: null, round };
      const body = activationBody(press.values, {
        versionNo: press.model.versionNo,
        statementVersion: press.model.statementVersion,
        dataVersion: press.dataVersion,
      });
      if (body === null) return { errors: {}, outcome: null, round };
      const outcome = await rereadAfter(await activateVersion(agreementId, body), press.onUnknown);
      if (outcome.kind === "activated") press.onDecided();
      if (outcome.kind === "refused" && outcome.reason === "reload") press.onChanged();
      if (outcome.kind === "refused" && outcome.reason === "paperRecordRequired") {
        press.onChanged("activation.errors.paperRecordRequired");
      }
      return { errors: {}, outcome, round };
    } catch {
      return { errors: {}, outcome: { kind: "failed" }, round };
    } finally {
      sending.current = false;
    }
  }, INITIAL);

  const { errors, outcome } = state;
  const done = outcome?.kind === "activated";
  const unsure = useUnsureAnswer(outcome, onUnknown);

  const submit = () => {
    if (model.kind !== "decide" || sending.current || done || unsure.held || !values.statementTicked) return;
    sending.current = true;
    dispatch({ values, model, dataVersion, onDecided, onChanged, onUnknown });
  };

  // After a refusal the message takes the focus; after a field's refusal, the field in error.
  useEffect(() => {
    const { outcome: last } = state;
    if (state.round === 0) return;
    if (last !== null && last.kind !== "activated" && !(last.kind === "refused" && (last.reason === "reload" || last.reason === "fields"))) {
      messageRef.current?.focus();
    } else if (Object.keys(state.errors).length > 0 || (last?.kind === "refused" && last.reason === "fields")) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [state]);

  const errorOf = (field: ActivationField): string | undefined => {
    const key = errors[field] ?? (outcome?.kind === "refused" && outcome.reason === "fields" ? outcome.fields[field] : undefined);
    return key === undefined ? undefined : t(key);
  };

  let message: ReactNode = null;
  if (outcome?.kind === "refused" && outcome.reason === "notEligible") {
    message = (
      <Alert tone="error">
        <p>{t("activation.errors.notEligible")}</p>
        {outcome.groupKeys.map((key, index) => (
          <p key={`${index}:${key}`} className="mt-1">
            {t(key)}
          </p>
        ))}
      </Alert>
    );
  } else if (outcome?.kind === "refused" && outcome.reason === "feeNames") {
    message = (
      <Alert tone="error">
        <p>{t("activation.errors.feeNames", { positions: outcome.positions.join(", ") })}</p>
      </Alert>
    );
  } else if (outcome?.kind === "refused" && outcome.reason !== "reload" && outcome.reason !== "fields") {
    message = (
      <Alert tone="error">
        <p>{t(REFUSAL_TEXT[outcome.reason])}</p>
        {outcome.reason === "concurrent" && (
          <Button variant="secondary" className="mt-2 px-4 py-2" onClick={onReload}>
            {t("activation.reload")}
          </Button>
        )}
      </Alert>
    );
  } else if (outcome?.kind === "failed") {
    message = (
      <Alert tone="error">
        <p>{t("activation.errors.failed")}</p>
        {outcome.correlationId !== undefined && (
          <p className="mt-1 text-xs">{t("activation.supportCode", { code: outcome.correlationId })}</p>
        )}
      </Alert>
    );
  }

  const deadline = format.dateTime(new Date(model.activateBy), TIME_FORMAT);
  const refuseButton = (
    <Button variant="secondary" disabled={done || pending} onClick={() => setRefusing(true)}>
      {t("activation.refuse")}
    </Button>
  );

  let body: ReactNode;
  if (model.kind === "refuseOnly") {
    body = (
      <>
        <p className="text-sm text-slate-700">
          {t("activation.oldPath", {
            number: model.versionNo,
            time: format.dateTime(new Date(model.ownerAnsweredAt), TIME_FORMAT),
            deadline,
          })}
        </p>
        <div className="flex flex-wrap gap-2">{refuseButton}</div>
      </>
    );
  } else {
    const calledAtId = idOf("calledAt");
    const calledAtError = errorOf("ownerCalledAt");
    const statementId = idOf("statement");
    body = (
      <>
        <p className="text-sm text-slate-700">
          {t("activation.recorded", {
            number: model.versionNo,
            time: format.dateTime(new Date(model.recordedAt), TIME_FORMAT),
            deadline,
          })}
        </p>
        {model.freeFee !== null && (
          <p className="break-words rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">
            {model.freeFee.reason === null
              ? t("activation.freeFeeNoReason", { number: model.versionNo })
              : t("activation.freeFee", { number: model.versionNo, reason: model.freeFee.reason })}
          </p>
        )}
        <PaperRecordPanel lines={model.paperRecord} />
        <form ref={formRef} action={submit} onReset={keepFormValues} noValidate className="space-y-3">
          {message !== null && (
            <div ref={messageRef} tabIndex={-1} className="outline-none">
              {message}
            </div>
          )}
          <UnsureNotice ref={messageRef} answer={unsure} />
          <p className="text-sm text-slate-600">{t("activation.numberToCall")}</p>
          <div className="max-w-xs">
            <FormField id={calledAtId} label={t("activation.calledAt")} error={calledAtError}>
              <Input
                id={calledAtId}
                name="ownerCalledAt"
                type="datetime-local"
                value={values.ownerCalledAt}
                invalid={calledAtError !== undefined}
                aria-describedby={describedBy(calledAtId, calledAtError)}
                onChange={(event) => {
                  const { value } = event.target;
                  setValues((current) => ({ ...current, ownerCalledAt: value }));
                }}
              />
            </FormField>
          </div>
          <p className="text-sm text-slate-600">{t("activation.notReached", { deadline })}</p>
          <p className="whitespace-pre-line break-words rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-800">
            {model.statementText}
          </p>
          <div className="flex items-start gap-2">
            <input
              id={statementId}
              type="checkbox"
              checked={values.statementTicked}
              disabled={done}
              onChange={(event) => {
                const { checked } = event.target;
                setValues((current) => ({ ...current, statementTicked: checked }));
              }}
              className="mt-0.5 h-4 w-4 shrink-0 accent-violet-600"
            />
            <label htmlFor={statementId} className="text-sm font-medium text-slate-800">
              {t("activation.statementBox")}
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <SubmitButton fullWidth={false} disabled={done || unsure.held || !values.statementTicked}>
              {t("activation.activate")}
            </SubmitButton>
            {refuseButton}
          </div>
        </form>
      </>
    );
  }

  return (
    <section aria-labelledby={titleId} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 id={titleId} className="text-base font-semibold text-slate-900">
        {t("activation.title")}
      </h2>
      {body}
      {refusing && (
        <ActivationRefusalDialog
          agreementId={agreementId}
          versionNo={model.versionNo}
          dataVersion={dataVersion}
          onClose={() => setRefusing(false)}
          onRefused={onDecided}
          onChanged={() => onChanged()}
          onReload={onReload}
          onUnknown={onUnknown}
        />
      )}
    </section>
  );
}
