"use client";

import { useTranslations } from "next-intl";
import { type FocusEvent, type ReactNode, useEffect, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useFormDraft, useSessionReturn } from "@/features/lead-shared/client";
import { formatDateTime } from "@/lib/format/vietnam-time";

import { otherGroupVersions } from "../../lib/checklist/answer-merge";
import {
  checklistCorrectionKey,
  correctedEdits,
  correctionOutlived,
  type DroppedEdit,
  droppedEdits,
  NO_CORRECTION_DRAFT,
  rebaseDraft,
} from "../../lib/checklist/checklist-draft";
import { compareRows, notKeptText } from "../../lib/checklist/compare-view";
import { cascadeReasons, correctionReasons, type CorrectionReason, g1Cascades } from "../../lib/checklist/correction-rule";
import { saveBody } from "../../lib/checklist/group-input";
import { idle, type NotSavedReason, panelEvent, type PanelState, saveFailureEvent, startSave } from "../../lib/checklist/panel-state";
import { sameUnit } from "../../lib/checklist/unit-equality";
import { movedProblems, unitPath } from "../../lib/checklist/unit-path";
import { type ChecklistProblems, checkGroupInput } from "../../schemas/checklist";
import { CHECKLIST_GROUP_NAME, type ChecklistCorrectionInput, type ChecklistInput } from "../../types";

import { useChecklistPage } from "./checklist-context";
import { CorrectionBox } from "./correction-box";
import type { Panel } from "./use-panel";
import { useProblemFocus } from "./use-problem-focus";

type ReasonKey = "reasonInvalid" | "reasonServer" | "reasonFailed" | "reasonForbidden" | "reasonIneligible" | "reasonStale";

const REASON_KEY: Record<NotSavedReason, ReasonKey> = {
  invalid: "reasonInvalid",
  server: "reasonServer",
  failed: "reasonFailed",
  network: "reasonFailed",
  session: "reasonFailed",
  forbidden: "reasonForbidden",
  ineligible: "reasonIneligible",
  stale: "reasonStale",
};

/**
 * The bar of Save and its status. On a phone it stays at the bottom of the screen while its group is on it, so the
 * result of a save is seen where the button was tapped (SV-193); above the test-environment banner, which is there too.
 */
const SAVE_BAR =
  "sticky bottom-0 z-20 -mx-4 space-y-1 border-t border-slate-200 bg-white px-4 py-3 sm:-mx-6 sm:px-6 " +
  "[html:has([data-test-environment-notice])_&]:bottom-14 md:static md:mx-0 md:border-0 md:p-0";

/** On a phone, where a control that takes the focus stops: above the bar, and below the group navigation on the way up. */
const FOCUS_MARGINS =
  "max-md:[&_:is(a,button,input,select,textarea,[tabindex]):not([data-save-bar]_*)]:scroll-mb-(--save-bar) " +
  "max-md:[&_:is(a,button,input,select,textarea,[tabindex]):not([data-save-bar]_*)]:scroll-mt-32";

/**
 * While the bar is at the bottom of the screen, whatever takes the focus is brought above it (SV-089). The browser alone
 * is not enough: for a textarea it scrolls to the caret and skips the field's scroll margin, and the status can take
 * several lines, so the margin is the measured height.
 */
function showAboveSaveBar({ currentTarget: group, target }: FocusEvent<HTMLElement>): void {
  const bar = group.querySelector<HTMLElement>("[data-save-bar]");
  if (bar === null || bar.contains(target) || getComputedStyle(bar).position !== "sticky") return;
  group.style.setProperty("--save-bar", `${bar.offsetHeight + 8}px`);
  target.scrollIntoView({ block: "nearest" });
}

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
 * or the server's 400 names `correction`, and the compare view after a 409 ("Save mine on top", "Discard mine"). Only
 * this panel waits for its save, except a G1 save that removes a space or switches the scope (A-12). A save that was
 * not accepted takes the focus to the first thing to correct (SV-193). What was typed in the correction box stays, as
 * the edits do, until they are saved or given up (SV-403).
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
  const [kept, setKept] = useState<DroppedEdit[]>([]);
  /** Set while a PUT is on its way, so a second click in the same frame sends nothing (Review Focus 3). */
  const saving = useRef(false);
  /** Set while the browser answers a mousedown: a focus given meanwhile comes from a tap or a click. */
  const tapping = useRef(false);
  const section = useRef<HTMLElement>(null);
  const focusProblem = useProblemFocus(section, panel.locked);
  // The save the outage stopped is an unsaved change again: its "Try again above" is gone from the page.
  useSessionReturn(() => setState((prev) => (prev.reason === "session" ? idle() : prev)));
  const name = CHECKLIST_GROUP_NAME[panel.group];
  const codes = page.spaceCodes;
  const groupView = view.groups?.[panel.group];
  const dirty = Object.keys(panel.edits).length > 0;
  const correcting = state.status === "correction";
  // A correction goes with the edits it was typed for (saved, discarded or taken back one by one): it must not turn up
  // as the reason of another edit.
  const outlived = correctionOutlived(typedCorrection.editKeys, panel.edits);
  useEffect(() => {
    if (outlived && !correcting) clearCorrection();
  });
  const cascade = panel.group === "identification" && g1Cascades(view, panel.input as ChecklistInput["identification"]);

  const save = async (correction: ChecklistCorrectionInput | null) => {
    if (saving.current || panel.locked) return;
    // Units left as stored keep their receiver and relay basis (A-18): only changed statements are checked.
    const unchangedPaths = new Set<string>();
    for (const [key, value] of panel.units) {
      if (!panel.storedUnits.has(key) || !sameUnit(panel.storedUnits.get(key), value)) continue;
      const path = unitPath(panel.group, panel.input, key);
      if (path !== null) unchangedPaths.add(path);
    }
    const problems = checkGroupInput(panel.group, panel.input, { ...page.rules, unchangedPaths });
    if (Object.keys(problems).length > 0) {
      setChecked(panel.input);
      setState((prev) => panelEvent(prev, { type: "invalid", problems }));
      focusProblem();
      return;
    }
    if (correction === null) {
      const found = [
        ...correctionReasons(panel.group, panel.content, panel.input, userId, view.visit, page.ctx),
        ...(cascade ? cascadeReasons(view, panel.input as ChecklistInput["identification"], userId) : []),
      ];
      setReasons(found);
      if (found.length > 0) {
        setState((prev) => panelEvent(prev, { type: "correction", server: false }));
        focusProblem();
        return;
      }
    }
    const started = startSave(state);
    if (!started.accepted) return;
    saving.current = true;
    setState(started.state);
    const head = { expectedVersion: panel.draftVersion ?? panel.version, correction };
    const body = saveBody(panel.group, panel.input, head, otherGroupVersions(view));
    const submitted = panel.draftText;
    const outcome = await page.save(panel.group, body, cascade);
    saving.current = false;
    if (outcome.kind === "saved") {
      panel.clearDraft(submitted);
      clearCorrection();
      page.clearNotKept(panel.group);
      setKept([]);
      setReasons([]);
      setState(idle());
      return;
    }
    const event = saveFailureEvent(outcome.error);
    setChecked(panel.input);
    focusProblem();
    if (event.type === "correction") {
      // The server's rule found what the page cannot see (a tombstone): the box opens and the edits stay (A-29).
      const others: ChecklistProblems = {};
      for (const path of Object.keys(outcome.error.fieldErrors ?? {})) if (path !== "correction") others[path] = "server";
      setState({ ...panelEvent(started.state, event), problems: others });
      return;
    }
    setState(panelEvent({ ...started.state, status: "idle" }, event));
  };

  let status: string;
  if (state.status === "saving") status = t("checklist.panel.saving");
  else if (state.status === "failed" && state.reason === "network") status = t("checklist.panel.notSavedNetwork");
  else if (state.status === "failed" && state.reason === "session") status = t("checklist.panel.notSavedSession");
  else if (state.status === "failed" && state.reason === "stale")
    status = t("checklist.panel.notSaved", {
      reason: t("checklist.panel.reasonStale", {
        group: t(`checklist.groups.${CHECKLIST_GROUP_NAME[state.staleGroup ?? panel.group]}`),
      }),
    });
  else if (state.status === "failed" && state.reason !== null)
    status = t("checklist.panel.notSaved", { reason: t(`checklist.panel.${REASON_KEY[state.reason]}` as "checklist.panel.reasonFailed") });
  else if (state.status === "correction") status = t("checklist.panel.notSaved", { reason: t("checklist.panel.reasonCorrection") });
  else if (dirty) status = t("checklist.panel.unsaved");
  else if (groupView?.updatedAt)
    status = t("checklist.panel.savedBy", {
      when: formatDateTime(groupView.updatedAt),
      name: groupView.updatedByName?.trim() || t("survey.unknownPerson"),
    });
  else status = t("checklist.panel.neverSaved");

  const notKept = [...(page.notKept[panel.group] ?? []), ...kept];
  const statusColor = correcting || state.status === "failed" ? "text-rose-700" : "text-slate-600";
  const title = t("checklist.panel.groupTitle", { no: groupNumber, name: t(`checklist.groups.${name}`) });

  return (
    <section
      ref={section}
      id={`cl-group-${panel.group}`}
      aria-labelledby={`cl-group-${panel.group}-title`}
      // The browser gives a tapped control the focus right after mousedown: the page must not move before the click.
      onMouseDownCapture={() => {
        tapping.current = true;
        setTimeout(() => (tapping.current = false));
      }}
      onFocus={(event) => {
        if (!tapping.current) showAboveSaveBar(event);
      }}
      className={`scroll-mt-32 space-y-4 md:scroll-mt-20 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 ${FOCUS_MARGINS}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`cl-group-${panel.group}-title`} className="text-base font-semibold text-slate-900">
          {title}
        </h2>
        <p aria-hidden="true" className={`hidden text-sm md:block ${statusColor}`}>
          {status}
        </p>
      </div>

      {notKept.length > 0 && (
        <Alert tone="info">{t("checklist.panel.notKept", { items: notKeptText(notKept, codes, t) })}</Alert>
      )}

      {panel.conflict && (
        <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-4">
          <p tabIndex={-1} data-problem className="text-sm font-medium text-rose-900">
            {t("checklist.panel.conflict")}
          </p>
          <ul className="space-y-2 text-sm">
            {compareRows(panel.edits, panel.storedUnits, codes, t).map((row) => (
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
                );
                setKept(droppedEdits(rebased.dropped, panel.edits));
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
        <div className="flex items-center gap-3">
          {!correcting && (
            <Button pending={state.status === "saving"} disabled={panel.locked || !dirty || panel.conflict} onClick={() => void save(null)}>
              {state.status === "saving" ? t("checklist.panel.saving") : t("checklist.panel.save")}
            </Button>
          )}
          <p role="status" aria-live="polite" className={`min-w-0 break-words text-sm ${statusColor}`}>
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
