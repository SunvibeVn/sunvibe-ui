"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

import { COMMAND_IDLE, commandOutcome, type IntakeMessage as Message } from "../lib/intake-command";
import { contextAnswer, runPaperCheck, type SendPaperCheck } from "../lib/paper-check-flow";
import { asksAboutAdvertising } from "../lib/paper-check-form";
import { canAccept, canCancel, checkHints, readsPaperCheck } from "../lib/paper-check-model";
import { entriesAfterRead, NO_ENTRIES } from "../lib/paper-check-state";
import { getPaperCheckContext } from "../services/landlord-api";
import type { PaperCheckContext } from "../types";

import { useIntake } from "./intake-context";
import { IntakeMessage } from "./intake-message";
import { PaperAcceptanceForm } from "./paper-acceptance-form";
import { PaperCancellationForm } from "./paper-cancellation-form";
import { PaperCheckEvidenceSection } from "./paper-check-evidence-section";
import { PaperCheckNotice } from "./paper-check-notice";
import { PaperCheckScriptSection } from "./paper-check-script-section";
import { PaperRefusalForm } from "./paper-refusal-form";
import { StepCard } from "./step-card";
import { usePageHide } from "./use-page-hide";

/** A manager's check of a landlord's paper (paper-owner spec PU-3, 5.2). Nothing of it reaches a Sale's screen. */
export function PaperCheckPanel() {
  const { block, viewer } = useIntake();
  if (!readsPaperCheck(block, viewer)) return null;
  return <PaperCheckBody />;
}

type Read = { context: PaperCheckContext | null; problem: Message | null; nothing: boolean };

const NOTHING_READ: Read = { context: null, problem: null, nothing: false };

/** Refusals of a person who may not check, or not any more: nothing of the evidence stays on their screen. */
const NO_RIGHT: ReadonlySet<Message["key"]> = new Set(["errors.check-not-allowed-paper", "errors.forbidden", "paperCheck.cancelNotAllowed"]);

/**
 * The evidence is read by a press alone, because each look is logged (P7-D5). It lives in memory, goes when the page is left,
 * and an answer that comes later is dropped. After a conflict it is read again and what was typed stays (PU-8).
 */
function PaperCheckBody() {
  const t = useTranslations("InventoryIntake");
  const { leadId, block, apply, reload, leave, notify, busy } = useIntake();
  const [read, setRead] = useState<Read>(NOTHING_READ);
  const [entries, setEntries] = useState(NO_ENTRIES);
  const [reading, setReading] = useState(false);
  /** How often a press has brought evidence: the evidence takes the focus then, and not after a conflict. */
  const [looks, setLooks] = useState(0);
  /** Evidence whose cancellation the server refused for its state: a completed intake holds it, so it is not offered again. */
  const [keptProofId, setKeptProofId] = useState<string | null>(null);
  /** Number of the newest read; an older answer is dropped. */
  const newest = useRef(0);
  /** How often the page was left: a command that answers after that reads nothing, because nobody asked for that look. */
  const left = useRef(0);
  const evidenceRef = useRef<HTMLDivElement>(null);

  const forget = useCallback(() => {
    newest.current += 1;
    left.current += 1;
    setRead(NOTHING_READ);
    setEntries(NO_ENTRIES);
    setReading(false);
  }, []);
  usePageHide(forget);
  // Next keeps this route hidden (Activity): a name, a phone or a note must not come back with Back.
  useLayoutEffect(() => forget, [forget]);

  /** Answers the evidence it shows; null for every other answer. */
  const look = useCallback(async (): Promise<PaperCheckContext | null> => {
    const mine = ++newest.current;
    setReading(true);
    const answer = contextAnswer(await getPaperCheckContext(leadId));
    if (mine !== newest.current) return null;
    setReading(false);
    switch (answer.kind) {
      case "open":
        setRead({ context: answer.context, problem: null, nothing: false });
        setEntries((prev) => entriesAfterRead(prev, answer.context));
        return answer.context;
      case "nothing":
        // What was typed goes with the evidence it was about: the next one may be another landlord's.
        forget();
        setRead({ ...NOTHING_READ, nothing: true });
        return null;
      case "leave":
        leave();
        return null;
      case "session":
        return null;
      case "failed":
        if (NO_RIGHT.has(answer.message.key)) {
          forget();
          setRead({ ...NOTHING_READ, problem: answer.message });
        } else {
          setRead((prev) => ({ context: prev.context, problem: answer.message, nothing: false }));
        }
        return null;
    }
  }, [leadId, leave, forget]);

  useEffect(() => {
    if (looks > 0) evidenceRef.current?.focus();
  }, [looks]);

  const press = async () => {
    notify(null);
    if ((await look()) !== null) setLooks((count) => count + 1);
  };

  const { context, problem, nothing } = read;

  const send: SendPaperCheck = async (command, done) => {
    notify(null);
    const visit = left.current;
    const again: { context: PaperCheckContext | null } = { context: null };
    let step = await runPaperCheck({
      send: command,
      reload,
      reread: async () => {
        if (visit === left.current) again.context = await look();
      },
    });
    if (step.kind === "done") {
      forget();
      apply(step.data);
      notify({ key: done }, "success");
      return COMMAND_IDLE;
    }
    if (step.kind === "leave") leave();
    if (step.kind === "message") {
      const { key } = step.message;
      if (done === "paperCheck.cancelled" && key === "errors.state") setKeptProofId(context?.proofId ?? null);
      // Refused, and no read has shown that this person may still see the evidence.
      if (NO_RIGHT.has(key) && again.context === null) forget();
      // The page says it above the steps; the read after the command was refused for the same reason.
      setRead((prev) => (prev.problem?.key === key ? { ...prev, problem: null } : prev));
      // Of bound evidence the server compares no typed number: its record has lost the phone, and nothing is to be refused.
      const bound = (again.context ?? context)?.boundByAnswer === true;
      if (bound && key === "errors.phone-differs") step = { ...step, message: { ...step.message, key: "errors.recheck-pending" } };
    }
    const { state, notice } = commandOutcome(step);
    if (notice !== null) notify(notice);
    return state;
  };

  return (
    <StepCard title={t("paperCheck.title")}>
      <p className="text-sm text-slate-600">{t("paperCheck.intro")}</p>
      <Button variant="secondary" pending={reading} disabled={busy} onClick={() => void press()}>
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
          {context.accepted === true ? (
            canCancel(context, block, keptProofId) && <PaperCancellationForm context={context} send={send} />
          ) : (
            <PaperRefusalForm
              context={context}
              values={entries.refusal}
              onChange={(change) => setEntries((prev) => ({ ...prev, refusal: { ...prev.refusal, ...change } }))}
              send={send}
            />
          )}
        </div>
      )}
    </StepCard>
  );
}
