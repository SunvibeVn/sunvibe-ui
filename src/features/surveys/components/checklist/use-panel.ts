"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";

import { useDraft } from "@/features/lead-shared/client";

import {
  applyUnitChanges,
  checklistDraftKey,
  checklistUnansweredKey,
  readChecklistDraft,
  readUnanswered,
  writeChecklistDraft,
} from "../../lib/checklist/checklist-draft";
import { metaOfUnits } from "../../lib/checklist/correction-rule";
import { type GroupEdits, inputOfContent, toGroupInput, type UnitValue, unitsOfInput } from "../../lib/checklist/group-input";
import { enteredBy, settleRelay, statedAsStored, type TypedRelay } from "../../lib/checklist/receiver-options";
import { isPanelLocked } from "../../lib/checklist/page-state";
import type { ChecklistContent, ChecklistGroupPath, ChecklistInput, ChecklistUnitMeta } from "../../types";

import { useChecklistPage } from "./checklist-context";

/** One group's editing state: the stored input, the user's edits (tab-memory draft) and the body they make. */
export type Panel<G extends ChecklistGroupPath = ChecklistGroupPath> = {
  group: G;
  content: ChecklistContent[G] | undefined;
  /** The group version on screen. */
  version: number;
  stored: ChecklistInput[G];
  storedUnits: Map<string, UnitValue>;
  /** The body the next save sends: the stored input plus the edits (A-4). */
  input: ChecklistInput[G];
  units: Map<string, UnitValue>;
  metas: Map<string, ChecklistUnitMeta>;
  edits: GroupEdits;
  created: readonly string[];
  /**
   * The draft was typed on an older version than the screen's: the compare view (spec 6.2). Not judged while the page's
   * own save of this group, or one that changes the other groups too, has no answer (survey-checklist AS-D4).
   */
  conflict: boolean;
  draftText: string;
  draftVersion: number | null;
  locked: boolean;
  /** Sets one unit; an edit equal to the stored unit is no edit. `created`: an entry the user adds. */
  setUnit(key: string, value: UnitValue, created?: boolean): void;
  /** Sets several units in one change (a list emptied, an entry replaced). */
  setUnits(changes: readonly (readonly [key: string, value: UnitValue, created?: boolean])[]): void;
  /** Replaces the draft (after a rebase): the edits typed on `version`. */
  replaceDraft(version: number, edits: GroupEdits): void;
  clearDraft(submitted?: string): void;
};

export function usePanel<G extends ChecklistGroupPath>(group: G): Panel<G> {
  const page = useChecklistPage();
  const key = checklistDraftKey({ userId: page.userId, leadId: page.leadId, checklistId: page.checklistId, group });
  const [text, setText, clearText] = useDraft(key);
  const draft = useMemo(() => readChecklistDraft(text), [text]);
  const [outText] = useDraft(checklistUnansweredKey(page));
  const out = useMemo(() => readUnanswered(outText), [outText]);
  const sent = out?.group === group ? out.sent : null;
  const groupView = page.view.groups?.[group];
  const version = groupView?.version ?? 0;
  const content = groupView?.content as ChecklistContent[G] | undefined;
  const { spaces, scope } = page.ctx;
  const ctx = useMemo(() => ({ spaces, scope }), [spaces, scope]);
  const edits = useMemo(() => draft?.edits ?? {}, [draft?.edits]);
  const created = useMemo(() => draft?.created ?? [], [draft?.created]);
  const stored = useMemo(() => inputOfContent(group, content, ctx), [group, content, ctx]);
  const storedUnits = useMemo(() => unitsOfInput(group, stored), [group, stored]);
  const input = useMemo(() => toGroupInput(group, content, edits, ctx), [group, content, edits, ctx]);
  const units = useMemo(() => unitsOfInput(group, input), [group, input]);
  const metas = useMemo(() => metaOfUnits(group, content), [group, content]);
  const draftVersion = draft?.version ?? null;
  const isBehind = draftVersion !== null && draftVersion !== version;

  /** By unit: "How it reached you" as typed for a statement that is put back for now, until the field is left. */
  const typedRelays = useRef(new Map<string, TypedRelay>());
  useEffect(() => {
    const held = typedRelays.current;
    const forget = ({ target }: FocusEvent) => {
      // The window lost the focus, not the field: the person goes on where they were.
      if (document.activeElement !== target) held.clear();
    };
    document.addEventListener("focusout", forget);
    return () => {
      document.removeEventListener("focusout", forget);
      held.clear();
    };
  }, []);

  const setUnits = useCallback(
    (changes: readonly (readonly [string, UnitValue, boolean?])[]) => {
      const ruled = changes.map(([unitKey, raw, isNew]) => {
        const stored = storedUnits.get(unitKey);
        const { unit, typed } = settleRelay(raw, stored, page.userId, typedRelays.current.get(unitKey), {
          current: units.get(unitKey),
          mine: enteredBy(metas.get(unitKey), page.userId),
          inFlight: sent !== null && Object.hasOwn(sent.edits, unitKey) && !statedAsStored(stored, sent.edits[unitKey]),
          inConflict: isBehind,
        });
        // Without a focused field nothing would say that it was left (a select clicked in some browsers).
        const inField = document.activeElement?.matches("input, select, textarea, button") === true;
        if (typed !== undefined && inField) typedRelays.current.set(unitKey, typed);
        else typedRelays.current.delete(unitKey);
        return [unitKey, unit, isNew] as const;
      });
      const next = applyUnitChanges({ edits, created: [...created] }, ruled, { storedUnits, sent });
      setText(writeChecklistDraft(draftVersion ?? version, next.edits, next.created));
    },
    [edits, storedUnits, units, metas, sent, created, isBehind, draftVersion, version, setText, page.userId],
  );
  const setUnit = useCallback(
    (unitKey: string, value: UnitValue, isNew = false) => setUnits([[unitKey, value, isNew]]),
    [setUnits],
  );

  const replaceDraft = useCallback(
    (nextVersion: number, nextEdits: GroupEdits) => setText(writeChecklistDraft(nextVersion, nextEdits, created)),
    [created, setText],
  );

  return {
    group,
    content,
    version,
    stored,
    storedUnits,
    input,
    units,
    metas,
    edits,
    created,
    conflict: isBehind && sent === null && out?.cascade !== true,
    draftText: text,
    draftVersion,
    locked: isPanelLocked(page.locks, group),
    setUnit,
    setUnits,
    replaceDraft,
    clearDraft: clearText,
  };
}
