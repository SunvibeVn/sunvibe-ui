import { describe, expect, it, vi } from "vitest";

import type { ChecklistGroupPath } from "../../types";
import type { ChecklistUiError } from "../checklist-ui-error";
import { type Command, type CommandEnd, createCommandFlow } from "./command-flow";

const ANSWERED: CommandEnd = { kind: "answered" };
const refused = (kind: ChecklistUiError["kind"], group: ChecklistGroupPath | null = null): CommandEnd => ({ kind: "refused", error: { kind }, group });
const NO_ANSWER: CommandEnd = { kind: "unanswered", error: { kind: "retry" } };
/** Lets everything that can go on without an answer go on. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** A flow whose steps are noted in `log`; `state` is what the page would answer. */
function setUp(resends: CommandEnd[] = []) {
  const log: string[] = [];
  const state = { kept: false, waiting429: false, sameUser: true };
  const resend = vi.fn(async () => {
    log.push("resend");
    const end = resends.shift() ?? ANSWERED;
    if (end.kind !== "unanswered") state.kept = false;
    return end;
  });
  const flow = createCommandFlow({
    kept: () => state.kept,
    waitingFor429: () => state.waiting429,
    sameUser: () => state.sameUser,
    resend,
  });
  /** A command that ends when `answer` is called; its value is its name, or why it was given up. */
  const command = (name: string, group: ChecklistGroupPath | null = null) => {
    let answer: (end?: CommandEnd) => void = () => undefined;
    const command: Command<string> = {
      group,
      run: () => {
        log.push(name);
        return new Promise((resolve) => (answer = (end = ANSWERED) => resolve({ value: name, end })));
      },
      giveUp: (error) => `${name} given up: ${error.kind}`,
    };
    return { result: flow.run(command), answer: (end?: CommandEnd) => answer(end) };
  };
  return { flow, log, state, resend, command };
}

describe("one command of the page at a time (survey-checklist AS-D3)", () => {
  it("commands_twoGiven_runOneAfterTheOther", async () => {
    const { log, command, flow } = setUp();
    const first = command("save G3", "dimensions");
    const second = command("submit");
    await settle();
    expect(log).toEqual(["save G3"]);
    expect(flow.busy()).toBe(true);

    first.answer();
    expect(await first.result).toBe("save G3");
    await settle();
    expect(log).toEqual(["save G3", "submit"]);
    second.answer();
    expect(await second.result).toBe("submit");
    expect(flow.busy()).toBe(false);
  });

  it("command_afterForbidden_isGivenUp", async () => {
    const { log, command } = setUp();
    const first = command("save G3", "dimensions");
    const second = command("save G4", "condition");
    first.answer(refused("forbidden", "dimensions"));
    expect(await second.result).toBe("save G4 given up: forbidden");
    expect(log).toEqual(["save G3"]);
  });

  it.each(["not-found", "read-only", "takeover-required"] as const)("command_afterNotFoundReadOnlyOrTakeover_isGivenUp: %s", async (kind) => {
    const { log, command } = setUp();
    const first = command("save G3", "dimensions");
    const second = command("submit");
    first.answer(refused(kind, "dimensions"));
    expect(await second.result).toBe(`submit given up: ${kind}`);
    expect(log).toEqual(["save G3"]);
  });

  it("save_afterAConflictOfItsGroup_isGivenUp_ofAnotherGroup_runs", async () => {
    const { log, command } = setUp();
    const first = command("save G3", "dimensions");
    const same = command("save G3 again", "dimensions");
    first.answer(refused("stale", "dimensions"));
    expect(await same.result).toBe("save G3 again given up: stale");

    const third = command("save G3", "dimensions");
    const other = command("save G4", "condition");
    third.answer(refused("stale", "dimensions"));
    await settle();
    other.answer();
    expect(await other.result).toBe("save G4");
    expect(log).toEqual(["save G3", "save G3", "save G4"]);
  });

  it("command_afterNoAnswer_isGivenUpWithoutATry", async () => {
    const { log, command, state, resend } = setUp();
    const first = command("save G3", "dimensions");
    const second = command("save G4", "condition");
    state.kept = true;
    first.answer(NO_ANSWER);
    expect(await second.result).toBe("save G4 given up: retry");
    expect(log).toEqual(["save G3"]);
    expect(resend).not.toHaveBeenCalled();
  });

  it("command_saveKept_triesItFirst_thenRuns", async () => {
    const { log, command, state } = setUp([ANSWERED]);
    state.kept = true;
    const save = command("save G4", "condition");
    await settle();
    expect(log).toEqual(["resend", "save G4"]);
    save.answer();
    expect(await save.result).toBe("save G4");
  });

  it("command_keptSaveConflicts_onlyASaveOfItsGroupIsGivenUp", async () => {
    const conflict = refused("stale", "dimensions");
    const { log, command, state } = setUp([conflict, conflict]);
    state.kept = true;
    expect(await command("save G3", "dimensions").result).toBe("save G3 given up: stale");
    state.kept = true;
    const other = command("save G4", "condition");
    await settle();
    other.answer();
    expect(await other.result).toBe("save G4");
    expect(log).toEqual(["resend", "resend", "save G4"]);
  });

  it("command_saveKept_noAnswerAgain_isGivenUp", async () => {
    const { log, command, state } = setUp([NO_ANSWER]);
    state.kept = true;
    expect(await command("submit").result).toBe("submit given up: retry");
    expect(log).toEqual(["resend"]);
  });

  it("command_duringANamed429_isGivenUpWithoutATry", async () => {
    const { log, command, state } = setUp();
    Object.assign(state, { kept: true, waiting429: true });
    expect(await command("submit").result).toBe("submit given up: retry");
    expect(log).toEqual([]);
  });

  it("commands_givenUp_allBehindToo", async () => {
    const { log, command } = setUp();
    const first = command("save G3", "dimensions");
    const behind = [command("save G4", "condition"), command("save G5", "safety"), command("submit")];
    first.answer(NO_ANSWER);
    expect(await Promise.all(behind.map((each) => each.result))).toEqual([
      "save G4 given up: retry",
      "save G5 given up: retry",
      "submit given up: retry",
    ]);
    expect(log).toEqual(["save G3"]);
  });
});

describe("what the page sends by itself (survey-checklist AS-D3)", () => {
  it("runIfFree_whileBusy_isNotSent", async () => {
    const { command, flow } = setUp();
    const save = command("save G3", "dimensions");
    const send = vi.fn(async () => ANSWERED);
    expect(await flow.runIfFree(send)).toBeNull();
    expect(send).not.toHaveBeenCalled();
    save.answer();
    await save.result;
    expect(await flow.runIfFree(send)).toEqual(ANSWERED);
  });

  it("runIfFree_theKeptSave_isSentOnce_andACommandWaits", async () => {
    const { command, flow, log, state, resend } = setUp();
    state.kept = true;
    let answer: (end: CommandEnd) => void = () => undefined;
    const sent = flow.runIfFree(() => {
      log.push("kept save");
      return new Promise((resolve) => (answer = resolve));
    });
    const save = command("save G4", "condition");
    await settle();
    expect(log).toEqual(["kept save"]);
    state.kept = false;
    answer(ANSWERED);
    expect(await sent).toEqual(ANSWERED);
    await settle();
    expect(log).toEqual(["kept save", "save G4"]);
    save.answer();
    await save.result;
    expect(resend).not.toHaveBeenCalled();
  });

  it("command_thatThrows_freesTheFlow", async () => {
    const { command, flow } = setUp();
    const failing = flow.run({ group: null, run: () => Promise.reject(new Error("broken")), giveUp: () => "given up" });
    const next = command("save G4", "condition");
    await expect(failing).rejects.toThrow("broken");
    await settle();
    next.answer();
    expect(await next.result).toBe("save G4");
    await expect(flow.runIfFree(() => Promise.reject(new Error("broken too")))).rejects.toThrow("broken too");
    expect(flow.busy()).toBe(false);
  });

  it("onFree_afterTheLast_isTold", async () => {
    const { command, flow } = setUp();
    const free = vi.fn();
    const forget = flow.onFree(free);
    const first = command("save G3", "dimensions");
    const second = command("save G4", "condition");
    first.answer();
    await first.result;
    await settle();
    expect(free).not.toHaveBeenCalled();
    second.answer();
    await second.result;
    expect(free).toHaveBeenCalledTimes(1);

    forget();
    await flow.runIfFree(async () => ANSWERED);
    expect(free).toHaveBeenCalledTimes(1);
  });

  it("anotherUser_commandResendAndSend_startNothing", async () => {
    const { command, flow, log, state } = setUp();
    const first = command("save G3", "dimensions");
    const behind = command("submit");
    state.sameUser = false;
    first.answer();
    expect(await behind.result).toBe("submit given up: unavailable");

    state.kept = true;
    expect(await command("save G4", "condition").result).toBe("save G4 given up: unavailable");
    const send = vi.fn(async () => ANSWERED);
    expect(await flow.runIfFree(send)).toEqual({ kind: "unanswered", error: { kind: "unavailable" } });
    expect(send).not.toHaveBeenCalled();
    expect(log).toEqual(["save G3"]);
  });

  it("anotherUser_duringTheResend_theCommandDoesNotRun", async () => {
    const { flow, log, state, resend } = setUp();
    state.kept = true;
    resend.mockImplementationOnce(async () => {
      log.push("resend");
      state.sameUser = false;
      return ANSWERED;
    });
    const run = vi.fn();
    expect(await flow.run({ group: null, run, giveUp: (error) => error.kind })).toBe("unavailable");
    expect(run).not.toHaveBeenCalled();
    expect(log).toEqual(["resend"]);
  });
});
