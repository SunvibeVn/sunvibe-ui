"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import type { ApiResult } from "@/features/auth/client";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Select } from "@/components/ui/select";
import { usePageHide } from "@/lib/use-page-hide";

import { commandFailure, commandOutcome, type IntakeMessage as Message, runCommand } from "../lib/intake-command";
import type { IntakeKey } from "../lib/labels";
import { type ContactValues, otherLandlords } from "../lib/landlord-contact-form";
import { type CorrectionValues, correctionView } from "../lib/landlord-correction-form";
import { changeLandlordContact, correctLandlordEvidence, getLandlord, releaseLandlordPhone } from "../services/landlord-api";
import type { IntakeLandlord, LandlordCorrectionInput } from "../types";

import { COMMAND_IDLE, type CommandState, useIntake } from "./intake-context";
import { IntakeMessage } from "./intake-message";
import { LandlordContactForm } from "./landlord-contact-form";
import { LandlordCorrectionForm } from "./landlord-correction-form";
import { LandlordRecordList } from "./landlord-record-list";
import { LandlordReleaseForm } from "./landlord-release-form";
import { LandlordWithdrawalsList } from "./landlord-withdrawals-list";
import { StepCard } from "./step-card";

/** What was typed and ticked about the record on screen. */
type Typed = { contact: ContactValues; basis: string; change: boolean; release: boolean; correction: CorrectionValues };

const NOTHING_TYPED: Typed = { contact: {}, basis: "", change: false, release: false, correction: {} };

/** Words of this panel in place of the general ones, which speak of the intake. */
const WORDS: Partial<Record<IntakeKey, IntakeKey>> = {
  "errors.stale": "contact.failed.changed",
  "errors.evidence-limit": "contact.failed.tooMany",
  // A lost answer, or one that never came: the change may stand.
  "errors.retry": "contact.failed.unsure",
};

const inWords = (message: Message): Message => ({ ...message, key: WORDS[message.key] ?? message.key });

type LandlordContactPanelProps = {
  /** The evidence that names an earlier landlord of this lead; null for the landlord of now. */
  chosen: string | null;
  onChoose(proofId: string | null): void;
};

/**
 * The contact of this lead's landlord for managers (US-10, PU-4, P8-D20): a press reads the record, because each look is
 * logged, and a change or a release names what was on screen. Name and number live in this panel's memory alone.
 */
export function LandlordContactPanel({ chosen, onChoose }: LandlordContactPanelProps) {
  const t = useTranslations("InventoryIntake");
  const { leadId, block, apply, reload, notify, busy } = useIntake();
  const [landlord, setLandlord] = useState<IntakeLandlord | null>(null);
  /** The other landlords, as the landlord of now names them: the answer about another one names others. */
  const [others, setOthers] = useState<readonly string[]>([]);
  const [typed, setTyped] = useState(NOTHING_TYPED);
  const [problem, setProblem] = useState<Message | null>(null);
  const [done, setDone] = useState<Message | null>(null);
  const [reading, setReading] = useState(false);
  const hintId = useId();
  const whichId = useId();
  /** Number of the newest look; an older answer is dropped. */
  const newest = useRef(0);
  /** How often the page was left: a command that answers after that shows and reads nothing. */
  const left = useRef(0);
  const detailsRef = useRef<HTMLDivElement>(null);
  /** The next record on screen came by a press, so it takes the focus of what was pressed. */
  const pressed = useRef(false);

  const forget = useCallback(() => {
    newest.current += 1;
    left.current += 1;
    setLandlord(null);
    setOthers([]);
    setTyped(NOTHING_TYPED);
    setProblem(null);
    setDone(null);
    setReading(false);
  }, []);
  usePageHide(forget);
  // Next keeps a route hidden (Activity) after navigating away: a name or a phone must not come back with Back.
  useLayoutEffect(() => forget, [forget]);

  useEffect(() => {
    if (landlord === null || !pressed.current) return;
    pressed.current = false;
    detailsRef.current?.focus();
  }, [landlord]);

  /** Reads a record, and answers it; what is on screen and what was typed stay until then. Null when nothing came. */
  const read = async (proofId: string | null): Promise<IntakeLandlord | null> => {
    const mine = ++newest.current;
    setReading(true);
    const result = await getLandlord(leadId, undefined, proofId ?? undefined);
    if (mine !== newest.current) return null;
    setReading(false);
    if (result.ok) {
      setLandlord(result.data);
      setTyped((before) => ({ ...before, change: false, release: false }));
      setProblem(null);
      if (proofId === null) setOthers(otherLandlords(result.data));
      return result.data;
    }
    const failure = commandFailure(result);
    if (failure.kind === "leave") lose({ key: "landlord.record.empty" });
    else if (failure.kind === "message") setProblem(failure.message);
    return null;
  };

  const look = (proofId: string | null) => {
    pressed.current = true;
    setProblem(null);
    setDone(null);
    void read(proofId);
  };

  /** The lead or its evidence is gone for this person: nothing of the landlord stays, and the page finds out which. */
  const lose = (message: Message) => {
    setLandlord(null);
    setTyped(NOTHING_TYPED);
    setProblem(message);
    void reload();
  };

  const choose = (proofId: string | null) => {
    setLandlord(null);
    setTyped(NOTHING_TYPED);
    onChoose(proofId);
    look(proofId);
  };

  const send = async (command: () => Promise<ApiResult<IntakeLandlord>>, stored: IntakeKey): Promise<CommandState> => {
    const mine = left.current;
    notify(null);
    setDone(null);
    const result = await command();
    if (mine !== left.current) return COMMAND_IDLE;
    if (result.ok) {
      newest.current += 1;
      setReading(false);
      setLandlord(result.data);
      setTyped(NOTHING_TYPED);
      setDone({ key: stored });
      void reload();
      return COMMAND_IDLE;
    }
    const failure = commandFailure(result);
    if (failure.kind === "session") return COMMAND_IDLE;
    if (failure.kind === "leave") {
      lose({ key: "contact.failed.gone" });
      return COMMAND_IDLE;
    }
    if (failure.kind === "fields") return { message: failure.message ?? { key: "errors.validation" }, fields: failure.fields };
    const message = inWords(failure.message);
    const again = failure.reload ? await read(chosen) : null;
    if (mine !== left.current) return COMMAND_IDLE;
    if (again === null || again.managed) return { message, fields: [] };
    // No record to change any more: the form is gone, and the page may take this panel away too.
    notify(message);
    void reload();
    return COMMAND_IDLE;
  };

  /** A correction answers the block: its new evidence waits, and what was read here is about the old one. */
  const correct = async (input: LandlordCorrectionInput): Promise<CommandState> => {
    const mine = left.current;
    notify(null);
    setDone(null);
    const step = await runCommand({ send: () => correctLandlordEvidence(leadId, input), reload });
    if (mine !== left.current) return COMMAND_IDLE;
    if (step.kind === "done") {
      newest.current += 1;
      setReading(false);
      setLandlord(null);
      setTyped(NOTHING_TYPED);
      apply(step.data);
      notify({ key: "correction.stored" }, "success");
      return COMMAND_IDLE;
    }
    if (step.kind === "leave") lose({ key: "contact.failed.gone" });
    if (step.kind === "message" && step.reload) await read(chosen);
    if (mine !== left.current) return COMMAND_IDLE;
    const { state, notice } = commandOutcome(step);
    if (notice !== null) notify(inWords(notice.key === "errors.recheck-pending" ? { ...notice, key: "correction.noPhone" } : notice));
    return state;
  };

  const managed = landlord?.managed;
  // The server corrects the evidence of the current selection: never that of an earlier landlord.
  const correction = landlord === null || chosen !== null ? "none" : correctionView(block, landlord);
  return (
    <StepCard title={t("contact.title")}>
      {done !== null && <IntakeMessage value={done} tone="success" />}
      {problem !== null && <IntakeMessage value={problem} />}
      {others.length > 0 && (
        <div className="max-w-xl">
          <FormField id={whichId} label={t("contact.which.label")}>
            <Select compact id={whichId} value={chosen ?? ""} disabled={busy} onChange={(event) => choose(event.target.value === "" ? null : event.target.value)}>
              <option value="">{t("contact.which.now")}</option>
              {others.map((proofId, index) => (
                <option key={proofId} value={proofId}>
                  {others.length === 1 ? t("contact.which.earlier") : t("contact.which.earlierNumber", { number: index + 1 })}
                </option>
              ))}
            </Select>
          </FormField>
        </div>
      )}
      {landlord !== null && (
        <div ref={detailsRef} tabIndex={-1} className="space-y-3 focus:outline-none">
          {managed ? (
            <>
              <LandlordRecordList landlord={landlord} />
              {managed.stops && <LandlordWithdrawalsList recorded={managed.stops} everything />}
            </>
          ) : (
            <p className="text-sm text-slate-700">{t(chosen === null ? "contact.recorder" : "contact.which.gone")}</p>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button variant="secondary" pending={reading} disabled={busy} aria-describedby={hintId} onClick={() => look(chosen)}>
          {t(landlord === null ? "contact.read" : "contact.readAgain")}
        </Button>
        <p id={hintId} className="text-xs text-slate-500">
          {t("landlord.record.logged")}
        </p>
        {reading && (
          <span role="status" className="sr-only">
            {t("landlord.record.loading")}
          </span>
        )}
      </div>
      {landlord !== null && managed?.change && (
        <LandlordContactForm
          landlord={landlord}
          left={managed.change}
          values={typed.contact}
          onChange={(change) => setTyped((before) => ({ ...before, contact: { ...before.contact, ...change } }))}
          confirmed={typed.change}
          onConfirm={(confirmed) => setTyped((before) => ({ ...before, change: confirmed }))}
          send={(input) => send(() => changeLandlordContact(leadId, input), "contact.change.stored")}
        />
      )}
      {landlord !== null && managed?.release && (
        <LandlordReleaseForm
          landlord={landlord}
          left={managed.release}
          basis={typed.basis}
          onChange={(basis) => setTyped((before) => ({ ...before, basis }))}
          confirmed={typed.release}
          onConfirm={(confirmed) => setTyped((before) => ({ ...before, release: confirmed }))}
          send={(input) => send(() => releaseLandlordPhone(leadId, input), "contact.release.stored")}
        />
      )}
      {landlord !== null && correction === "form" && (
        <LandlordCorrectionForm
          landlord={landlord}
          values={typed.correction}
          onChange={(change) => setTyped((before) => ({ ...before, correction: { ...before.correction, ...change } }))}
          send={correct}
        />
      )}
      {(correction === "noPhone" || correction === "behindResult") && (
        <p className="border-t border-slate-200 pt-3 text-sm text-slate-700">{t(`correction.${correction}`)}</p>
      )}
    </StepCard>
  );
}
