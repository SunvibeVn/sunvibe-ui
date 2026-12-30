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

/** A refusal, once the record it was about is not on screen: "check the values, then save again" would ask to save beside another. */
const WITHOUT_THE_RECORD: Partial<Record<IntakeKey, IntakeKey>> = {
  "contact.failed.changed": "contact.failed.notStored",
  "errors.homes-changed": "contact.failed.notStored",
  "errors.dead-end": "contact.failed.notStored",
  "contact.failed.unsure": "contact.failed.unsureOther",
  "correction.noPhone": "contact.failed.notStored",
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
  const { leadId, block, apply, reload, notify, visit, busy } = useIntake();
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
  /** How often this panel was left or taken away: a command that answers after that reads nothing here. */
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
   * Reads a record, and answers it; what is on screen and what was typed stay until then. Null when nothing came.
   * `about` is the evidence that the text was typed beside. Another one can be another landlord's, and no answer says so, so
   * nothing typed goes along.
   */
  const read = async (proofId: string | null, about = shown.current): Promise<{ landlord: IntakeLandlord } | null> => {
    const mine = ++newest.current;
    setReading(true);
    const result = await getLandlord(leadId, undefined, proofId ?? undefined);
    if (mine !== newest.current) return null;
    setReading(false);
    if (result.ok) {
      const next = result.data.managed?.proofId;
      // Beside the record that a command named, or beside one that another read brought meanwhile.
      const other = [about, shown.current].some((proofId) => proofId !== undefined && proofId !== next);
      const said = other && Boolean(result.data.managed);
      // The forms are new ones, so the focus of the pressed button goes with the old: the record takes it.
      if (said) pressed.current = true;
      show(result.data);
      setTyped((before) => (other ? NOTHING_TYPED : { ...before, change: false, release: false }));
      setProblem(said ? { key: "contact.otherEvidence" } : null);
      if (proofId === null) setOthers(otherLandlords(result.data));
      return { landlord: result.data };
    }
    const failure = commandFailure(result);
    // Asked about chosen evidence, "not found" speaks of that evidence, or of the lead.
    if (failure.kind === "leave") lose({ key: proofId === null ? "landlord.record.empty" : "contact.which.gone" });
    else if (failure.kind === "message" && NO_RIGHT.has(failure.message.key)) {
      setOthers([]);
      onChoose(null);
      // The page says it: the read that follows can take this panel away.
      lose(null);
      notify(failure.message);
    } else if (failure.kind === "message") setProblem(failure.message);
    return null;
  };

  const look = (proofId: string | null) => {
    pressed.current = true;
    notify(null);
    setProblem(null);
    setDone(null);
    void read(proofId);
  };

  /** The lead, its evidence or the right to read it is gone for this person: nothing of the landlord stays, and the page finds out which. */
  const lose = (message: Message | null) => {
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

  /** Says a refusal above the steps; `about` is the evidence that the command named. */
  const say = (message: Message, about: string | undefined) => {
    const key = shown.current === about ? message.key : (WITHOUT_THE_RECORD[message.key] ?? message.key);
    notify({ ...message, key });
  };

  const send = async (form: "change" | "release", command: () => Promise<ApiResult<IntakeLandlord>>, stored: IntakeKey): Promise<CommandState> => {
    const mine = left.current;
    const page = visit();
    const about = shown.current;
    notify(null);
    setDone(null);
    setProblem(null);
    const result = await command();
    if (page !== visit()) return COMMAND_IDLE;
    if (result.ok) {
      newest.current += 1;
      setReading(false);
      show(result.data);
      setTyped(NOTHING_TYPED);
      // A read of the page can have taken this panel away meanwhile.
      if (mine === left.current) setDone({ key: stored });
      else notify({ key: stored }, "success");
      void reload();
      return COMMAND_IDLE;
    }
    const failure = commandFailure(result);
    if (failure.kind === "session") return COMMAND_IDLE;
    if (failure.kind === "leave") {
      lose(null);
      notify({ key: "contact.failed.gone" });
      return COMMAND_IDLE;
    }
    if (failure.kind === "fields") return { message: failure.message ?? { key: "errors.validation" }, fields: failure.fields };
    const message = inWords(failure.message);
    const again = failure.reload && mine === left.current ? await read(chosen, about) : null;
    if (page !== visit()) return COMMAND_IDLE;
    // The form that asked is still there, for the same record.
    if (shown.current === about && (again === null || again.landlord.managed?.[form])) return { message, fields: [] };
    say(message, about);
    // No record to change any more: the page may take this panel away too.
    if (again !== null && !again.landlord.managed) void reload();
    return COMMAND_IDLE;
  };

  /** A correction answers the block: its new evidence waits, and what was read here is about the old one. */
  const correct = async (input: LandlordCorrectionInput): Promise<CommandState> => {
    const mine = left.current;
    const page = visit();
    const about = shown.current;
    notify(null);
    setDone(null);
    setProblem(null);
    const step = await runCommand({ send: () => correctLandlordEvidence(leadId, input), reload: async () => (page === visit() ? reload() : undefined) });
    if (page !== visit()) return COMMAND_IDLE;
    if (step.kind === "done") {
      newest.current += 1;
      setReading(false);
      show(null);
      setTyped(NOTHING_TYPED);
      apply(step.data);
      notify({ key: "correction.stored" }, "success");
      return COMMAND_IDLE;
    }
    if (step.kind === "leave") {
      lose(null);
      notify({ key: "contact.failed.gone" });
      return COMMAND_IDLE;
    }
    if (step.kind === "message" && step.reload && mine === left.current) await read(chosen, about);
    if (page !== visit()) return COMMAND_IDLE;
    const { state, notice } = commandOutcome(step);
    if (notice !== null) say(inWords(notice.key === "errors.recheck-pending" ? { ...notice, key: "correction.noPhone" } : notice), about);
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
          send={(input) => send("change", () => changeLandlordContact(leadId, input), "contact.change.stored")}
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
          send={(input) => send("release", () => releaseLandlordPhone(leadId, input), "contact.release.stored")}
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
