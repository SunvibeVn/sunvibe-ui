"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { rereadAfter, type UnsureOutcome } from "@/features/lead-shared";
import { useUnsureAnswer } from "@/features/lead-shared/client";

import {
  draftBody,
  type DraftField,
  type DraftForm,
  draftProblems,
  type DraftProblems,
  EARLIEST_DATE,
  LATEST_DATE,
} from "../lib/agreement-draft-form";
import { type DraftOutcome, submitDraft } from "../lib/agreement-draft-flow";
import { agreementPath } from "../lib/agreement-model";
import type { EligibilityKey } from "../lib/reason-text";

import { UnsureNotice } from "./unsure-notice";

type DraftDialogProps = {
  leadId: string;
  unitId: string;
  /** Null when the unit row is missing: the dialog says "A unit with no code". */
  unitCode: string | null;
  /**
   * Cancel, Esc, the backdrop or the close button, while no create runs, or a draft created while the route was hidden: the
   * section closes the dialog.
   */
  onClose: () => void;
  /** A refusal: the section reads the eligibility again and keeps its list meanwhile (spec section 6). */
  onRefused: () => void;
  /** After an outcome nobody knows: reads the eligibility again, and answers whether it could (SV-523). */
  onUnknown: () => Promise<boolean>;
};

/** What the last submit left on screen: the client checks' problems, or the answer of the server. */
type DraftState = { problems: DraftProblems; outcome: DraftOutcome | UnsureOutcome | null; round: number };

const INITIAL: DraftState = { problems: {}, outcome: null, round: 0 };
const EMPTY_FORM: DraftForm = { startDate: "", endDate: "" };

const REFUSAL_TEXT = {
  exists: "draft.errors.exists",
  notAssignee: "draft.errors.notAssignee",
  notFound: "draft.errors.notFound",
  conflict: "draft.errors.conflict",
} as const satisfies Record<string, EligibilityKey>;

/**
 * "Draft an agreement" for one unit of the lead's basis (brokerage-agreement US-1, S2-D14): the unit, long-term rental,
 * the start and end dates. The period is checked here as the server checks it (BR-6) and nothing is sent while it
 * fails. "Create the draft" sends one request: it is disabled while the request runs, and a click meanwhile sends
 * nothing; nothing closes the dialog meanwhile, so the answer is always read here. A created draft moves to its page, or
 * closes the dialog when the person has gone on to another page meanwhile; every other answer keeps the dialog open with
 * the dates typed.
 */
export function AgreementDraftDialog({ leadId, unitId, unitCode, onClose, onRefused, onUnknown }: DraftDialogProps) {
  const t = useTranslations("BrokerageAgreement");
  const router = useRouter();
  const [form, setForm] = useState<DraftForm>(EMPTY_FORM);

  /** Set when a submit is pressed, cleared when it ends: a click meanwhile sends nothing. */
  const sending = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);
  /** False while Next hides the route and once the dialog is gone: whoever went on to another page stays there (SV-509). */
  const shown = useRef(false);
  useLayoutEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);

  const [state, setState] = useState<DraftState>(INITIAL);
  const [pending, setPending] = useState(false);

  // Not an async form action: React would hold back the transition with which Next leaves the page until the answer came,
  // and this page would still count as shown then (SV-509).
  const send = async () => {
    const end = (result: Omit<DraftState, "round">) => {
      sending.current = false;
      setPending(false);
      setState((prev) => ({ ...result, round: prev.round + 1 }));
    };
    try {
      const problems = draftProblems(form);
      if (Object.keys(problems).length > 0) return end({ problems, outcome: null });
      const outcome = await rereadAfter(await submitDraft(draftBody(form, leadId, unitId)), onUnknown);
      if (outcome.kind === "created") {
        if (shown.current) router.push(agreementPath(outcome.agreementId));
        else onClose();
      } else if (outcome.kind === "refused") onRefused();
      end({ problems: {}, outcome });
    } catch {
      end({ problems: {}, outcome: { kind: "failed" } });
    }
  };

  const unsure = useUnsureAnswer(state.outcome, onUnknown);

  const submit = () => {
    if (sending.current || state.outcome?.kind === "created" || unsure.held) return;
    sending.current = true;
    setPending(true);
    void send();
  };

  // After client problems or a date the server refused, the first date in error takes the focus; else the message does.
  useEffect(() => {
    if (state.round === 0 || state.outcome?.kind === "created") return;
    const field = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    (field ?? messageRef.current)?.focus();
  }, [state]);

  const formId = useId();
  const startId = useId();
  const endId = useId();

  const { problems, outcome } = state;
  const rejected: readonly DraftField[] = outcome?.kind === "invalid" ? outcome.fields : [];
  const fieldError = (field: DraftField) => {
    const problem = problems[field];
    return problem === undefined ? undefined : t(`draft.errors.${problem}`);
  };
  const startError = fieldError("startDate");
  const endError = fieldError("endDate");
  const edit = (field: DraftField) => (event: { target: { value: string } }) => {
    const { value } = event.target;
    setForm((current) => ({ ...current, [field]: value }));
  };

  const support =
    outcome !== null && "correlationId" in outcome && outcome.correlationId !== undefined ? (
      <p className="mt-1 text-xs">{t("eligibility.supportCode", { correlationId: outcome.correlationId })}</p>
    ) : null;

  let message = null;
  if (outcome?.kind === "refused") {
    message =
      outcome.reason === "notEligible" ? (
        <Alert tone="error">
          <p>{t("draft.errors.notEligible")}</p>
          {outcome.groupKeys.map((key, index) => (
            <p key={`${index}:${key}`} className="mt-1">
              {t(key)}
            </p>
          ))}
        </Alert>
      ) : (
        <Alert tone="error">
          <p>{t(REFUSAL_TEXT[outcome.reason])}</p>
        </Alert>
      );
  } else if (outcome?.kind === "invalid" || outcome?.kind === "failed") {
    message = (
      <Alert tone="error">
        <p>{t("draft.errors.failed")}</p>
        {support}
      </Alert>
    );
  }

  const busy = pending || outcome?.kind === "created";
  const close = () => {
    if (!busy) onClose();
  };

  return (
    <Dialog
      open
      onClose={close}
      title={t("draft.title")}
      closeLabel={busy ? undefined : t("draft.cancel")}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={close}>
            {t("draft.cancel")}
          </Button>
          <Button type="submit" form={formId} pending={pending} disabled={busy || unsure.held}>
            {t("draft.submit")}
          </Button>
        </>
      }
    >
      <form ref={formRef} id={formId} action={submit} noValidate className="space-y-4">
        {message !== null && (
          <div ref={messageRef} tabIndex={-1} className="outline-none">
            {message}
          </div>
        )}
        <UnsureNotice ref={messageRef} answer={unsure} />
        <div className="space-y-1 text-sm text-slate-800">
          <p className="break-words font-semibold">{t("draft.unit", { code: unitCode ?? t("eligibility.noCode") })}</p>
          <p>{t("draft.transactionType", { type: t("transactionType.LONG_TERM_RENT") })}</p>
        </div>
        <fieldset disabled={busy} className="space-y-4">
          <FormField id={startId} label={t("draft.startDate")} error={startError}>
            <Input
              id={startId}
              type="date"
              min={EARLIEST_DATE}
              max={LATEST_DATE}
              value={form.startDate}
              invalid={startError !== undefined || rejected.includes("startDate")}
              aria-describedby={describedBy(startId, startError)}
              onChange={edit("startDate")}
            />
          </FormField>
          <FormField id={endId} label={t("draft.endDate")} error={endError} hint={t("draft.periodHint")}>
            <Input
              id={endId}
              type="date"
              min={EARLIEST_DATE}
              max={LATEST_DATE}
              value={form.endDate}
              invalid={endError !== undefined || rejected.includes("endDate")}
              aria-describedby={describedBy(endId, endError, true)}
              onChange={edit("endDate")}
            />
          </FormField>
        </fieldset>
      </form>
    </Dialog>
  );
}
