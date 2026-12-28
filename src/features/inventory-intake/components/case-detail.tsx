"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { startTransition, useActionState, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { ArrowLeftIcon } from "@/components/icons";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { RequireRole } from "@/features/auth/client";
import { formatDateTime } from "@/lib/format/vietnam-time";

import {
  type CaseDecisionForm,
  decisionAnswer,
  decisionBody,
  type DecisionProblems,
  decisionProblems,
  isBasisReadByAll,
  isDecidable,
  NEW_DECISION,
  proceedingChoices,
  withOutcome,
  withProceeding,
} from "../lib/case-decision-form";
import { runCaseCommand } from "../lib/case-command-flow";
import { answerHints, basisHidden, decisionQuestion, OWNER_ANSWERS, withAccount } from "../lib/case-owner-answer-model";
import { commandOutcome, type IntakeMessage as Message } from "../lib/intake-command";
import { CASES_PATH } from "../lib/intake-routes";
import { REASON_MAX } from "../lib/intake-text";
import { MANAGER_ROLES } from "../lib/intake-viewer";
import { viewAfterFailedRead } from "../lib/read-view";
import {
  ASSET_TYPE_LABEL,
  CASE_OUTCOME_LABEL,
  CASE_SIGNAL_LABEL,
  CASE_STATUS_LABEL,
  labelOf,
  RENTAL_SCOPE_LABEL,
} from "../lib/labels";
import { decideCase, getCase } from "../services/cases-api";
import { toIntakeUiError } from "../services/intake-api";
import type { CaseOutcome, InventoryCase, OwnerAnswer } from "../types";

import { CaseOwnerAnswerSection } from "./case-owner-answer-section";
import { CaseOwnersList } from "./case-owners-list";
import { IntakeMessage } from "./intake-message";
import { Fact, StepCard } from "./step-card";
import { useErrorFocus } from "./use-error-focus";
import { usePageHide } from "./use-page-hide";

const OUTCOMES = Object.keys(CASE_OUTCOME_LABEL) as CaseOutcome[];

type DetailView = { kind: "ready"; item: InventoryCase } | { kind: "error"; correlationId?: string } | { kind: "gone" };

/** `basisRefused`: the server refused the text beside an answer about the owners. */
type DecisionState = { message: Message | null; problems: DecisionProblems; basisRefused: boolean };

const INITIAL: DecisionState = { message: null, problems: {}, basisRefused: false };

const backClass =
  "inline-flex min-h-8 items-center gap-1.5 rounded-full bg-violet-600/90 px-3 py-1.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-violet-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600";

/** `/workspace/inventory-cases/[caseId]`: one case and its decision (spec 4.10). */
export function CaseDetailView({ caseId }: { caseId: string }) {
  return (
    <RequireRole anyOf={MANAGER_ROLES}>
      <CaseDetail caseId={caseId} />
    </RequireRole>
  );
}

/**
 * A case can hold names of landlords, and each look at it is logged. So it lives in memory for one visit: leaving the page
 * drops it with what was typed, and coming back reads it again (P8-D8).
 */
function CaseDetail({ caseId }: { caseId: string }) {
  const t = useTranslations("InventoryIntake");
  const [view, setView] = useState<DetailView | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState<{ message: Message; tone: "error" | "success" } | null>(null);
  /** The page is left, in the app or by the browser: coming back reads the case again. */
  const away = useRef(true);
  /** Number of the newest read; an older answer is dropped. */
  const newest = useRef(0);
  /** Which visit the shown case belongs to, and the visit of now: a command of an earlier one changes and reads nothing. */
  const [visit, setVisit] = useState(0);
  const visitNow = useRef(0);

  /** Answers the case it shows; null for every other answer. */
  const load = useCallback((): Promise<InventoryCase | null> => {
    const mine = ++newest.current;
    return getCase(caseId).then((result) => {
      if (mine !== newest.current) return null;
      if (result.ok) {
        setView({ kind: "ready", item: result.data });
        return result.data;
      }
      const error = toIntakeUiError(result);
      if (error?.kind === "signed-out" || error?.kind === "unavailable") return null;
      if (error?.kind === "not-found" || error?.kind === "forbidden" || error?.kind === "case-not-allowed") {
        setView({ kind: "gone" });
        return null;
      }
      const failed: DetailView = error?.correlationId === undefined ? { kind: "error" } : { kind: "error", correlationId: error.correlationId };
      setView((previous) => viewAfterFailedRead(previous, failed));
      return null;
    });
  }, [caseId]);

  const forget = useCallback(() => {
    away.current = true;
    newest.current += 1;
    visitNow.current += 1;
    setVisit(visitNow.current);
    setView(null);
    setNotice(null);
  }, []);
  usePageHide(forget);
  useEffect(() => {
    const onShow = () => {
      if (!away.current) return;
      away.current = false;
      setAttempt((count) => count + 1);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
  // Next keeps this route hidden (Activity): nothing of the case stays in it.
  useLayoutEffect(() => {
    away.current = false;
    return forget;
  }, [forget]);

  useEffect(() => {
    void load();
  }, [load, attempt]);

  const inThisVisit = () => visit === visitNow.current;
  const reload = async () => (inThisVisit() ? load() : null);
  const show = (item: InventoryCase) => {
    if (!inThisVisit()) return;
    newest.current += 1;
    setView({ kind: "ready", item });
  };
  const gone = () => {
    if (inThisVisit()) setView({ kind: "gone" });
  };
  const notify = (message: Message | null, tone: "error" | "success" = "error") => {
    if (inThisVisit()) setNotice(message === null ? null : { message, tone });
  };

  const back = (
    <Link href={CASES_PATH} prefetch={false} className={backClass}>
      <ArrowLeftIcon size={16} />
      {t("cases.detail.back")}
    </Link>
  );

  return (
    <div className="space-y-4">
      {back}
      {notice !== null && <IntakeMessage value={notice.message} tone={notice.tone} />}
      {view === null && (
        <div role="status" aria-busy="true">
          <span className="sr-only">{t("cases.detail.loading")}</span>
          <div aria-hidden className="h-32 animate-pulse rounded-xl border border-slate-200 bg-slate-100" />
        </div>
      )}
      {view?.kind === "gone" && <Alert>{t("cases.detail.unavailable")}</Alert>}
      {view?.kind === "error" && (
        <div className="space-y-3">
          <Alert tone="error">
            <p>{t("cases.loadFailed")}</p>
            {view.correlationId !== undefined && <p className="mt-1 text-xs">{t("errors.supportCode", { correlationId: view.correlationId })}</p>}
          </Alert>
          <Button variant="secondary" onClick={() => setAttempt((count) => count + 1)}>
            {t("cases.retry")}
          </Button>
        </div>
      )}
      {view?.kind === "ready" && (
        <>
          <CaseFacts item={view.item} />
          <CaseOwnerAnswerSection item={view.item} reload={reload} onAnswered={show} onGone={gone} onNotice={notify} />
          {isDecidable(view.item) && (
            <DecisionForm item={view.item} reload={reload} onDecided={show} onGone={gone} onNotice={notify} />
          )}
        </>
      )}
    </div>
  );
}

function PartsList({ parts }: { parts: readonly { code?: string; location?: string | null }[] }) {
  return (
    <ul className="text-sm text-slate-900">
      {parts.map((part) => (
        <li key={part.code} className="break-words">
          {[part.code, part.location].filter(Boolean).join(" · ")}
        </li>
      ))}
    </ul>
  );
}

function CaseFacts({ item }: { item: InventoryCase }) {
  const t = useTranslations("InventoryIntake");
  const none = t("cases.detail.none");
  const signal = labelOf(CASE_SIGNAL_LABEL, item.signal);
  const status = labelOf(CASE_STATUS_LABEL, item.status);
  const outcome = labelOf(CASE_OUTCOME_LABEL, item.outcome);
  const { intake, candidate } = item;
  const boundary = candidate?.boundary;
  const type = labelOf(ASSET_TYPE_LABEL, boundary?.assetType);
  const layout = labelOf(RENTAL_SCOPE_LABEL, boundary?.layout);
  const matches = candidate?.ownerMatches;
  const owner = matches === true ? "cases.detail.ownerYes" : matches === false ? "cases.detail.ownerNo" : "cases.detail.ownerUnknown";

  return (
    <>
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold text-navy-950">{t("cases.detail.title")}</h1>
        {status !== null && <Badge tone="info">{t(status)}</Badge>}
      </header>
      <StepCard title={t("cases.detail.thisIntake")}>
        <dl className="grid gap-3 sm:grid-cols-3">
          <Fact label={t("cases.detail.signal")}>{signal === null ? none : t(signal)}</Fact>
          <Fact label={t("cases.detail.lead")}>{intake?.leadCode ?? none}</Fact>
          <Fact label={t("cases.detail.ward")}>{intake?.wardName ?? none}</Fact>
        </dl>
        <div>
          <p className="text-sm text-slate-500">{t("cases.detail.parts")}</p>
          <PartsList parts={intake?.parts ?? []} />
        </div>
      </StepCard>
      <StepCard title={t("cases.detail.candidate")}>
        <p className="text-sm font-medium text-slate-900">
          {t(candidate?.kind === "INTAKE" ? "cases.detail.candidateIntake" : "cases.detail.candidateProperty", { code: candidate?.code ?? "" })}
        </p>
        <dl className="grid gap-3 sm:grid-cols-3">
          <Fact label={t("cases.detail.assetType")}>{type === null ? none : t(type)}</Fact>
          <Fact label={t("cases.detail.layout")}>{layout === null ? none : t(layout)}</Fact>
          <Fact label={t("cases.detail.ward")}>{boundary?.wardName ?? none}</Fact>
          <Fact label={t("cases.detail.address")}>{boundary?.addressText ?? none}</Fact>
          <Fact label={t("cases.detail.ownerMatches")}>{t(owner)}</Fact>
        </dl>
        <div>
          <p className="text-sm text-slate-500">{t("cases.detail.units")}</p>
          <PartsList parts={candidate?.units ?? []} />
        </div>
      </StepCard>
      {outcome !== null && (
        <StepCard title={t("cases.decision.title")}>
          <dl className="grid gap-3 sm:grid-cols-3">
            <Fact label={t("cases.detail.outcome")}>{t(outcome)}</Fact>
            {item.decidedAt && <Fact label={t("cases.detail.decidedAt")}>{formatDateTime(item.decidedAt)}</Fact>}
            {item.basis && <Fact label={t("cases.detail.basis")}>{item.basis}</Fact>}
            {basisHidden(item) && <Fact label={t("cases.detail.basis")}>{t("cases.detail.basisHidden")}</Fact>}
          </dl>
        </StepCard>
      )}
    </>
  );
}

type DecisionFormProps = {
  item: InventoryCase;
  /** Reads the case again; null when nothing new is shown. */
  reload(): Promise<InventoryCase | null>;
  onDecided(item: InventoryCase): void;
  onGone(): void;
  /** A message that outlives this form: the read after a refusal can show a case nobody may decide any more. */
  onNotice(message: Message | null): void;
};

function DecisionForm({ item, reload, onDecided, onGone, onNotice }: DecisionFormProps) {
  const t = useTranslations("InventoryIntake");
  const [form, setForm] = useState<CaseDecisionForm>(NEW_DECISION);
  const outcomeId = useId();
  const proceedingId = useId();
  const answerId = useId();
  const answerHintsId = useId();
  const basisId = useId();
  const readByAllId = useId();
  const notYoursId = useId();
  const question = decisionQuestion(item, form);

  const [state, dispatch, pending] = useActionState(async (): Promise<DecisionState> => {
    const problems = decisionProblems(form, item);
    if (Object.keys(problems).length > 0) return { ...INITIAL, problems };
    onNotice(null);
    const body = decisionBody(form, item);
    const { step, mustForget } = await runCaseCommand({ send: () => decideCase(item.caseId ?? "", body), reload });
    if (step.kind === "done") {
      onDecided(step.data);
      return INITIAL;
    }
    if (step.kind === "leave" || mustForget) onGone();
    if (step.kind === "fields" && body.ownerAnswer !== undefined) {
      if (step.fields.includes("ownerAnswer")) {
        // The owners are no longer two people to tell apart.
        onNotice({ key: (await reload()) === null ? "errors.retry" : "cases.decision.answerNotNeeded" });
        return INITIAL;
      }
      if (step.fields.includes("basis")) return { ...INITIAL, basisRefused: true };
    }
    const { state: outcome, notice } = commandOutcome(step);
    if (notice !== null) onNotice(notice);
    return { ...INITIAL, message: outcome.message };
  }, INITIAL);
  const formRef = useErrorFocus(state);

  const choices = form.outcome === "SAME_ASSET" ? proceedingChoices(item) : [];
  const outcomeError = state.problems.outcome === undefined ? undefined : t("cases.decision.required");
  const proceedingError = state.problems.proceeding === undefined ? undefined : t("cases.decision.required");
  const answerError = state.problems.ownerAnswer === "required" ? t("cases.decision.required") : undefined;
  const basisError =
    state.problems.basis !== undefined ? t(`text.${state.problems.basis}`) : state.basisRefused ? t("cases.decision.basisRefused") : undefined;
  const asks = question.kind === "ask";
  // Once a ruling has named landlords here, what is written can speak of them: the hint stays with the text.
  const [named, setNamed] = useState(false);
  if (asks && !named) setNamed(true);
  const notYours = question.kind === "notYours";
  const readByAll = isBasisReadByAll(form, item);

  return (
    <StepCard title={t("cases.decision.title")}>
      {/*
        Not `action`: React resets a form after its action, a controlled select then reads as its placeholder, and nothing
        here renders again to repaint it. A decision is final, so a refusal must leave on screen what the next Save sends.
      */}
      <form
        ref={formRef}
        noValidate
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          startTransition(() => dispatch());
        }}
      >
        {state.message !== null && <IntakeMessage value={state.message} />}
        <fieldset disabled={pending} className="max-w-xl space-y-3">
          <FormField id={outcomeId} label={t("cases.decision.outcome")} required error={outcomeError}>
            <Select
              id={outcomeId}
              value={form.outcome}
              invalid={outcomeError !== undefined}
              aria-required
              aria-describedby={describedBy(outcomeId, outcomeError)}
              onChange={(event) => setForm(withOutcome(form, event.target.value as CaseDecisionForm["outcome"]))}
            >
              <option value="">{t("cases.decision.outcomePlaceholder")}</option>
              {OUTCOMES.map((value) => (
                <option key={value} value={value}>
                  {t(CASE_OUTCOME_LABEL[value])}
                </option>
              ))}
            </Select>
          </FormField>
          {choices.length > 0 && (
            <FormField id={proceedingId} label={t("cases.decision.proceeding")} required error={proceedingError}>
              <Select
                id={proceedingId}
                value={form.proceedingIntakeId}
                invalid={proceedingError !== undefined}
                aria-required
                aria-describedby={describedBy(proceedingId, proceedingError)}
                onChange={(event) => setForm(withProceeding(form, event.target.value))}
              >
                <option value="">{t("cases.decision.proceedingPlaceholder")}</option>
                {choices.map((choice) => (
                  <option key={choice.intakeId} value={choice.intakeId}>
                    {t("cases.decision.proceedingOption", { code: choice.code })}
                  </option>
                ))}
              </Select>
            </FormField>
          )}
          {asks && (
            <div className="space-y-3">
              <CaseOwnersList waiting={question.waiting} other={question.other} />
              <p className="text-xs text-slate-500">{t("cases.owners.logged")}</p>
              <FormField id={answerId} label={t("cases.decision.ownerAnswer")} required error={answerError}>
                <Select
                  id={answerId}
                  value={decisionAnswer(form, item)}
                  invalid={answerError !== undefined}
                  aria-required
                  aria-describedby={[describedBy(answerId, answerError), answerHintsId].filter(Boolean).join(" ")}
                  onChange={(event) => setForm({ ...form, ownerAnswer: { value: event.target.value as OwnerAnswer | "", about: question.about } })}
                >
                  <option value="">{t("cases.answer.placeholder")}</option>
                  {OWNER_ANSWERS.map((value) => (
                    <option key={value} value={value}>
                      {t(`cases.answer.${value}`)}
                    </option>
                  ))}
                </Select>
              </FormField>
              {/* Beside an error too: what an answer ends has to be read before it is given. */}
              <div id={answerHintsId} className="space-y-1 text-caption text-ink-muted">
                {answerHints(OWNER_ANSWERS, { account: withAccount(question.waiting, question.other), ends: false }).map((key) => (
                  <p key={key}>{t(key)}</p>
                ))}
              </div>
            </div>
          )}
          <FormField
            id={basisId}
            label={t("cases.decision.basis")}
            required
            error={basisError}
            hint={named ? t("cases.decision.basisHint") : undefined}
          >
            <Textarea
              id={basisId}
              rows={3}
              autoComplete="off"
              spellCheck={false}
              maxLength={REASON_MAX * 2}
              value={form.basis}
              invalid={basisError !== undefined}
              aria-required
              aria-describedby={[describedBy(basisId, basisError, named), readByAll && readByAllId].filter(Boolean).join(" ") || undefined}
              onChange={(event) => setForm({ ...form, basis: event.target.value })}
            />
          </FormField>
          {/* Beside an error too, as the hints of the answer. */}
          {readByAll && (
            <p id={readByAllId} className="text-caption text-ink-muted">
              {t("cases.decision.basisReadByAll")}
            </p>
          )}
        </fieldset>
        {/* Always there: the button is off and takes no focus, so a screen reader hears here why. */}
        <p id={notYoursId} role="status" className={notYours ? "max-w-xl text-sm text-slate-700" : "sr-only"}>
          {notYours && t("cases.decision.notYours")}
        </p>
        <Button type="submit" pending={pending} disabled={notYours} aria-describedby={notYours ? notYoursId : undefined}>
          {pending ? t("cases.decision.saving") : t("cases.decision.submit")}
        </Button>
      </form>
    </StepCard>
  );
}
