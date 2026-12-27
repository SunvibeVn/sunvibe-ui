"use client";

import { useTranslations } from "next-intl";
import { startTransition, useActionState, useId, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatDate, formatDateTime } from "@/lib/format/vietnam-time";

import { runCaseCommand } from "../lib/case-command-flow";
import { caseAnswerBody, type CaseAnswerForm, type CaseAnswerProblems, caseAnswerProblems, chosenRow, NEW_CASE_ANSWER } from "../lib/case-owner-answer-form";
import { answerFor, answerHints, type AnswerRow, answerRows, NO_ANSWER, paperOf, withAccount } from "../lib/case-owner-answer-model";
import { commandOutcome, type IntakeMessage as Message } from "../lib/intake-command";
import { REASON_MAX } from "../lib/intake-text";
import { answerCaseOwner } from "../services/cases-api";
import type { CaseOwnerAnswerInput, InventoryCase, OwnerAnswer } from "../types";

import { CaseOwnersList } from "./case-owners-list";
import { IntakeMessage } from "./intake-message";
import { StepCard } from "./step-card";
import { useErrorFocus } from "./use-error-focus";

type CaseOwnerAnswerSectionProps = {
  item: InventoryCase;
  /** Reads the case again; null when nothing new is shown. */
  reload(): Promise<InventoryCase | null>;
  onAnswered(item: InventoryCase): void;
  onGone(): void;
  onNotice(message: Message | null, tone?: "error" | "success"): void;
};

/** Whether the owners of a decided case are one person: what was said, and the form for whoever may say it now (PU-6). */
export function CaseOwnerAnswerSection(props: CaseOwnerAnswerSectionProps) {
  const t = useTranslations("InventoryIntake");
  const rows = answerRows(props.item);
  if (rows.length === 0) return null;
  const mayAnswer = rows.some((row) => row.choices.length > 0);
  const named = rows.some((row) => row.owner !== null);
  return (
    <StepCard title={t("cases.answer.title")}>
      <p className="text-sm text-slate-600">{t("cases.answer.intro")}</p>
      {named && <p className="text-xs text-slate-500">{t("cases.owners.logged")}</p>}
      <ul className="space-y-4">
        {rows.map((row) => (
          <li key={row.proofId} className="space-y-2">
            <RowText row={row} />
          </li>
        ))}
      </ul>
      {mayAnswer && <AnswerForm {...props} rows={rows} />}
      {!mayAnswer && !named && rows.some((row) => row.due) && <p className="text-sm text-slate-700">{t("cases.answer.whoCan")}</p>}
    </StepCard>
  );
}

function RowText({ row }: { row: AnswerRow }) {
  const t = useTranslations("InventoryIntake");
  const { owner, otherNow, otherOwner, answer, answeredAt, due, choices } = row;
  return (
    <>
      {owner === null ? <p className="text-sm text-slate-700">{t("cases.answer.notShown")}</p> : <CaseOwnersList waiting={owner} other={otherNow} />}
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-900">
        <p>
          {answer === null
            ? t("cases.answer.none")
            : answeredAt === null
              ? t(`cases.answer.${answer}`)
              : t("cases.answer.said", { answer: t(`cases.answer.${answer}`), time: formatDateTime(answeredAt) })}
        </p>
        {due && <Badge tone="warning">{t("cases.answerDue")}</Badge>}
      </div>
      {answer !== null && otherOwner !== null && (
        <p className="text-sm break-words text-slate-600">
          {otherOwner.kind === "ACCOUNT" ? t("cases.answer.aboutAccount") : t("cases.answer.about", { name: otherOwner.fullName ?? t("cases.detail.none") })}
        </p>
      )}
      {answer !== null && due && <p className="text-sm text-slate-700">{t("cases.answer.dueAgain")}</p>}
      {/* At its landlord: the form below can be about another one. */}
      {owner !== null && answer !== null && choices.length === 0 && <p className="text-sm text-slate-700">{t("cases.answer.byAnother")}</p>}
    </>
  );
}

/** `basisRefused`: the server refused the text. */
type AnswerState = { message: Message | null; problems: CaseAnswerProblems; basisRefused: boolean };

const INITIAL: AnswerState = { message: null, problems: {}, basisRefused: false };

/**
 * The answer was stored although its reply was lost: it stands now, and it did not before, or it was due once more. Nobody
 * can correct their own answer, so one that this person may correct is somebody else's.
 */
const isStored = (item: InventoryCase | null, sent: CaseOwnerAnswerInput): boolean =>
  item !== null && answerRows(item).some((row) => row.proofId === sent.proofId && row.answer === sent.answer && !row.due && row.choices.length === 0);

function AnswerForm({ item, rows, reload, onAnswered, onGone, onNotice }: CaseOwnerAnswerSectionProps & { rows: readonly AnswerRow[] }) {
  const t = useTranslations("InventoryIntake");
  const [form, setForm] = useState<CaseAnswerForm>(NEW_CASE_ANSWER);
  const prefix = useId();
  const id = (name: string) => `${prefix}-${name}`;

  const [state, dispatch, pending] = useActionState(async (): Promise<AnswerState> => {
    const problems = caseAnswerProblems(form, item);
    if (Object.keys(problems).length > 0) return { ...INITIAL, problems };
    onNotice(null);
    const body = caseAnswerBody(form, item);
    const { step, read, mustForget, mayBeStored } = await runCaseCommand({ send: () => answerCaseOwner(item.caseId ?? "", body), reload });
    if (step.kind === "done" || (mayBeStored && isStored(read, body))) {
      if (step.kind === "done") onAnswered(step.data);
      setForm(NEW_CASE_ANSWER);
      onNotice({ key: "cases.answer.saved" }, "success");
      return INITIAL;
    }
    if (step.kind === "leave" || mustForget) onGone();
    if (step.kind === "fields" && step.fields.includes("basis")) return { ...INITIAL, basisRefused: true };
    const { state: outcome, notice } = commandOutcome(step);
    // Here the refusal has two causes, and neither is the case itself.
    if (notice !== null) onNotice(notice.key === "errors.case-not-allowed" ? { ...notice, key: "cases.answer.notAllowed" } : notice);
    return { ...INITIAL, message: outcome.message };
  }, INITIAL);
  const formRef = useErrorFocus(state);

  const open = rows.filter((row) => row.choices.length > 0);
  const row = chosenRow(form, rows);
  /** The select names the landlord only when there is one to pick. */
  const saysWhom = rows.length > 1 && open.length === 1;
  const corrects = row !== null && row.answer !== null && !row.due;
  const title = corrects ? "cases.answer.correct" : row !== null && row.answer !== null ? "cases.answer.again" : "cases.answer.give";
  const required = t("cases.decision.required");
  const ownerError = state.problems.owner === undefined ? undefined : required;
  const answerError = state.problems.answer === undefined ? undefined : required;
  const basisError =
    state.problems.basis !== undefined ? t(`text.${state.problems.basis}`) : state.basisRefused ? t("cases.decision.basisRefused") : undefined;

  const ownerText = ({ owner }: AnswerRow): string => {
    if (owner === null) return t("cases.detail.none");
    if (owner.kind === "ACCOUNT") return t("cases.owners.accountShort");
    const paper = paperOf(owner);
    return [owner.fullName ?? t("cases.detail.none"), paper === null ? null : t("cases.owners.paper", { document: t(paper.document), date: formatDate(paper.date) })]
      .filter(Boolean)
      .join(" · ");
  };

  return (
    // Not `action`: React resets a form after its action, and a controlled select then reads as its placeholder.
    <form
      ref={formRef}
      noValidate
      aria-labelledby={id("title")}
      className="space-y-3 border-t border-slate-200 pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(() => dispatch());
      }}
    >
      <h3 id={id("title")} className="text-sm font-semibold text-slate-900">
        {t(title)}
      </h3>
      {row !== null && saysWhom && (
        <p id={id("about")} className="text-sm break-words text-slate-900">
          {row.owner?.kind === "ACCOUNT" ? t("cases.answer.isAboutAccount") : t("cases.answer.isAbout", { owner: ownerText(row) })}
        </p>
      )}
      {corrects && <p className="text-sm text-slate-700">{t("cases.answer.correctHint")}</p>}
      {state.message !== null && <IntakeMessage value={state.message} />}
      <fieldset disabled={pending} className="min-w-0 max-w-xl space-y-3">
        {open.length > 1 && (
          <FormField id={id("owner")} label={t("cases.answer.which")} required error={ownerError}>
            <Select
              id={id("owner")}
              value={row?.proofId ?? ""}
              invalid={ownerError !== undefined}
              aria-required
              aria-describedby={describedBy(id("owner"), ownerError)}
              // An answer is about one landlord: with another one it is asked anew.
              onChange={(event) => setForm({ ...form, proofId: event.target.value, answer: NO_ANSWER })}
            >
              <option value="">{t("cases.answer.whichPlaceholder")}</option>
              {open.map((candidate) => (
                <option key={candidate.proofId} value={candidate.proofId}>
                  {ownerText(candidate)}
                </option>
              ))}
            </Select>
          </FormField>
        )}
        {row !== null && (
          <>
            <FormField id={id("answer")} label={t("cases.answer.title")} required error={answerError}>
              <Select
                id={id("answer")}
                value={answerFor(form.answer, row.about, row.choices)}
                invalid={answerError !== undefined}
                aria-required
                aria-describedby={[saysWhom && id("about"), describedBy(id("answer"), answerError), id("hints")].filter(Boolean).join(" ")}
                onChange={(event) => setForm({ ...form, answer: { value: event.target.value as OwnerAnswer | "", about: row.about } })}
              >
                <option value="">{t("cases.answer.placeholder")}</option>
                {row.choices.map((value) => (
                  <option key={value} value={value}>
                    {t(`cases.answer.${value}`)}
                  </option>
                ))}
              </Select>
            </FormField>
            {/* Beside an error too: what an answer ends has to be read before it is given. */}
            <div id={id("hints")} className="space-y-1 text-caption text-ink-muted">
              {answerHints(row.choices, { account: withAccount(row.owner, row.otherNow ?? row.otherOwner), ends: row.answer === "SAME_PERSON" }).map((key) => (
                <p key={key}>{t(key)}</p>
              ))}
            </div>
          </>
        )}
        <FormField id={id("basis")} label={t("cases.decision.basis")} required error={basisError} hint={t("cases.decision.basisHint")}>
          <Textarea
            id={id("basis")}
            rows={3}
            autoComplete="off"
            spellCheck={false}
            maxLength={REASON_MAX * 2}
            value={form.basis}
            invalid={basisError !== undefined}
            aria-required
            aria-describedby={describedBy(id("basis"), basisError, true)}
            onChange={(event) => setForm({ ...form, basis: event.target.value })}
          />
        </FormField>
      </fieldset>
      <Button type="submit" pending={pending}>
        {pending ? t("cases.answer.saving") : t("cases.answer.submit")}
      </Button>
    </form>
  );
}
