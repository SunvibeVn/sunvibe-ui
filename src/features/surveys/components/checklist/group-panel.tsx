"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useFocusHandover, useFormDraft, useSessionReturn } from "@/features/lead-shared/client";
import { formatDateTime } from "@/lib/format/vietnam-time";

import { type PressedPlan, pressedPlan } from "../../lib/checklist/autosave-flow";
import { autosaveText, sessionText } from "../../lib/checklist/autosave-text";
import {
  checklistCorrectionKey,
  correctedEdits,
  correctionOutlived,
  droppedEdits,
  NO_CORRECTION_DRAFT,
  rebaseDraft,
} from "../../lib/checklist/checklist-draft";
import { compareRows, notKeptText } from "../../lib/checklist/compare-view";
import type { CorrectionReason } from "../../lib/checklist/correction-rule";
import { receiverNames } from "../../lib/checklist/receiver-options";
import { idle, type NotSavedReason, panelEvent, type PanelState, saveFailureEvent, startSave } from "../../lib/checklist/panel-state";
import { movedProblems } from "../../lib/checklist/unit-path";
import type { ChecklistProblems } from "../../schemas/checklist";
import { CHECKLIST_GROUP_NAME, type ChecklistContent, type ChecklistCorrectionInput, type ChecklistGroupPath } from "../../types";

import { type CommandOutcome, useChecklistPage } from "./checklist-context";
import { CorrectionBox } from "./correction-box";
import { useAboveSaveBar } from "./use-above-save-bar";
import { useOutageCause } from "./use-outage-cause";
import type { Panel } from "./use-panel";
import { useProblemFocus } from "./use-problem-focus";

/** What a pressed Save came to: what the server said, or why nothing was sent. */
type PanelOutcome = CommandOutcome | Exclude<PressedPlan<ChecklistGroupPath>, { kind: "send" }>;

type ReasonKey = "reasonInvalid" | "reasonServer" | "reasonFailed" | "reasonForbidden" | "reasonIneligible" | "reasonStale";

const REASON_KEY: Record<NotSavedReason, ReasonKey> = {
  invalid: "reasonInvalid",
  server: "reasonServer",
  failed: "reasonFailed",
  network: "reasonFailed",
  session: "reasonFailed",
  refused: "reasonFailed",
  forbidden: "reasonForbidden",
  ineligible: "reasonIneligible",
  stale: "reasonStale",
};

/**
 * The bar of Save and its status. On a phone it stays at the bottom of the screen while its group is on it, so the
 * result of a save is seen where the button was tapped (SV-193); above the test-environment banner, which is there too.
 * `data-in-flow`: it leaves no room for the field in use (use-above-save-bar.ts).
 */
const SAVE_BAR =
  "sticky bottom-0 z-20 -mx-4 space-y-1 border-t border-slate-200 bg-white px-4 py-3 sm:-mx-6 sm:px-6 " +
  "[html:has([data-test-environment-notice])_&]:bottom-14 data-in-flow:static md:static md:mx-0 md:border-0 md:p-0";

/** On a phone a control that takes the focus stops above the bar; on the way up the page's scroll padding holds it. */
const FOCUS_MARGIN =
  "max-md:[&_:is(a,button,input,select,textarea,[tabindex]):not([data-save-bar]_*)]:scroll-mb-[var(--save-bar,8rem)]";

/**
 * With large text on a narrow screen the fields stay inside the group (SV-527): a fieldset is by default never narrower
 * than its content, and a long word may break where it would make its line wider than the screen.
 */
const STAYS_INSIDE = "[&_fieldset]:min-w-0 wrap-anywhere";

type GroupPanelProps = {
  panel: Panel;
  /** G-number of the group (1..8). */
  groupNumber: number;
  /** `check`: the save check the problems come from, by identity (`FeeList`). */
  children: (problems: ChecklistProblems, check: unknown) => ReactNode;
};

/**
 * One group of the Edit tab (survey-checklist spec 6.2): its own Save and status ("Saved <time> by <name>", "Unsaved
 * changes", "Saving…", "Not saved: <reason>"), the page's checks, the correction box when the rule of 4.5 asks for one
 * or the server's 400 names `correction`, and the compare view after a 409 ("Save mine on top", "Discard mine"). A Save
 * waits its turn among the commands of the page and is made of the group as it is then (survey-checklist AS-D3). Only
 * this panel waits for its save, except a G1 save that removes a space or switches the scope (A-12). A save that was
 * not accepted takes the focus to the first thing to correct (SV-193). What was typed in the correction box stays, as
 * the edits do, until they are saved or given up (SV-403). The status also says what the page saves by itself, and why
 * something waits; only "Saving…" and "Saved" of those saves change without being read out (autosave spec, section 5).
 */
export function GroupPanel({ panel, groupNumber, children }: GroupPanelProps) {
  const t = useTranslations("OwnerLeads");
  const page = useChecklistPage();
  const { view, userId } = page;
  const [state, setState] = useState<PanelState>(idle);
  /** The body that the problems of `state` were found in: their paths name its rows. */
  const [checked, setChecked] = useState(panel.input);
  const [reasons, setReasons] = useState<CorrectionReason[]>([]);
  const [typedCorrection, setTypedCorrection, clearCorrection] = useFormDraft(
    checklistCorrectionKey({ userId, leadId: page.leadId, checklistId: page.checklistId, group: panel.group }),
    NO_CORRECTION_DRAFT,
  );
  /** Set from the press until the save ended, so a second click in the same frame sends nothing (Review Focus 3). */
  const saving = useRef(false);
  const aboveSaveBar = useAboveSaveBar();
  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusProblem = useProblemFocus(section, panel.locked);
  // The save the outage stopped is an unsaved change again: its "Try again above" is gone from the page.
  useSessionReturn(() => setState((prev) => (prev.reason === "session" ? idle() : prev)));
  const name = CHECKLIST_GROUP_NAME[panel.group];
  const codes = page.spaceCodes;
  const risks = (panel.content as ChecklistContent["safety"] | undefined)?.hazards?.value ?? [];
  const nameOf = receiverNames(page.view.leadStaff ?? [], panel.metas.values(), risks);
  const groupView = view.groups?.[panel.group];
  const dirty = Object.keys(panel.edits).length > 0;
  const correcting = state.status === "correction";
  const auto = page.autosave.groups[panel.group];
  /** The last save of the group was the person's: its end is said aloud, that of the page's own save is not. */
  const [pressed, setPressed] = useState(false);
  /** What a pressed Save left behind that the page goes on with by itself. */
  const handedOver = state.status === "failed" && (state.reason === "network" || state.reason === "session" || state.reason === "refused");
  const answers = page.answers[panel.group] ?? 0;
  const [answersSeen, setAnswersSeen] = useState(answers);
  if (answers !== answersSeen) {
    // The group was saved, whoever sent it: the end of a Save before that is over, and its marks once nothing is left.
    setAnswersSeen(answers);
    if (state.status !== "saving") {
      setPressed(false);
      if (!dirty || handedOver) setState(idle());
    }
  }
  // A correction goes with the edits it was typed for (saved, discarded or taken back one by one): it must not turn up
  // as the reason of another edit.
  const outlived = correctionOutlived(typedCorrection.editKeys, panel.edits);
  useEffect(() => {
    if (outlived && !correcting) clearCorrection();
  });

  const save = async (correction: ChecklistCorrectionInput | null) => {
    if (saving.current || panel.locked || !startSave(state).accepted) return;
    saving.current = true;
    setPressed(true);
    setState((prev) => startSave(prev).state);
    const submitted = panel.draftText;
    let input = panel.input;
    try {
      const outcome = await page.turn<PanelOutcome>(
        panel.group,
        async (at) => {
          const plan = pressedPlan({ group: panel.group, ...at, rules: page.rules }, correction);
          if (plan.kind !== "nothing") input = plan.input;
          return plan.kind === "send" ? page.save(plan.save.group, plan.save.body, plan.save.cascade) : plan;
        },
        (error) => ({ kind: "failed", error }),
      );
      if (correction === null) setReasons([]);
      showOutcome(outcome, submitted, input);
    } finally {
      saving.current = false;
      // Also after an error of the page itself: the panel never stays "Saving…".
      setState((prev) => (prev.status === "saving" ? idle() : prev));
    }
  };

  const showOutcome = (outcome: PanelOutcome, submitted: string, input: typeof panel.input) => {
    if (outcome.kind === "saved" || outcome.kind === "nothing") {
      // Nothing was left to send: the stored content says the same as the draft.
      panel.clearDraft(outcome.kind === "nothing" ? undefined : submitted);
      clearCorrection();
      page.clearNotKept(panel.group);
      setReasons([]);
      setState(idle());
      return;
    }
    setChecked(input);
    focusProblem();
    if (outcome.kind === "invalid") {
      setState((prev) => panelEvent(prev, { type: "invalid", problems: outcome.problems }));
      return;
    }
    if (outcome.kind === "correction") {
      setReasons(outcome.reasons);
      setState((prev) => panelEvent(prev, { type: "correction", server: false }));
      return;
    }
    const event = saveFailureEvent(outcome.error, outcome.refused);
    if (event.type === "correction") {
      // The server's rule found what the page cannot see (a tombstone): the box opens and the edits stay (A-29).
      const others: ChecklistProblems = {};
      for (const path of Object.keys(outcome.error.fieldErrors ?? {})) if (path !== "correction") others[path] = "server";
      setState((prev) => ({ ...panelEvent(prev, event), problems: others }));
      return;
    }
    setState((prev) => panelEvent({ ...prev, status: "idle" }, event));
  };

  const outageCause = useOutageCause();
  const autoText = auto === undefined ? null : autosaveText(auto);
  // What stops every save comes before the end of a pressed Save; what an edit waits for comes after it.
  const autoSpeaks = state.status !== "saving" && autoText !== null && (auto?.state !== "waiting" || handedOver || state.status === "idle");
  const said = handedOver && !dirty ? idle() : state;
  let status: string;
  if (state.status === "saving") status = t("checklist.panel.saving");
  else if (autoSpeaks) status = auto?.state === "session" ? t(sessionText(outageCause)) : t(autoText.key, { count: autoText.count ?? 0 });
  else if (said.status === "failed" && said.reason === "network") status = t("checklist.panel.notSavedNetwork");
  else if (said.status === "failed" && said.reason === "session") status = t(sessionText(outageCause));
  else if (said.status === "failed" && said.reason === "refused") status = t("checklist.panel.notSavedRefused");
  else if (said.status === "failed" && said.reason === "stale")
    status = t("checklist.panel.notSaved", {
      reason: t("checklist.panel.reasonStale", {
        group: t(`checklist.groups.${CHECKLIST_GROUP_NAME[said.staleGroup ?? panel.group]}`),
      }),
    });
  else if (said.status === "failed" && said.reason !== null)
    status = t("checklist.panel.notSaved", { reason: t(`checklist.panel.${REASON_KEY[said.reason]}` as "checklist.panel.reasonFailed") });
  else if (said.status === "correction") status = t("checklist.panel.notSaved", { reason: t("checklist.panel.reasonCorrection") });
  else if (dirty) status = t("checklist.panel.unsaved");
  else if (groupView?.updatedAt)
    status = t("checklist.panel.savedBy", {
      when: formatDateTime(groupView.updatedAt),
      name: groupView.updatedByName?.trim() || t("survey.unknownPerson"),
    });
  else status = t("checklist.panel.neverSaved");

  const notKept = page.notKept[panel.group] ?? [];
  const dismissFocus = useFocusHandover(notKept.length > 0, heading);
  // Nothing turns red by a save the page made.
  const statusColor = autoSpeaks && auto?.state !== "sending" ? "text-amber-700" : !autoSpeaks && (correcting || said.status === "failed") ? "text-rose-700" : "text-slate-600";
  // Read out are the result of Save, a failure and a reason to wait; not that something was typed or went by itself.
  const isPlain = !autoSpeaks && said.status === "idle";
  const silent = (autoSpeaks && auto?.state === "sending") || (isPlain && (dirty || !pressed));
  const title = t("checklist.panel.groupTitle", { no: groupNumber, name: t(`checklist.groups.${name}`) });

  return (
    <section
      ref={section}
      id={`cl-group-${panel.group}`}
      aria-labelledby={`cl-group-${panel.group}-title`}
      {...aboveSaveBar}
      className={`space-y-4 max-md:-scroll-mt-4 md:scroll-mt-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 ${STAYS_INSIDE} ${FOCUS_MARGIN}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          ref={heading}
          tabIndex={-1}
          id={`cl-group-${panel.group}-title`}
          className="rounded-sm text-base font-semibold text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600"
        >
          {title}
        </h2>
        <p aria-hidden="true" className={`hidden text-sm md:block ${statusColor}`}>
          {status}
        </p>
      </div>

      {notKept.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <Alert tone="info">
              <p className="whitespace-pre-line break-words">{t("checklist.panel.notKept", { items: notKeptText(notKept, codes, t) })}</p>
            </Alert>
          </div>
          <Button variant="ghost" {...dismissFocus} onClick={() => page.clearNotKept(panel.group, { texts: true })}>
            {t("notice.dismiss")}
          </Button>
        </div>
      )}

      {panel.conflict && (
        <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-4">
          <p tabIndex={-1} data-problem className="text-sm font-medium text-rose-900">
            {t("checklist.panel.conflict")}
          </p>
          <ul className="space-y-2 text-sm">
            {compareRows(panel.edits, panel.storedUnits, codes, t, nameOf, panel.created).map((row) => (
              <li key={row.key} className="rounded-lg bg-white px-3 py-2">
                <p className="font-medium text-slate-900">{row.label}</p>
                <p className="break-words text-slate-700">
                  {t("checklist.panel.savedNow")}: {row.savedNow}
                </p>
                <p className="break-words text-slate-700">
                  {t("checklist.panel.yours")}: {row.yours}
                </p>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={panel.locked}
              onClick={() => {
                const rebased = rebaseDraft(
                  { version: panel.draftVersion ?? panel.version, edits: panel.edits, created: [...panel.created] },
                  panel.group,
                  panel.content,
                  page.ctx,
                  page.userId,
                );
                page.addNotKept(panel.group, droppedEdits(rebased, panel.edits));
                panel.replaceDraft(panel.version, rebased.edits);
              }}
            >
              {t("checklist.panel.saveMine")}
            </Button>
            <Button variant="secondary" disabled={panel.locked} onClick={() => panel.clearDraft()}>
              {t("checklist.panel.discardMine")}
            </Button>
          </div>
        </div>
      )}

      {children(movedProblems(state.problems, checked, panel.input), state.problems)}

      <div data-save-bar className={correcting ? "" : SAVE_BAR}>
        {!correcting && (
          <p aria-hidden="true" className="truncate text-xs font-medium text-slate-600 md:hidden">
            {title}
          </p>
        )}
        {/* The status needs 8rem: with large text it goes under the button, or the bar would fill the screen (SV-422). */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {!correcting && (
            <Button pending={state.status === "saving"} disabled={panel.locked || !dirty || panel.conflict} onClick={() => void save(null)}>
              {state.status === "saving" ? t("checklist.panel.saving") : t("checklist.panel.save")}
            </Button>
          )}
          <p role="status" aria-live={silent ? "off" : "polite"} className={`min-w-0 flex-1 basis-32 break-words text-sm ${statusColor}`}>
            {status}
          </p>
        </div>
        {!correcting && panel.locked && state.status !== "saving" && <p className="text-sm text-slate-600">{t("checklist.panel.locked")}</p>}
      </div>

      {correcting && (
        <CorrectionBox
          form={typedCorrection}
          onChange={(form) => setTypedCorrection({ ...form, editKeys: correctedEdits(reasons, panel.edits) })}
          reasons={reasons}
          server={state.serverCorrection}
          rules={page.rules}
          pending={panel.locked}
          onSubmit={(correction) => {
            // Sent for what the box asks about now, which may be more than when it was typed.
            setTypedCorrection({ ...typedCorrection, editKeys: correctedEdits(reasons, panel.edits) });
            void save(correction);
          }}
          onCancel={() => {
            clearCorrection();
            setState(idle());
          }}
        />
      )}
    </section>
  );
}
