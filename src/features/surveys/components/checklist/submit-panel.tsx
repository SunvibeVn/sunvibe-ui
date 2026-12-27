"use client";

import { useTranslations } from "next-intl";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { BusyWait, OwnerLeadsKey } from "@/features/lead-shared";
import { useSessionReturn } from "@/features/lead-shared/client";

import { sessionText } from "../../lib/checklist/autosave-text";
import { previewModel } from "../../lib/checklist/preview-model";
import { createInFlightGuard, submitFailureStep, submitPanelState } from "../../lib/checklist/submission-model";

import { useChecklistPage } from "./checklist-context";
import { ReadinessList } from "./readiness-list";
import { SubmitConfirmDialog } from "./submit-confirm-dialog";
import { useUnsavedChanges } from "./use-leave-guard";
import { useOutageCause } from "./use-outage-cause";

type Failure = { texts: OwnerLeadsKey[]; busy?: BusyWait; correlationId?: string };

/**
 * "Submit for review" under the known gaps of an editable draft (survey-checklist submission spec 6.1, U-1): the button
 * when the read allows it, else the first failing gate. A second click while one is on its way is ignored; a repeat
 * the server already took answers 200 and counts as a success (A-4). Every panel waits for the answer. Before it asks,
 * the page saves what is ready: what still waits is then named in the dialog, and stays out of the record because nothing
 * goes by itself while the dialog is open (survey-checklist AS-D11). A save of a leaving moment still goes: the dialog
 * waits for its answer, and closes when none comes or when the answer closes the gate.
 */
export function SubmitPanel() {
  const t = useTranslations("OwnerLeads");
  const { view, userId, leadId, checklistId, locks, submit, autosave } = useChecklistPage();
  const [guard] = useState(createInFlightGuard);
  const [open, setOpen] = useState(false);
  /** The page sends what is typed before the dialog asks. */
  const [preparing, setPreparing] = useState(false);
  const [pending, setPending] = useState(false);
  /** An answer took the dialog and the button away. */
  const [gateShut, setGateShut] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const unsaved = useUnsavedChanges({ userId, leadId, checklistId });
  const model = useMemo(() => previewModel(view, t), [view, t]);
  const state = submitPanelState(view);
  const outageCause = useOutageCause();
  useSessionReturn(() => setFailure((prev) => (prev?.texts.includes("checklist.panel.notSavedSession") ? null : prev)));
  const failureRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  // "Not saved yet" is true until every save has its answer; the page asks for them by itself (SV-479).
  const states = Object.values(autosave.groups).map(({ state }) => state);
  const unanswered = states.some((state) => state === "network" || state === "sending" || state === "session");
  const saving = states.includes("sending");
  // During a save the other groups with edits read "network" too.
  const noAnswer = saving ? undefined : states.find((state) => state === "network" || state === "session");
  const { hold } = autosave;
  const asking = preparing || open;
  useEffect(() => (asking ? hold() : undefined), [asking, hold]);
  if (open && !pending && noAnswer !== undefined) {
    setOpen(false);
    setFailure({ texts: [noAnswer === "session" ? "checklist.panel.notSavedSession" : "checklist.panel.notSavedNetwork"] });
  } else if (open && !pending && !saving && state.kind !== "available") {
    setOpen(false);
    setGateShut(true);
  }
  useEffect(() => {
    if (gateShut && !document.activeElement?.matches("input, textarea, select")) titleRef.current?.focus({ preventScroll: true });
  }, [gateShut]);
  const forgetNetwork = useEffectEvent(() => {
    if (failure?.texts.includes("checklist.panel.notSavedNetwork") !== true) return;
    // Without a scroll: nobody pressed anything (AS-4). The answer may have taken the button away.
    if (failureRef.current?.contains(document.activeElement)) (buttonRef.current ?? titleRef.current)?.focus({ preventScroll: true });
    setFailure(null);
  });
  const waited = useRef(unanswered);
  useEffect(() => {
    if (waited.current && !unanswered) forgetNetwork();
    waited.current = unanswered;
  }, [unanswered]);
  // The button may be gone after the read of a refusal: focus lands on the reason, not on the page body. Who went on
  // typing in another field stays there; the reason is read out (aria-live).
  useEffect(() => {
    if (failure !== null && !document.activeElement?.matches("input, textarea, select")) failureRef.current?.focus();
  }, [failure]);
  if (state.kind === "hidden") return null;

  const prepare = () =>
    void guard.run(async () => {
      setPreparing(true);
      setGateShut(false);
      setFailure(null);
      try {
        const ready = await autosave.sendReady();
        if (ready.kind === "no-answer") {
          setFailure({ texts: [ready.reason === "session" ? "checklist.panel.notSavedSession" : "checklist.panel.notSavedNetwork"] });
        } else if (submitPanelState(ready.view ?? view).kind === "available") setOpen(true);
      } finally {
        // In one step with the opening: between the two nothing may go by itself.
        setPreparing(false);
      }
    });

  const send = () =>
    void guard.run(async () => {
      setPending(true);
      setFailure(null);
      const outcome = await submit();
      setPending(false);
      setOpen(false);
      if (outcome.kind === "saved") return;
      const step = submitFailureStep(outcome.error);
      if (step.kind === "message") {
        const { texts, busy, correlationId } = step;
        setFailure({ texts, ...(busy && { busy }), ...(correlationId !== undefined && { correlationId }) });
      }
    });

  return (
    <section aria-labelledby="cl-submit-title" className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 id="cl-submit-title" ref={titleRef} tabIndex={-1} className="text-base font-semibold text-slate-900 focus:outline-none">
        {t("checklist.submit.title")}
      </h2>
      <ReadinessList title={t("checklist.preview.gaps")} lines={model.gaps} empty={t("checklist.preview.noGaps")} />
      {failure !== null && (
        <div ref={failureRef} tabIndex={-1} aria-live="polite" className="focus:outline-none">
          <Alert tone="error">
            {failure.busy !== undefined && <p>{t("errors.busy", failure.busy)}</p>}
            {(failure.busy === undefined ? failure.texts : []).map((text) => (
              <p key={text}>{t(text === "checklist.panel.notSavedSession" ? sessionText(outageCause) : text)}</p>
            ))}
            {failure.correlationId !== undefined && (
              <p className="mt-1 text-xs">{t("errors.supportCode", { correlationId: failure.correlationId })}</p>
            )}
          </Alert>
        </div>
      )}
      {state.kind === "available" ? (
        <Button ref={buttonRef} pending={preparing} disabled={locks.all || pending} onClick={prepare}>
          {t("checklist.submit.button")}
        </Button>
      ) : (
        <p className="text-sm font-medium text-slate-700">{t(state.text)}</p>
      )}
      {open && (
        <SubmitConfirmDialog
          unconfirmed={model.unconfirmed.map((line) => line.text)}
          warnings={model.warnings}
          unsaved={unsaved && !saving}
          saving={saving}
          pending={pending}
          onClose={() => setOpen(false)}
          onConfirm={send}
        />
      )}
    </section>
  );
}
