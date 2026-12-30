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
import { NO_RIGHT } from "../lib/paper-check-model";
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
  /** The evidence that the record on screen speaks of; what was typed belongs to it. */
  const shown = useRef<string | undefined>(undefined);
  /** The next record on screen came by a press, so it takes the focus of what was pressed. */
  const pressed = useRef(false);

  const show = useCallback((next: IntakeLandlord | null) => {
    shown.current = next?.managed?.proofId;
    setLandlord(next);
  }, []);

  const forget = useCallback(() => {
    newest.current += 1;
    left.current += 1;
    show(null);
    setOthers([]);
    setTyped(NOTHING_TYPED);
    setProblem(null);
    setDone(null);
    setReading(false);
  }, [show]);
  usePageHide(forget);
  // Next keeps a route hidden (Activity) after navigating away: a name or a phone must not come back with Back.
  useLayoutEffect(() => forget, [forget]);

  useEffect(() => {
    if (landlord === null || !pressed.current) return;
    pressed.current = false;
    detailsRef.current?.focus();
  }, [landlord]);

  /**
   * Reads a record, and answers it; what is on screen and what was typed stay until then. Null when nothing came. `other`:
   * it speaks of other evidence than before. That can be another landlord's, and no answer says so, so nothing typed goes along.
   */
  const read = async (proofId: string | null): Promise<{ landlord: IntakeLandlord; other: boolean } | null> => {
    const mine = ++newest.current;
    setReading(true);
    const result = await getLandlord(leadId, undefined, proofId ?? undefined);
    if (mine !== newest.current) return null;
    setReading(false);
    if (result.ok) {
      const other = shown.current !== undefined && shown.current !== result.data.managed?.proofId;
      const said = other && Boolean(result.data.managed);
      // The forms are new ones, so the focus of the pressed button goes with the old: the record takes it.
      if (said) pressed.current = true;
      show(result.data);
      setTyped((before) => (other ? NOTHING_TYPED : { ...before, change: false, release: false }));
      setProblem(said ? { key: "contact.otherEvidence" } : null);
      if (proofId === null) setOthers(otherLandlords(result.data));
      return { landlord: result.data, other };
    }
    const failure = commandFailure(result);
    // Asked about chosen evidence, "not found" speaks of that evidence, or of the lead.
    if (failure.kind === "leave") lose({ key: proofId === null ? "landlord.record.empty" : "contact.which.gone" });
    else if (failure.kind === "message" && NO_RIGHT.has(failure.message.key)) {
      setOthers([]);
      lose(failure.message);
    } else if (failure.kind === "message") setProblem(failure.message);
    return null;
  };

  const look = (proofId: string | null) => {
    pressed.current = true;
    setProblem(null);
    setDone(null);
    void read(proofId);
  };

  /** The lead, its evidence or the right to read it is gone for this person: nothing of the landlord stays, and the page finds out which. */
  const lose = (message: Message) => {
    show(null);
    setTyped(NOTHING_TYPED);
    setProblem(message);
    void reload();
  };

  const choose = (proofId: string | null) => {
    show(null);
    setTyped(NOTHING_TYPED);
    onChoose(proofId);
    look(proofId);
  };

  /** Beside other evidence "check the values, then save again" would ask to save them there. */
  const sayBesideOther = (message: Message) => {
    if (message.key !== "contact.failed.changed") notify(message);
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
      show(result.data);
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
    if (again === null || (again.landlord.managed && !again.other)) return { message, fields: [] };
    if (again.landlord.managed) {
      sayBesideOther(message);
      return COMMAND_IDLE;
    }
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
    const step = await runCommand({ send: () => correctLandlordEvidence(leadId, input), reload: async () => (mine === left.current ? reload() : undefined) });
    if (mine !== left.current) return COMMAND_IDLE;
    if (step.kind === "done") {
      newest.current += 1;
      setReading(false);
      show(null);
      setTyped(NOTHING_TYPED);
      apply(step.data);
      notify({ key: "correction.stored" }, "success");
      return COMMAND_IDLE;
    }
    if (step.kind === "leave") lose({ key: "contact.failed.gone" });
    const again = step.kind === "message" && step.reload ? await read(chosen) : null;
    if (mine !== left.current) return COMMAND_IDLE;
    const { state, notice } = commandOutcome(step);
    if (notice === null) return state;
    const said = inWords(notice.key === "errors.recheck-pending" ? { ...notice, key: "correction.noPhone" } : notice);
    if (again?.other) sayBesideOther(said);
    else notify(said);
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
            <p className="text-sm text-slate-700">{t("contact.recorder")}</p>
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
          key={`change-${managed.proofId}`}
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
          key={`release-${managed.proofId}`}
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
          key={`correction-${managed?.proofId}`}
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
