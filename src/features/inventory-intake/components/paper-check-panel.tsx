"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

import { COMMAND_IDLE, commandOutcome, type IntakeMessage as Message } from "../lib/intake-command";
import { contextAnswer, runPaperCheck, type SendPaperCheck } from "../lib/paper-check-flow";
import { canAccept, canCancel, checkHints, readsPaperCheck } from "../lib/paper-check-model";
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

/**
 * The evidence is read by a press alone, because each look is logged (P7-D5). It lives in memory, goes when the page is left,
 * and an answer that comes later is dropped. After a conflict it is read again and what was typed stays (PU-8).
 */
function PaperCheckBody() {
  const t = useTranslations("InventoryIntake");
  const { leadId, block, apply, reload, leave, notify, busy } = useIntake();
  const [read, setRead] = useState<Read>(NOTHING_READ);
  const [reading, setReading] = useState(false);
  /** How often a press has brought evidence: the evidence takes the focus then, and not after a conflict. */
  const [looks, setLooks] = useState(0);
  /** Evidence whose cancellation the server refused for its state: a result was completed with it, so it is not offered again. */
  const [keptProofId, setKeptProofId] = useState<string | null>(null);
  /** Number of the newest read; an older answer is dropped. */
  const newest = useRef(0);
  const evidenceRef = useRef<HTMLDivElement>(null);

  const forget = useCallback(() => {
    newest.current += 1;
    setRead(NOTHING_READ);
    setReading(false);
  }, []);
  usePageHide(forget);
  // Next keeps this route hidden (Activity): a name, a phone or a note must not come back with Back.
  useLayoutEffect(() => forget, [forget]);

  const look = useCallback(async (): Promise<boolean> => {
    const mine = ++newest.current;
    setReading(true);
    const answer = contextAnswer(await getPaperCheckContext(leadId));
    if (mine !== newest.current) return false;
    setReading(false);
    switch (answer.kind) {
      case "open":
        setRead({ context: answer.context, problem: null, nothing: false });
        return true;
      case "nothing":
        setRead({ ...NOTHING_READ, nothing: true });
        return false;
      case "leave":
        leave();
        return false;
      case "session":
        return false;
      case "failed":
        // Somebody who may not check keeps nothing on screen; after a failed read the text stays.
        setRead((prev) => ({
          context: answer.message.key === "errors.check-not-allowed-paper" ? null : prev.context,
          problem: answer.message,
          nothing: false,
        }));
        return false;
    }
  }, [leadId, leave]);

  useEffect(() => {
    if (looks > 0) evidenceRef.current?.focus();
  }, [looks]);

  const press = async () => {
    notify(null);
    if (await look()) setLooks((count) => count + 1);
  };

  const { context, problem, nothing } = read;

  const send: SendPaperCheck = async (command, done) => {
    notify(null);
    const step = await runPaperCheck({
      send: command,
      reload,
      reread: async () => {
        await look();
      },
    });
    if (step.kind === "done") {
      forget();
      apply(step.data);
      notify({ key: done }, "success");
      return COMMAND_IDLE;
    }
    if (step.kind === "leave") leave();
    if (done === "paperCheck.cancelled" && step.kind === "message" && step.message.key === "errors.state") setKeptProofId(context?.proofId ?? null);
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
      {reading && (
        <span role="status" className="sr-only">
          {t("paperCheck.reading")}
        </span>
      )}
      {problem !== null && <IntakeMessage value={problem} />}
      {nothing && (
        <p role="status" className="text-sm text-slate-700">
          {t("paperCheck.nothing")}
        </p>
      )}
      {context !== null && (
        <div className="space-y-4">
          <div ref={evidenceRef} tabIndex={-1} className="space-y-4 focus:outline-none">
            <PaperCheckNotice hints={checkHints(context, block, keptProofId)} />
            <PaperCheckEvidenceSection context={context} />
          </div>
          {canAccept(context) && (
            <>
              <PaperCheckScriptSection leadId={leadId} />
              <PaperAcceptanceForm context={context} send={send} />
            </>
          )}
          {context.accepted === true ? (
            canCancel(context, block, keptProofId) && <PaperCancellationForm context={context} send={send} />
          ) : (
            <PaperRefusalForm context={context} send={send} />
          )}
        </div>
      )}
    </StepCard>
  );
}
