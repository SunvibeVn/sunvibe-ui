"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { describedBy, FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { formatVnd, WHOLE_AMOUNT } from "@/features/lead-shared";

import { type ChecklistProblem, MONEY_MAX } from "../../schemas/checklist";
import { SurveyTextField } from "../survey/survey-text-field";

import { checklistProblemText } from "./checklist-copy";
import { FeeList } from "./fee-list";
import { ProblemText } from "./problem-text";

/** How a field's value is entered (survey-checklist spec 4.6). */
export type ValueKind =
  | { kind: "text"; max: number; rows?: number }
  | { kind: "integer"; min: number; max: number }
  | { kind: "area" }
  | { kind: "date"; max?: string }
  | { kind: "enum"; options: readonly { value: string; label: string }[] }
  | { kind: "fit" }
  | { kind: "actualAccess" }
  | { kind: "areaCheck" }
  | { kind: "observation" }
  | { kind: "rent" }
  | { kind: "deposit" }
  | { kind: "charge" }
  | { kind: "fees" }
  | { kind: "pets" };

type Json = Record<string, unknown>;
type Problems = Readonly<Record<string, ChecklistProblem>>;

type ValueEditorProps = {
  id: string;
  label: string;
  kind: ValueKind;
  value: unknown;
  onChange(value: unknown): void;
  /** Problems below the value, by relative path ("" for the value itself, `amount`, `reason`, ...). */
  problems: Problems;
  /** The save check `problems` come from, by identity: the fee rows keep each message with its fee (SV-324). */
  check?: unknown;
  disabled?: boolean;
};

const CHARGE_UNITS = ["PER_MONTH", "PER_KWH", "PER_M3", "PER_PERSON_PER_MONTH", "PER_VEHICLE_PER_MONTH", "ONE_OFF"] as const;

/** A number typed as text: shows what the user typed while it reads as the value, else the value. */
function NumberInput({
  id,
  label,
  value,
  onChange,
  decimals,
  thousands = false,
  error,
  disabled,
  lineId,
  onLeave,
}: {
  id: string;
  label: string;
  value: number | null;
  onChange(value: number | null): void;
  decimals: boolean;
  /** Only a money amount: it reads by the whole-amount rule (groups of three). Elsewhere a dot or comma is a decimal point. */
  thousands?: boolean;
  error?: string;
  disabled?: boolean;
  /** The line under a money amount, when the box is described by it. */
  lineId?: string;
  onLeave?(): void;
}) {
  const [raw, setRaw] = useState(value === null ? "" : String(value));
  const parse = (text: string): number | null => {
    const typed = text.trim();
    if (typed === "") return null;
    // Money: the SV-176 whole-amount rule. Elsewhere a dot or comma is a decimal point, and a decimal has one digit
    // after it (the template's area has one decimal), so 34.425 and 1.200 are refused, never read as 34425 or 1.2.
    if (thousands) return WHOLE_AMOUNT.test(typed) ? Number(typed.replace(/[\s.,]/g, "")) : Number.NaN;
    if (!(decimals ? /^\d+([.,]\d?)?$/ : /^\d+$/).test(typed)) return Number.NaN;
    return Number(typed.replace(",", "."));
  };
  const shown = parse(raw) === value || (Number.isNaN(parse(raw)) && value === null) ? raw : value === null ? "" : String(value);
  // survey-checklist SV-247: a number that did not read is refused and says so, after the user leaves the cell or when
  // the save check holds a problem on it; the typed text stays.
  const t = useTranslations("OwnerLeads");
  const [left, setLeft] = useState(false);
  const notRead = shown === raw && raw.trim() !== "" && Number.isNaN(parse(raw));
  const message = notRead && (left || error !== undefined) ? checklistProblemText(t, "invalid") : error;
  return (
    <FormField id={id} label={label} error={message}>
      <Input
        id={id}
        spellCheck={false}
        inputMode={decimals ? "decimal" : "numeric"}
        value={shown}
        disabled={disabled}
        invalid={message !== undefined}
        aria-describedby={[describedBy(id, message), lineId].filter(Boolean).join(" ") || undefined}
        onBlur={() => {
          setLeft(true);
          onLeave?.();
        }}
        onChange={(event) => {
          setLeft(false);
          setRaw(event.target.value);
          const next = parse(event.target.value);
          onChange(next === null || Number.isNaN(next) ? null : next);
        }}
      />
    </FormField>
  );
}

/**
 * A whole VND amount, typed with or without thousands separators. The line under it shows the amount the save sends, as
 * in the requirement dialog: `12,500` reads as 12500 (SV-269). Only for an amount typed here: one that is stored is not
 * "to send". A screen reader hears it once, when the field is left, and not at each key: until then the line is neither
 * a live region nor the description of the field.
 */
function MoneyInput({
  min = 0,
  onChange,
  ...props
}: {
  id: string;
  label: string;
  value: unknown;
  onChange(amount: number | null): void;
  /** The least amount the save takes; one it refuses is not shown as sent. */
  min?: number;
  error?: string;
  disabled?: boolean;
}) {
  const t = useTranslations("OwnerLeads");
  /** The amount as last typed here, and whether the field was left since; another amount came from outside. */
  const [typed, setTyped] = useState<{ amount: number | null; left: boolean } | null>(null);
  const amount = typeof props.value === "number" ? props.value : null;
  const sendable = amount !== null && amount >= min && amount <= MONEY_MAX;
  const line = sendable && typed?.amount === amount ? t("requirement.amountToSend", { amount: formatVnd(amount) }) : "";
  const lineId = `${props.id}-send`;
  return (
    <div data-seen-whole className="space-y-1.5">
      <NumberInput
        {...props}
        value={amount}
        onChange={(next) => {
          setTyped({ amount: next, left: false });
          onChange(next);
        }}
        decimals={false}
        thousands
        lineId={line !== "" && typed?.left ? lineId : undefined}
        onLeave={() => setTyped((was) => was && { ...was, left: true })}
      />
      {/* The height of one line is kept while it is empty, so that a first amount moves nothing where it fits in one. */}
      <p id={lineId} className="min-h-4 text-xs wrap-anywhere text-slate-600">
        {line}
      </p>
      <p aria-live="polite" className="sr-only">
        {typed?.left ? line : ""}
      </p>
    </div>
  );
}

function Choice({
  id,
  label,
  value,
  options,
  onChange,
  error,
  disabled,
  placeholder,
}: {
  id: string;
  label: string;
  value: string | null;
  options: readonly { value: string; label: string }[];
  onChange(value: string | null): void;
  error?: string;
  disabled?: boolean;
  placeholder: string;
}) {
  return (
    <FormField id={id} label={label} error={error}>
      <Select
        id={id}
        value={value ?? ""}
        disabled={disabled}
        invalid={error !== undefined}
        aria-describedby={describedBy(id, error)}
        onChange={(event) => onChange(event.target.value === "" ? null : event.target.value)}
      >
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </FormField>
  );
}

/** The value part of a field control, by kind; every sub-input has its label and its own message. */
export function ValueEditor({ id, label, kind, value, onChange, problems, check, disabled }: ValueEditorProps) {
  const t = useTranslations("OwnerLeads");
  const error = (path: string, fieldKind: "text" | "date" = "text", max?: number) => {
    const problem = problems[path];
    return problem === undefined ? undefined : checklistProblemText(t, problem, fieldKind, max);
  };
  /** The message of one input of a fee; none for a fee the last check did not see. */
  const feeError = (place: number | null, ...of: Parameters<typeof error>) => {
    const [path, ...rest] = of;
    return place === null ? undefined : error(`${place}.${path}`, ...rest);
  };
  const v = (value ?? {}) as Json;
  const set = (patch: Json) => onChange({ ...v, ...patch });
  const choose = t("checklist.panel.choose");
  const text = (path: string, fieldLabel: string, current: unknown, max: number, rows: number, patch: (next: string) => Json, hint?: string) => (
    <SurveyTextField
      id={`${id}-${path}`}
      label={fieldLabel}
      rows={rows}
      hint={hint}
      value={typeof current === "string" ? current : ""}
      onChange={(next) => set(patch(next))}
      error={error(path, "text", max)}
    />
  );

  switch (kind.kind) {
    case "text":
      return (
        <SurveyTextField
          id={id}
          label={label}
          rows={kind.rows}
          value={typeof value === "string" ? value : ""}
          onChange={(next) => onChange(next)}
          error={error("", "text", kind.max)}
        />
      );
    case "integer":
    case "area":
      return (
        <NumberInput
          id={id}
          label={label}
          value={typeof value === "number" ? value : null}
          onChange={onChange}
          decimals={kind.kind === "area"}
          error={error("")}
          disabled={disabled}
        />
      );
    case "date":
      return (
        <SurveyTextField
          id={id}
          type="date"
          max={kind.max}
          label={label}
          value={typeof value === "string" ? value : ""}
          onChange={(next) => onChange(next === "" ? null : next)}
          error={error("", "date")}
        />
      );
    case "enum":
      return (
        <Choice
          id={id}
          label={label}
          value={typeof value === "string" ? value : null}
          options={kind.options}
          onChange={onChange}
          error={error("")}
          disabled={disabled}
          placeholder={choose}
        />
      );
    case "fit":
      return (
        <div className="space-y-3">
          <Choice
            id={`${id}-assessment`}
            label={label}
            value={(v.assessment as string | undefined) ?? null}
            options={(["IN_SCOPE", "OUT_OF_SCOPE", "UNDETERMINED"] as const).map((item) => ({ value: item, label: t(`checklist.values.fit.${item}`) }))}
            onChange={(assessment) => set({ assessment, reason: v.reason ?? "" })}
            error={error("assessment")}
            disabled={disabled}
            placeholder={choose}
          />
          {text("reason", t("checklist.fields.fitReason"), v.reason, 1000, 2, (reason) => ({ reason }))}
        </div>
      );
    case "actualAccess":
      return (
        <div className="space-y-3">
          <Choice
            id={`${id}-extent`}
            label={label}
            value={(v.extent as string | undefined) ?? null}
            options={(["ENTERED_ALL", "ENTERED_PART"] as const).map((item) => ({ value: item, label: t(`checklist.values.extent.${item}`) }))}
            // The note belongs to "part", as the note of an observation belongs to its answer.
            onChange={(extent) => set({ extent, note: extent === "ENTERED_PART" ? (v.note ?? null) : null })}
            error={error("extent")}
            disabled={disabled}
            placeholder={choose}
          />
          {v.extent === "ENTERED_PART" && text("note", t("checklist.fields.accessNote"), v.note, 500, 2, (note) => ({ note }))}
        </div>
      );
    case "areaCheck":
      return (
        <div className="space-y-3">
          <Choice
            id={`${id}-result`}
            label={t("checklist.fields.checkResult")}
            value={(v.result as string | undefined) ?? null}
            options={(["INSPECTED", "NOT_ENTERED"] as const).map((item) => ({ value: item, label: t(`checklist.values.areaCheck.${item}`) }))}
            // Only "Not entered" shows a note at once; "Inspected" asks first whether there is anything to note.
            onChange={(result) =>
              onChange({
                result,
                noneObserved: null,
                note: result === "NOT_ENTERED" ? (v.note ?? null) : null,
                notEnteredReason: result === "NOT_ENTERED" ? (v.notEnteredReason ?? "") : null,
              })
            }
            error={error("result")}
            disabled={disabled}
            placeholder={choose}
          />
          {v.result === "INSPECTED" && (
            <>
              <Choice
                id={`${id}-none`}
                label={t("checklist.fields.noneObserved")}
                value={v.noneObserved === true ? "yes" : v.noneObserved === false ? "no" : null}
                options={[
                  { value: "yes", label: t("checklist.fields.nothingSeen") },
                  { value: "no", label: t("checklist.fields.somethingSeen") },
                ]}
                onChange={(next) => set({ noneObserved: next === null ? null : next === "yes", note: next === "no" ? (v.note ?? null) : null })}
                error={error("noneObserved")}
                disabled={disabled}
                placeholder={choose}
              />
              {v.noneObserved === false && text("note", t("checklist.fields.checkNote"), v.note, 1000, 2, (note) => ({ note }))}
            </>
          )}
          {v.result === "NOT_ENTERED" && (
            <>
              {text("notEnteredReason", t("checklist.fields.notEnteredReason"), v.notEnteredReason, 500, 2, (notEnteredReason) => ({ notEnteredReason }))}
              {text("note", t("checklist.fields.notEnteredNote"), v.note, 1000, 2, (note) => ({ note }), t("checklist.fields.notEnteredNoteHint"))}
            </>
          )}
        </div>
      );
    case "observation":
      return (
        <div className="space-y-3">
          <Choice
            id={`${id}-none`}
            label={label}
            value={v.noneObserved === true ? "yes" : v.noneObserved === false ? "no" : null}
            options={[
              { value: "yes", label: t("checklist.values.noneObserved") },
              { value: "no", label: t("checklist.fields.somethingSeen") },
            ]}
            // No choice is no answer yet: "nothing seen" is a result of its own (BR-16).
            onChange={(next) => onChange({ noneObserved: next === null ? null : next === "yes", note: next === "no" ? (v.note ?? "") : null })}
            error={error("noneObserved")}
            disabled={disabled}
            placeholder={choose}
          />
          {v.noneObserved === false && text("note", t("checklist.fields.restrictionNote"), v.note, 1000, 2, (note) => ({ note }))}
        </div>
      );
    case "rent":
      return (
        <MoneyInput
          id={`${id}-amount`}
          label={label}
          min={1}
          value={v.amount}
          onChange={(amount) => onChange({ amount, currency: "VND", unit: "MONTH" })}
          error={error("amount") ?? error("")}
          disabled={disabled}
        />
      );
    case "deposit":
      return (
        <div className="space-y-3">
          <Choice
            id={`${id}-basis`}
            label={label}
            value={(v.basis as string | undefined) ?? null}
            options={(["MONTHS", "AMOUNT"] as const).map((item) => ({ value: item, label: t(`checklist.values.depositBasis.${item}`) }))}
            onChange={(basis) => onChange({ basis, months: null, amount: null })}
            error={error("basis")}
            disabled={disabled}
            placeholder={choose}
          />
          {v.basis === "MONTHS" && (
            <NumberInput
              id={`${id}-months`}
              label={t("checklist.fields.depositMonths")}
              value={typeof v.months === "number" ? v.months : null}
              onChange={(months) => set({ months })}
              decimals={false}
              error={error("months")}
              disabled={disabled}
            />
          )}
          {v.basis === "AMOUNT" && (
            <MoneyInput
              id={`${id}-amount`}
              label={t("checklist.fields.depositAmount")}
              value={(v.amount as Json | null)?.amount}
              onChange={(amount) => set({ amount: amount === null ? null : { amount, currency: "VND" } })}
              error={error("amount.amount") ?? error("amount")}
              disabled={disabled}
            />
          )}
        </div>
      );
    case "charge":
      return (
        <div className="space-y-3">
          <Choice
            id={`${id}-basis`}
            label={label}
            value={(v.basis as string | undefined) ?? null}
            options={(["AMOUNT", "INCLUDED", "PROVIDER_TARIFF", "NOT_OFFERED"] as const).map((item) => ({
              value: item,
              label: t(`checklist.values.chargeBasis.${item}`),
            }))}
            onChange={(basis) => onChange({ basis, amount: null, chargeUnit: null, note: v.note ?? null })}
            error={error("basis")}
            disabled={disabled}
            placeholder={choose}
          />
          {v.basis === "AMOUNT" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <MoneyInput
                id={`${id}-amount`}
                label={t("checklist.fields.chargeAmount")}
                value={(v.amount as Json | null)?.amount}
                onChange={(amount) => set({ amount: amount === null ? null : { amount, currency: "VND" } })}
                error={error("amount.amount") ?? error("amount")}
                disabled={disabled}
              />
              <Choice
                id={`${id}-unit`}
                label={t("checklist.fields.chargeUnit")}
                value={(v.chargeUnit as string | undefined) ?? null}
                options={CHARGE_UNITS.map((item) => ({ value: item, label: t(`checklist.values.chargeUnit.${item}`) }))}
                onChange={(chargeUnit) => set({ chargeUnit })}
                error={error("chargeUnit")}
                disabled={disabled}
                placeholder={choose}
              />
            </div>
          )}
          {v.basis !== undefined && text("note", t("checklist.fields.chargeNote"), v.note, 200, 1, (note) => ({ note: note === "" ? null : note }))}
        </div>
      );
    case "fees": {
      const fees = Array.isArray(value) ? (value as Json[]) : [];
      const setFee = (index: number, patch: Json) => onChange(fees.map((fee, at) => (at === index ? { ...fee, ...patch } : fee)));
      return (
        <div className="space-y-3">
          <FeeList label={label} fees={fees} onChange={onChange} check={check} disabled={disabled}>
            {(fee, index, place) => (
              <>
                <SurveyTextField
                  id={`${id}-${index}-name`}
                  label={t("checklist.fields.feeName")}
                  value={typeof fee.name === "string" ? fee.name : ""}
                  onChange={(name) => setFee(index, { name })}
                  error={feeError(place, "name", "text", 100)}
                />
                <MoneyInput
                  id={`${id}-${index}-amount`}
                  label={t("checklist.fields.feeAmount")}
                  value={(fee.amount as Json | null)?.amount}
                  onChange={(amount) => setFee(index, { amount: amount === null ? null : { amount, currency: "VND" } })}
                  error={feeError(place, "amount.amount") ?? feeError(place, "amount")}
                  disabled={disabled}
                />
                <Choice
                  id={`${id}-${index}-unit`}
                  label={t("checklist.fields.chargeUnit")}
                  value={(fee.chargeUnit as string | undefined) ?? null}
                  options={CHARGE_UNITS.map((item) => ({ value: item, label: t(`checklist.values.chargeUnit.${item}`) }))}
                  onChange={(chargeUnit) => setFee(index, { chargeUnit })}
                  error={feeError(place, "chargeUnit")}
                  disabled={disabled}
                  placeholder={choose}
                />
              </>
            )}
          </FeeList>
          {error("") !== undefined && <ProblemText>{error("")}</ProblemText>}
        </div>
      );
    }
    case "pets":
      return (
        <div className="space-y-3">
          <Choice
            id={`${id}-policy`}
            label={label}
            value={(v.policy as string | undefined) ?? null}
            options={(["ALLOWED", "NOT_ALLOWED", "CONDITIONAL"] as const).map((item) => ({ value: item, label: t(`checklist.values.pets.${item}`) }))}
            onChange={(policy) => set({ policy, note: v.note ?? null })}
            error={error("policy")}
            disabled={disabled}
            placeholder={choose}
          />
          {v.policy !== undefined && text("note", t("checklist.fields.petsNote"), v.note, 500, 2, (note) => ({ note: note === "" ? null : note }))}
        </div>
      );
  }
}
