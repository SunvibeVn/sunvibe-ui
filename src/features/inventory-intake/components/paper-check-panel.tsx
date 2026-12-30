"use client";

import { useTranslations } from "next-intl";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { usePageHide } from "@/lib/use-page-hide";

import { COMMAND_IDLE, commandOutcome, type IntakeMessage as Message } from "../lib/intake-command";
import { EMPTY_RECHECK } from "../lib/landlord-recheck-form";
import { EMPTY_OLD_CONFIRMATIONS } from "../lib/old-confirmations-form";
import { contextAnswer, evidenceGoneMessage, runPaperCheck, type SendLandlordCheck, type SendPaperCheck } from "../lib/paper-check-flow";
import { asksAboutAdvertising } from "../lib/paper-check-form";
import { canAccept, canCancel, checkHints, countsRecordPhone, NO_RIGHT, offersTakeBack, readsPaperCheck } from "../lib/paper-check-model";
import { type CheckEntries, entriesAfterAcceptance, entriesAfterRead, NO_ENTRIES } from "../lib/paper-check-state";
import { getPaperCheckContext } from "../services/landlord-api";
import type { PaperCheckContext } from "../types";

import { AccountConfirmationsSection } from "./account-confirmations-section";
import { useIntake } from "./intake-context";
import { IntakeMessage } from "./intake-message";
import { LandlordPhoneNotesSection } from "./landlord-phone-notes-section";
import { LandlordRecheckSection } from "./landlord-recheck-section";
import { PaperAcceptanceForm } from "./paper-acceptance-form";
import { PaperCancellationForm } from "./paper-cancellation-form";
import { PaperCheckEvidenceSection } from "./paper-check-evidence-section";
import { PaperCheckNotice } from "./paper-check-notice";
import { PaperCheckOtherEvidenceList } from "./paper-check-other-evidence-list";
import { PaperCheckScriptSection } from "./paper-check-script-section";
import { PaperDroppedNumberForm } from "./paper-dropped-number-form";
import { PaperRefusalForm } from "./paper-refusal-form";
import { StepCard } from "./step-card";

/** A manager's check of a landlord's paper (paper-owner spec PU-3, 5.2). Nothing of it reaches a Sale's screen. */
export function PaperCheckPanel() {
  const { block, viewer } = useIntake();
  if (!readsPaperCheck(block, viewer)) return null;
  return <PaperCheckBody />;
}

type Read = { context: PaperCheckContext | null; problem: Message | null; nothing: boolean };

const NOTHING_READ: Read = { context: null, problem: null, nothing: false };

/** The evidence a read brought, if it did; `gone` when the one that was chosen by its id is over. */
type Look = { context: PaperCheckContext | null; gone?: Message };

const NOT_SHOWN: Look = { context: null };

/** What is on screen stays when other evidence turns out to be over; that one is not offered again. */
function withoutOther(context: PaperCheckContext | null, proofId: string | null): PaperCheckContext | null {
  return context && { ...context, otherEvidence: (context.otherEvidence ?? []).filter((other) => other.proofId !== proofId) };
}

/** Words of a command on the contact, in place of those about the evidence. */
const CONTACT_WORDS: Partial<Record<Message["key"], Message["key"]>> = {
  "errors.stale": "contact.failed.changed",
  "errors.retry": "contact.failed.unsure",
};

/** Whoever may check the contact alone reads accepted evidence and nothing that waits. */
const othersToRead = ({ otherEvidence, recheckOnly }: PaperCheckContext) =>
  (otherEvidence ?? []).filter(({ accepted }) => recheckOnly !== true || accepted === true);

/**
 * The evidence is read by a press alone, because each look is logged (P7-D5). It lives in memory, goes when the page is left,
 * and an answer that comes later is dropped. After a conflict it is read again and what was typed stays (PU-8).
 */
function PaperCheckBody() {
  const t = useTranslations("InventoryIntake");
  const { leadId, block, apply, reload, leave, notify, visit: pageVisit, busy } = useIntake();
  const [read, setRead] = useState<Read>(NOTHING_READ);
  const [entries, setEntries] = useState(NO_ENTRIES);
  const [reading, setReading] = useState(false);
  /** How often a press has brought evidence: the evidence takes the focus then, and not after a conflict. */
  const [looks, setLooks] = useState(0);
  /** Evidence whose cancellation the server refused for its state: a completed intake holds it, so it is not offered again. */
  const [keptProofId, setKeptProofId] = useState<string | null>(null);
  /** The id of the evidence on screen when a person chose it; null when the server did. */
  const chosen = useRef<string | null>(null);
  /** How often another evidence was chosen: the forms then start anew, with nothing typed or refused before. */
  const [choices, setChoices] = useState(0);
  /** Number of the newest read; an older answer is dropped. */
  const newest = useRef(0);
  /** How often this panel was left or taken away: a command that answers after that reads nothing, because nobody asked for it. */
  const left = useRef(0);
  /** How often the evidence went from the screen, with whatever stood at a field. */
  const wiped = useRef(0);
  const evidenceRef = useRef<HTMLDivElement>(null);

  const forget = useCallback((kept: (typed: CheckEntries) => CheckEntries = () => NO_ENTRIES) => {
    newest.current += 1;
    wiped.current += 1;
    chosen.current = null;
    setRead(NOTHING_READ);
    setEntries(kept);
    setReading(false);
  }, []);
  const forgetOnLeaving = useCallback(() => {
    left.current += 1;
    forget();
  }, [forget]);
  usePageHide(forgetOnLeaving);
  // Next keeps this route hidden (Activity): a name, a phone or a note must not come back with Back.
  useLayoutEffect(() => forgetOnLeaving, [forgetOnLeaving]);

  /** Another evidence than the one on screen: nothing of that one stays, and nothing that was typed about it goes along. */
  const choose = useCallback((proofId: string | null) => {
    if (proofId === chosen.current) return;
    chosen.current = proofId;
    setRead(NOTHING_READ);
    setEntries(NO_ENTRIES);
    setChoices((count) => count + 1);
  }, []);

  /** One read: of the evidence with this id, or of the one that the server picks. */
  const look = useCallback(async (proofId: string | null): Promise<Look> => {
    const mine = ++newest.current;
    setReading(true);
    const result = await (proofId === null ? getPaperCheckContext(leadId) : getPaperCheckContext(leadId, undefined, proofId));
    if (mine !== newest.current) return NOT_SHOWN;
    setReading(false);
    const answer = contextAnswer(result);
    switch (answer.kind) {
      case "open":
        choose(proofId);
        setRead({ context: answer.context, problem: null, nothing: false });
        setEntries((prev) => entriesAfterRead(prev, answer.context));
        return { context: answer.context };
      case "nothing":
        // What was typed goes with the evidence it was about: the next one may be another landlord's.
        forget();
        setRead({ ...NOTHING_READ, nothing: true });
        return NOT_SHOWN;
      case "leave":
        if (proofId !== null) return { context: null, gone: evidenceGoneMessage(result) };
        leave();
        return NOT_SHOWN;
      case "session":
        return NOT_SHOWN;
      case "failed":
        if (NO_RIGHT.has(answer.message.key)) {
          forget();
          setRead({ ...NOTHING_READ, problem: answer.message });
        } else {
          setRead((prev) => ({ context: prev.context, problem: answer.message, nothing: false }));
        }
        return NOT_SHOWN;
    }
  }, [leadId, leave, forget, choose]);

  /**
   * Reads evidence, and answers what it shows. Chosen evidence that is over answers 404, as a lead that is gone does: the
   * block tells the two apart. Nothing is read in its place: what the server picks can be another landlord's, and a person
   * asks for that look (P7-D5).
   */
  const lookAt = async (proofId: string | null): Promise<PaperCheckContext | null> => {
    const { context, gone } = await look(proofId);
    if (gone === undefined) return context;
    const mine = newest.current;
    await reload();
    // The page was left, or somebody pressed again.
    if (mine !== newest.current) return null;
    if (proofId === chosen.current) choose(null);
    else setRead((prev) => ({ ...prev, context: withoutOther(prev.context, proofId) }));
    notify(gone);
    return null;
  };

  useEffect(() => {
    if (looks > 0) evidenceRef.current?.focus();
  }, [looks]);

  const press = async (proofId: string | null) => {
    notify(null);
    if ((await lookAt(proofId)) !== null) setLooks((count) => count + 1);
  };

  const { context, problem, nothing } = read;
  /** The read after a command brought other evidence: its forms are new, so the page says what was refused. */
  const isOther = (shown: PaperCheckContext | null) => shown !== null && shown.proofId !== context?.proofId;

  const send: SendPaperCheck = async (command, done) => {
    notify(null);
    const visit = left.current;
    const page = pageVisit();
    const before = wiped.current;
    const again: { context: PaperCheckContext | null } = { context: null };
    let step = await runPaperCheck({
      send: command,
      reload: async () => {
        if (page === pageVisit()) await reload();
      },
      reread: async () => {
        if (visit === left.current) again.context = await lookAt(chosen.current);
      },
      evidenceGone:
        chosen.current === null
          ? undefined
          : () => {
              if (visit === left.current) choose(null);
            },
    });
    if (step.kind === "done") {
      forget(done === "paperCheck.accepted" ? entriesAfterAcceptance : undefined);
      apply(step.data);
      notify({ key: done }, "success");
      return COMMAND_IDLE;
    }
    if (page !== pageVisit()) return COMMAND_IDLE;
    if (step.kind === "leave") leave();
    if (step.kind === "message") {
      const { key } = step.message;
      if (done === "paperCheck.cancelled" && key === "errors.state") setKeptProofId(context?.proofId ?? null);
      // Refused, and no read has shown that this person may still see the evidence.
      if (NO_RIGHT.has(key) && again.context === null) forget();
      // The page says it above the steps; the read after the command was refused for the same reason.
      setRead((prev) => (prev.problem?.key === key ? { ...prev, problem: null } : prev));
      // Where no typed number is compared, the record has lost its phone, and nothing is to be refused.
      const shown = again.context ?? context;
      if (shown !== null && countsRecordPhone(shown) && key === "errors.phone-differs") step = { ...step, message: { ...step.message, key: "errors.recheck-pending" } };
    }
    const { state, notice } = commandOutcome(step);
    if (notice !== null) notify(notice);
    // The reads can take the form away, and with it whatever stands at a field.
    else if (state.message !== null && (before !== wiped.current || isOther(again.context))) notify({ ...state.message, key: "paperCheck.notStored" });
    return state;
  };

  const sendLandlordCheck: SendLandlordCheck = async (command, { done, words, gone: goneKey = "contact.failed.gone", rereadsAt, finishes = false, onStored }) => {
    notify(null);
    const visit = left.current;
    const page = pageVisit();
    const before = wiped.current;
    const again: { context: PaperCheckContext | null } = { context: null };
    let gone = false;
    const step = await runPaperCheck({
      send: command,
      reload: async () => {
        if (page === pageVisit()) await reload();
      },
      reread: async () => {
        if (visit === left.current) again.context = await lookAt(chosen.current);
      },
      // "Not found" can always speak of the evidence here: an acceptance that was cancelled meanwhile is none any more.
      evidenceGone: () => {
        gone = true;
        if (visit === left.current) forget();
      },
      rereadsAt,
    });
    if (step.kind === "done") {
      if (page !== pageVisit()) return COMMAND_IDLE;
      onStored?.();
      notify({ key: done }, "success");
      await reload();
      if (visit !== left.current) return COMMAND_IDLE;
      // Somebody who may check the contact alone may read nothing more once none waits.
      if (finishes && context?.recheckOnly === true) forget();
      else await lookAt(chosen.current);
      return COMMAND_IDLE;
    }
    if (page !== pageVisit()) return COMMAND_IDLE;
    if (step.kind === "message" && NO_RIGHT.has(step.message.key) && again.context === null) forget();
    // Nothing waits any more, so whoever may check the contact alone reads nothing: that is no fault of theirs.
    if (context?.recheckOnly === true) setRead((prev) => (prev.problem !== null && NO_RIGHT.has(prev.problem.key) ? { ...prev, problem: null } : prev));
    if (step.kind === "message") {
      const { key } = step.message;
      // Said at the form; the read after the command failed for the same reason.
      setRead((prev) => (prev.problem?.key === key ? { ...prev, problem: null } : prev));
    }
    const { state, notice } = commandOutcome(step);
    const inWords = (message: Message): Message => ({ ...message, key: words[message.key] ?? CONTACT_WORDS[message.key] ?? message.key });
    if (notice !== null) notify(gone ? { ...notice, key: goneKey } : inWords(notice));
    else if (state.message !== null && (before !== wiped.current || isOther(again.context))) notify({ ...state.message, key: "paperCheck.notStored" });
    return state.message === null ? state : { ...state, message: inWords(state.message) };
  };

  /** A null about the evidence is then no "none": nothing of the check is drawn (PL-45). */
  const alone = context?.recheckOnly === true;

  return (
    <StepCard title={t("paperCheck.title")}>
      <p className="text-sm text-slate-600">{t("paperCheck.intro")}</p>
      <Button variant="secondary" pending={reading} disabled={busy} onClick={() => void press(chosen.current)}>
        {t(context === null ? "paperCheck.read" : "paperCheck.readAgain")}
      </Button>
      {/* Always there, so that a screen reader hears what changes in it. */}
      <p role="status" className={nothing && !reading ? "text-sm text-slate-700" : "sr-only"}>
        {reading ? t("paperCheck.reading") : nothing ? t("paperCheck.nothing") : ""}
      </p>
      {problem !== null && <IntakeMessage value={problem} />}
      {context !== null && (
        <div className="space-y-4">
          <div ref={evidenceRef} tabIndex={-1} className="space-y-4 focus:outline-none">
            <PaperCheckNotice hints={checkHints(context, block, keptProofId)} />
            <PaperCheckEvidenceSection context={context} />
          </div>
          {alone && <p className="text-sm text-slate-700">{t("recheck.only")}</p>}
          <LandlordPhoneNotesSection context={context} />
          <PaperCheckOtherEvidenceList others={othersToRead(context)} disabled={busy || reading} onRead={(proofId) => void press(proofId)} />
          {/* Beside other evidence no form keeps what was wrong with the one before, whoever chose it. */}
          <Fragment key={`${choices}-${context.proofId}`}>
            <AccountConfirmationsSection
              context={context}
              values={entries.oldConfirmations}
              onChange={(oldConfirmations) => setEntries((prev) => ({ ...prev, oldConfirmations }))}
              onStored={() => setEntries((prev) => ({ ...prev, oldConfirmations: EMPTY_OLD_CONFIRMATIONS }))}
              send={sendLandlordCheck}
            />
            {offersTakeBack(context) && <PaperDroppedNumberForm key={`dropped-${context.proofId}`} context={context} send={sendLandlordCheck} />}
            <LandlordRecheckSection
              context={context}
              values={entries.recheck}
              onChange={(recheck) => setEntries((prev) => ({ ...prev, recheck }))}
              onStored={() => setEntries((prev) => ({ ...prev, recheck: EMPTY_RECHECK }))}
              send={sendLandlordCheck}
              disabled={busy || reading}
              onRead={(proofId) => void press(proofId)}
            />
            {canAccept(context) && (
              <>
                <PaperCheckScriptSection
                  leadId={leadId}
                  context={context}
                  asksAdvertising={asksAboutAdvertising(entries.acceptance, context, Boolean(block.result ?? block.earlierResult))}
                />
                <PaperAcceptanceForm
                  context={context}
                  values={entries.acceptance}
                  onChange={(change) => setEntries((prev) => ({ ...prev, acceptance: { ...prev.acceptance, ...change } }))}
                  send={send}
                />
              </>
            )}
            {alone ? null : context.accepted === true ? (
              canCancel(context, block, keptProofId) && <PaperCancellationForm key={context.proofId} context={context} send={send} />
            ) : (
              <PaperRefusalForm
                context={context}
                values={entries.refusal}
                onChange={(change) => setEntries((prev) => ({ ...prev, refusal: { ...prev.refusal, ...change } }))}
                send={send}
              />
            )}
          </Fragment>
        </div>
      )}
    </StepCard>
  );
}
