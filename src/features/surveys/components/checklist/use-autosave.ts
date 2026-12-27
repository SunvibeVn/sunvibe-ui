"use client";

import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";

import { useSession } from "@/features/auth/client";
import { tabDrafts, useSessionReturn } from "@/features/lead-shared/client";

import {
  automaticPlan,
  bodyIsStored,
  checklistRulesOf,
  longCodeOf,
  type RefusedEdits,
  refusedEdits,
  sameEdits,
} from "../../lib/checklist/autosave-flow";
import { AUTOSAVE, changed, dueAt, type GroupTiming, nextTryAt, settled, signalTryAt, started } from "../../lib/checklist/autosave-state";
import { checklistDraftKey, readChecklistDraft, rebaseDraft, type UnansweredSave } from "../../lib/checklist/checklist-draft";
import type { CommandEnd } from "../../lib/checklist/command-flow";
import { contextOf } from "../../lib/checklist/correction-rule";
import { CHECKLIST_GROUP_PATHS, type ChecklistGroupPath, type ChecklistView } from "../../types";

import type { Autosave, GroupAutosave } from "./checklist-context";
import type { AutosaveCommands, SaveSender } from "./use-checklist";

type PageNow = {
  key: { userId: string; leadId: string; checklistId: string } | null;
  /** The view on screen; null before the first read and after a refused one. */
  view: ChecklistView | null;
  tab: string;
  commands: AutosaveCommands;
  signedIn: boolean;
};

type NoAnswer = "network" | "session";
type Shown = Pick<Autosave, "groups" | "offline">;

const NOTHING_SHOWN: Shown = { groups: {}, offline: [] };
const NO_CHANGE: GroupTiming = { firstChangeAt: null, lastChangeAt: null, startedAt: null };
/** The longest time a browser waits; a longer one fires at once. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

const isSessionEnd = (end: CommandEnd) => end.kind === "unanswered" && (end.error.kind === "unavailable" || end.error.kind === "signed-out");
const boxOf = (group: ChecklistGroupPath) => document.getElementById(`cl-group-${group}`);
const isFocused = (group: ChecklistGroupPath) => boxOf(group)?.contains(document.activeElement) === true;
/** The space whose code field holds this element (`IdentificationPanel`). */
const codeFieldOf = (element: EventTarget | null) =>
  (element instanceof Element ? element.closest<HTMLElement>("[data-code-of]")?.dataset.codeOf : undefined) ?? null;
const inSight = () => document.visibilityState !== "hidden";

/** The saver whose page showed the checklist last: one that was left stops when another page goes on with the drafts. */
const newestSaver = new Map<string, object>();

/**
 * What saves one checklist page by itself, apart from React: it lives on after the page was left, until the leaving run
 * and its answers are done (survey-checklist AS-D13). One timer; every decision is taken from the tab's drafts and the
 * newest view at the moment it is due.
 */
function createSaver() {
  const self = {};
  let page: PageNow | null = null;
  /** The route is on screen: the timer may run. A leaving run goes on without it. */
  let live = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timings = new Map<ChecklistGroupPath, GroupTiming>();
  const texts = new Map<ChecklistGroupPath, string>();
  /** `onVersion`: after a version conflict only, for the version the edits were typed on. */
  const refused = new Map<ChecklistGroupPath, RefusedEdits & { onVersion: number | null }>();
  /** The groups whose other edits went once more after a refusal; the next refusal stops the group. */
  const againSent = new Set<ChecklistGroupPath>();
  /** By space, the long code with which the person was seen to leave its field (AS-D2). */
  const codesLeft = new Map<string, string>();
  /** False from the moment the page is taken away: a field that goes with it was not left by the person. */
  let onScreen = false;
  /** The groups that wait for no time. */
  const atOnce = new Set<ChecklistGroupPath>();
  let sending: ChecklistGroupPath | null = null;
  let hadKept = false;
  /** When the network came back, the page came into sight or was opened, for the save without an answer. */
  let signalAt: number | null = null;
  /** After an answer that is about the session nothing starts before this, whatever is due. */
  let notSooner = Number.NEGATIVE_INFINITY;
  /** The session is back: nothing starts before the read of the page has ended. */
  let readToAwait: number | null = null;
  let judging: Promise<void> | null = null;
  let judged = "";
  let run: Promise<NoAnswer | null> | null = null;
  let onceMore = false;
  /** Who asked that nothing goes for its time alone: the submit dialog says what is not part of the record (AS-D11). */
  const holds = new Set<object>();
  let shown = NOTHING_SHOWN;
  const listeners = new Set<() => void>();

  const now = () => performance.now();
  const timingOf = (group: ChecklistGroupPath) => timings.get(group) ?? NO_CHANGE;
  const textOf = (group: ChecklistGroupPath) => (page?.key ? (tabDrafts.get(checklistDraftKey({ ...page.key, group })) ?? "") : "");
  const draftOf = (group: ChecklistGroupPath) => readChecklistDraft(textOf(group));
  const maySend = () => page !== null && page.signedIn && readToAwait === null;
  const isNewest = () => (newestSaver.get(page?.key?.checklistId ?? "") ?? self) === self;
  const isOnVersionOf = (view: ChecklistView, group: ChecklistGroupPath) => draftOf(group)?.version === (view.groups?.[group]?.version ?? 0);

  function planOf(group: ChecklistGroupPath, view: ChecklistView, leaving: boolean) {
    const rules = checklistRulesOf(view, page?.key?.userId ?? "");
    return automaticPlan(
      { group, view, draft: draftOf(group), rules },
      { leaving, focused: isFocused(group), codesLeft, refused: refused.get(group) ?? null },
    );
  }

  /** What the page says of a group; undefined: nothing beyond "unsaved" or "saved". */
  function stateOf(group: ChecklistGroupPath, view: ChecklistView, kept: UnansweredSave | null): GroupAutosave | undefined {
    const draft = draftOf(group);
    if (group === sending) return { state: "sending", held: null };
    if (draft === null && kept?.group !== group) return undefined;
    if (page?.signedIn !== true) return { state: "session", held: null };
    if (kept !== null) return { state: "network", held: null };
    const { save, held } = planOf(group, view, false);
    const before = refused.get(group);
    if (save === null && held !== null && before?.kind === "final" && sameEdits(draft?.edits ?? {}, before.edits)) return { state: "refused", held };
    return held === null ? undefined : { state: "waiting", held };
  }

  function show(): void {
    const groups: Partial<Record<ChecklistGroupPath, GroupAutosave>> = {};
    const view = page?.view ?? null;
    if (page !== null && view?.editable === true) {
      const kept = page.commands.kept();
      for (const group of CHECKLIST_GROUP_PATHS) {
        const state = stateOf(group, view, kept);
        if (state !== undefined) groups[group] = state;
      }
    }
    const offline = CHECKLIST_GROUP_PATHS.filter((group) => groups[group]?.state === "network" || groups[group]?.state === "session");
    const next: Shown = { groups, offline };
    if (JSON.stringify(next) === JSON.stringify(shown)) return;
    shown = next;
    for (const listener of [...listeners]) listener();
  }

  function touch(group: ChecklistGroupPath): void {
    timings.set(group, changed(timingOf(group), now()));
  }

  function drafted(): void {
    if (page === null) return;
    for (const group of CHECKLIST_GROUP_PATHS) {
      const text = textOf(group);
      if (text === (texts.get(group) ?? "")) continue;
      texts.set(group, text);
      const written = page.commands.takeWritten(group);
      const before = refused.get(group);
      if (text === "" || (before && before.onVersion !== null && before.onVersion !== draftOf(group)?.version)) {
        refused.delete(group);
        againSent.delete(group);
      }
      if (text === "") timings.set(group, settled(timingOf(group)));
      // What the page wrote itself after an answer is no change by the person.
      else if (text !== written) touch(group);
    }
    show();
    look();
  }

  function focusEntered({ target }: FocusEvent): void {
    const space = codeFieldOf(target);
    if (space !== null) codesLeft.delete(space);
    show();
  }

  /**
   * The person left the field of a code: a long one that waited for this may go now (AS-D2). The browser also takes the
   * focus from a field that the page removes, hides or disables, that is out of sight or whose window is left, and a
   * dialog takes it when it opens by itself: that is no leaving.
   */
  function codeLeft(space: string, field: HTMLElement): void {
    if (!onScreen || !inSight() || !field.isConnected || field.matches(":disabled")) return;
    if (document.activeElement === field || document.activeElement?.closest("dialog")) return;
    const code = longCodeOf(draftOf("identification")?.edits[space]);
    if (code === null) return;
    codesLeft.set(space, code);
    touch("identification");
    show();
    look();
  }

  /** Focus that left a group: a value that waited for this may go now (AS-D5). */
  function focusLeft({ target, relatedTarget }: FocusEvent): void {
    const space = codeFieldOf(target);
    // A field that is being removed is still in the page during this event.
    if (space !== null) queueMicrotask(() => codeLeft(space, target as HTMLElement));
    for (const group of CHECKLIST_GROUP_PATHS) {
      const box = boxOf(group);
      if (!(target instanceof Node) || box?.contains(target) !== true) continue;
      if (relatedTarget instanceof Node && box.contains(relatedTarget)) continue;
      if (draftOf(group) !== null) touch(group);
    }
    show();
    look();
  }

  function sent(save: UnansweredSave, sender: SaveSender): void {
    if (sender === "person") return;
    sending = save.group;
    if (sender === "page") timings.set(save.group, started(timingOf(save.group), now()));
    show();
  }

  function ended(save: UnansweredSave, sender: SaveSender, end: CommandEnd): void {
    sending = null;
    const { group } = save;
    if (end.kind === "answered") savedNow(group);
    if (end.kind === "unanswered") hadKept = true;
    if (end.kind === "refused" && draftOf(group) !== null) {
      const next = refusedEdits(save, end.error, end.error.kind === "retry");
      const before = refused.get(group);
      const together = before ? { ...before.edits, ...next.edits } : next.edits;
      const stops = next.kind === "paths" && againSent.has(group);
      const joined = next.kind === "paths" ? { kind: stops ? ("group" as const) : next.kind, edits: together } : next;
      refused.set(group, { ...joined, onVersion: end.error.kind === "stale" ? (draftOf(group)?.version ?? 0) : null });
      if (joined.kind === "paths" && sender !== "person") {
        againSent.add(group);
        atOnce.add(group);
      }
    }
    noteSession(end);
    show();
  }

  /** What the server did not take is still held; what was saved is not. */
  function savedNow(group: ChecklistGroupPath): void {
    againSent.delete(group);
    const view = page?.commands.view() ?? null;
    if (view !== null) dropIfStored(group, view);
    const before = refused.get(group);
    if (before === undefined) return;
    const edits = draftOf(group)?.edits ?? {};
    const left = Object.fromEntries(Object.entries(before.edits).filter(([key, value]) => sameEdits({ [key]: value }, Object.hasOwn(edits, key) ? { [key]: edits[key] } : {})));
    if (before.kind !== "paths" || Object.keys(left).length === 0) refused.delete(group);
    else refused.set(group, { ...before, edits: left });
  }

  function noteSession(end: CommandEnd): void {
    if (isSessionEnd(end)) notSooner = now() + AUTOSAVE.signalGapMs;
  }

  const planned = (group: ChecklistGroupPath, view: ChecklistView, leaving: boolean): (() => Promise<CommandEnd>) | null => {
    const { save } = planOf(group, view, leaving);
    const commands = page?.commands;
    return save === null || !commands ? null : () => commands.send(save);
  };

  /**
   * Edits that say nothing else than the stored content are none; true when the group had only such. Not while a save of
   * the group has no answer: nobody knows then what is stored, and a value put back is an edit against it (SV-451).
   */
  function dropIfStored(group: ChecklistGroupPath, view: ChecklistView): boolean {
    if (page?.key == null || !isOnVersionOf(view, group) || page.commands.kept()?.group === group) return false;
    const { save, held } = planOf(group, view, true);
    if (save !== null || held !== null) return false;
    tabDrafts.clear(checklistDraftKey({ ...page.key, group }));
    return true;
  }

  /** Sends when nothing else runs; after the end the page looks again. */
  function start(send: () => Promise<CommandEnd>): void {
    void page?.commands.flow.runIfFree(send).then((end) => {
      if (end === null) return;
      noteSession(end);
      show();
      look();
    });
  }

  function arm(at: number): void {
    timer = setTimeout(look, Math.min(LONGEST_TIMER_MS, Math.max(0, Math.ceil(at - now()))));
  }

  /** The one place that decides what goes next by itself, or when to look again. */
  function look(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const view = page?.view ?? null;
    if (!live || page === null || view?.editable !== true || !maySend()) return;
    // A read has just said that nobody writes here: the page is not drawn with it yet.
    if (page.commands.view()?.editable !== true) return;
    // The end of a command, of the run and of the check each look again.
    if (run !== null || judging !== null || page.commands.flow.busy()) return;
    // The page is drawn again at the end of it.
    if (page.commands.besideSubmit()) return;
    if (notSooner > now()) return arm(notSooner);
    const { commands } = page;
    const kept = commands.kept();
    if (kept !== null) {
      hadKept = true;
      return lookAtKept(kept, commands);
    }
    // What is due stays due; the end of the hold looks again.
    if (holds.size > 0) return;
    signalAt = null;
    if (hadKept) {
      hadKept = false;
      for (const group of CHECKLIST_GROUP_PATHS) if (dueAt(timingOf(group)) !== null) atOnce.add(group);
    }
    lookAtGroups(view);
  }

  function lookAtKept(kept: UnansweredSave, commands: AutosaveCommands): void {
    const state = commands.retry();
    if (state !== null && state.serverErrors >= AUTOSAVE.serverErrors && judged !== `${kept.id}:${state.tries}`) {
      judged = `${kept.id}:${state.tries}`;
      judging = judge(kept, commands).finally(() => {
        judging = null;
        show();
        look();
      });
      return;
    }
    const byClock = state === null ? now() : nextTryAt(state, inSight());
    const bySignal = signalAt === null ? null : signalTryAt(state, signalAt);
    const times = [byClock, bySignal].filter((at) => at !== null);
    if (times.length === 0) return;
    // The first read of the page has just ended: a save found there waits as after a signal.
    const at = signalAt !== null && state?.tries === 0 ? (bySignal ?? now()) : Math.min(...times);
    if (at > now()) return arm(at);
    signalAt = null;
    start(commands.resend);
  }

  function lookAtGroups(view: ChecklistView): void {
    const due = CHECKLIST_GROUP_PATHS.map((group) => ({ group, at: atOnce.has(group) ? Number.NEGATIVE_INFINITY : dueAt(timingOf(group)) }))
      .filter((each): each is { group: ChecklistGroupPath; at: number } => each.at !== null)
      .sort((a, b) => a.at - b.at);
    for (const { group, at } of due) {
      if (at > now()) return arm(at);
      atOnce.delete(group);
      const send = planned(group, view, false);
      if (send !== null) return start(send);
      // The change of the draft looks again.
      if (dropIfStored(group, view)) return;
      // During a conflict the change stays due: it goes when the versions meet again.
      if (draftOf(group) === null || isOnVersionOf(view, group)) timings.set(group, settled(timingOf(group)));
    }
  }

  /** Three answers of 5xx to one body: the checklist says what became of it (AS-D7). */
  async function judge(kept: UnansweredSave, commands: AutosaveCommands): Promise<void> {
    const { group } = kept;
    const view = await commands.read();
    if (view === null || commands.kept()?.id !== kept.id) return;
    if (view.groups?.[group]?.version === kept.versions[group]) {
      commands.forgetKept(view);
      if (draftOf(group) !== null) refused.set(group, { kind: "final", edits: kept.sent.edits, onVersion: null });
    } else if (bodyIsStored(kept, view)) {
      commands.answeredBy(view);
      savedNow(group);
    } else commands.forgetKept(view);
  }

  async function untilFree(commands: AutosaveCommands): Promise<void> {
    while (judging !== null || commands.flow.busy() || commands.besideSubmit()) {
      if (judging !== null) await judging;
      else if (commands.besideSubmit()) await commands.submitEnded();
      else
        await new Promise<void>((resolve) => {
          const stop = commands.flow.onFree(() => {
            stop();
            resolve();
          });
        });
    }
  }

  /** One send of a run, planned when nothing else runs; null when there is nothing to send. */
  async function step(plan: (commands: AutosaveCommands) => (() => Promise<CommandEnd>) | null): Promise<CommandEnd | null> {
    for (;;) {
      if (page === null) return null;
      await untilFree(page.commands);
      const send = maySend() && isNewest() ? plan(page.commands) : null;
      if (send === null) return null;
      const end = await page.commands.flow.runIfFree(send);
      if (end === null) continue;
      noteSession(end);
      return end;
    }
  }

  /** The save without an answer first, then every group with something to send, one after the other (AS-D13). */
  async function round(): Promise<NoAnswer | null> {
    const noAnswer = (end: CommandEnd | null) => (end?.kind === "unanswered" ? (isSessionEnd(end) ? "session" : "network") : null);
    const resent = noAnswer(
      await step((commands) => (commands.view() !== null && commands.kept() !== null && (commands.retry()?.notBefore ?? 0) <= now() ? commands.resend : null)),
    );
    if (resent !== null) return resent;
    for (const group of CHECKLIST_GROUP_PATHS) {
      do {
        atOnce.delete(group);
        const failed = noAnswer(
          await step((commands) => {
            const view = commands.view();
            if (view?.editable !== true || commands.kept() !== null) return null;
            const send = planned(group, view, true);
            if (send === null) dropIfStored(group, view);
            return send;
          }),
        );
        if (failed !== null) return failed;
      } while (atOnce.has(group));
    }
    // The session is back and only the read that follows it is out: nothing asks for "Try again" any more.
    if (!maySend()) return page?.signedIn === true ? "network" : "session";
    return page?.commands.kept() ? "network" : null;
  }

  /** A leaving moment. During a run it asks for one more round, so what was typed since a group was planned goes too. */
  function leave(): Promise<NoAnswer | null> {
    onceMore = true;
    run ??= (async () => {
      let result: NoAnswer | null = null;
      while (onceMore && result === null) {
        onceMore = false;
        result = await round();
      }
      return result;
    })().finally(() => {
      run = null;
      onceMore = false;
      if (!live && page?.key && isNewest()) newestSaver.delete(page.key.checklistId);
      show();
      look();
    });
    return run;
  }

  /** A draft typed on an older version that says nothing else than the newer content is no conflict (AS-D12). */
  function dropSettledDrafts(view: ChecklistView, commands: AutosaveCommands): void {
    const kept = commands.kept();
    if (page?.key == null || kept?.cascade === true) return;
    for (const group of CHECKLIST_GROUP_PATHS) {
      const draft = draftOf(group);
      const now = view.groups?.[group];
      if (draft === null || kept?.group === group || draft.version >= (now?.version ?? 0)) continue;
      const { edits, dropped } = rebaseDraft(draft, group, now?.content, contextOf(view), page.key.userId);
      if (Object.keys(edits).length === 0 && dropped.length === 0) tabDrafts.clear(checklistDraftKey({ ...page.key, group }));
    }
  }

  function signal(): void {
    signalAt = now();
    look();
  }

  function sightChanged(): void {
    if (inSight()) signal();
    else void leave();
  }
  function networkBack(): void {
    // Out of sight nothing is tried; coming into sight is a signal of its own.
    if (inSight()) signal();
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    shown: () => shown,

    /** The page as it was drawn last. */
    update(next: PageNow): void {
      const before = page;
      page = { ...next, key: next.key ?? before?.key ?? null };
      if (live && next.view !== null && page.key) newestSaver.set(page.key.checklistId, self);
      page.commands.watch({ sent, ended });
      if (before?.signedIn === false && next.signedIn) notSooner = Number.NEGATIVE_INFINITY;
      if (readToAwait !== null && next.commands.readEnds > readToAwait) {
        readToAwait = null;
        signalAt = now();
      }
      if (next.view !== null && next.view !== before?.view) dropSettledDrafts(next.view, next.commands);
      if (before?.tab === "edit" && next.tab !== "edit") void leave();
      show();
      look();
    },

    /** The session is back after an outage: the page reads the checklist first. */
    sessionBack(): void {
      if (page !== null) readToAwait = page.commands.readEnds;
    },

    /** From the first paint of the page until it is taken away, before the browser moves the focus. */
    onScreen(): () => void {
      onScreen = true;
      return () => {
        onScreen = false;
      };
    },

    /** The page is on screen. Drafts found there count as typed now, and a save without an answer goes after the read. */
    open(): () => void {
      live = true;
      signalAt = now();
      texts.clear();
      for (const group of CHECKLIST_GROUP_PATHS) page?.commands.takeWritten(group);
      const stopDrafts = tabDrafts.subscribe(drafted);
      const stopFree = page?.commands.flow.onFree(look);
      document.addEventListener("visibilitychange", sightChanged);
      document.addEventListener("focusout", focusLeft);
      document.addEventListener("focusin", focusEntered);
      window.addEventListener("online", networkBack);
      drafted();
      return () => {
        live = false;
        stopDrafts();
        stopFree?.();
        document.removeEventListener("visibilitychange", sightChanged);
        document.removeEventListener("focusout", focusLeft);
        document.removeEventListener("focusin", focusEntered);
        window.removeEventListener("online", networkBack);
        if (timer !== null) clearTimeout(timer);
        timer = null;
        void leave();
      };
    },

    leaving(): void {
      void leave();
    },

    async sendReady(): ReturnType<Autosave["sendReady"]> {
      const reason = await leave();
      return reason === null ? { kind: "sent", view: page?.commands.view() ?? null } : { kind: "no-answer", reason };
    },

    hold(): () => void {
      const hold = {};
      holds.add(hold);
      return () => {
        if (holds.delete(hold)) look();
      };
    },
  };
}

type AutosaveInput = Pick<PageNow, "key" | "view" | "tab" | "commands">;

/**
 * Saves the checklist by itself (survey-checklist AS-D1 to AS-D13): a few seconds after a change, at once when the page
 * is left or goes out of sight, and again when a save had no answer. Only what needs nobody goes; the rest waits for the
 * Save button, and `groups` says why.
 */
export function useAutosave({ key, view, tab, commands }: AutosaveInput): Autosave {
  const userId = key?.userId ?? null;
  const [saver, setSaver] = useState(() => ({ userId, ...createSaver() }));
  // What one user's page still sends ends with their sign-in; the next user's page starts with nothing (AS-16).
  if (userId !== null && saver.userId !== userId) setSaver({ userId, ...createSaver() });
  const signedIn = useSession().status === "signed-in";
  const shown = useSyncExternalStore(saver.subscribe, saver.shown, () => NOTHING_SHOWN);

  // Before `update`, so that nothing starts between the return of the session and the read.
  useSessionReturn(saver.sessionBack);
  useEffect(() => saver.update({ key, view, tab, commands, signedIn }));
  useLayoutEffect(() => saver.onScreen(), [saver]);
  useEffect(() => saver.open(), [saver]);

  return useMemo(() => ({ ...shown, leaving: saver.leaving, sendReady: saver.sendReady, hold: saver.hold }), [shown, saver]);
}
