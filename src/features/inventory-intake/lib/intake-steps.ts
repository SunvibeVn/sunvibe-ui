import type { IntakeBlock, PaperOwnerState } from "../types";

// Which steps of the intake page show for a block (property-create intake spec 6.1, D5-9): gate, selection, owner, owner
// check, target, availability, preview, result. The server decides every command again; this only keeps a screen from
// offering what would be refused. There is no "skip" anywhere: a closed gate leaves no step at all.

export type StepName =
  | "selection"
  | "owner"
  | "ownerCheck"
  /** The landlord's paper and its check, in place of the two owner steps (paper-owner spec 4.8). */
  | "landlord"
  /** On an open row of an account: the landlord signs on paper instead (BR-31). */
  | "paperOffer"
  | "target"
  | "availability"
  | "preview"
  | "case"
  | "result"
  | "restoration";

/** `act`: this viewer may use the step now; `read`: it shows with no command. */
export type StepMode = "act" | "read";

export type IntakeStep = { name: StepName; mode: StepMode };

/** Each selected space has a row of availability, and `PUT /availability` takes them all at once. */
function availabilityComplete(block: IntakeBlock): boolean {
  const selected = block.selection?.spaceIds ?? [];
  const rows = new Set((block.availability ?? []).map((row) => row.spaceId));
  return selected.length > 0 && selected.every((spaceId) => rows.has(spaceId));
}

const onPaper = (block: IntakeBlock): boolean => block.ownerPath === "PAPER";

/** Where the landlord's paper stands (paper-owner spec 5.3); the server leaves `ownerState` and `ownerCheck` alone there. */
export function paperState(block: Pick<IntakeBlock, "paperOwner">): PaperOwnerState {
  return block.paperOwner?.state ?? "NONE";
}

/** States with an acceptance that stands: the server refuses new evidence beside it. */
const HOLDS_EVIDENCE: ReadonlySet<PaperOwnerState> = new Set(["CHECKED", "RECHECK_REQUIRED"]);

/**
 * Whether the assignee may record what the paper says now; a usable result needs nothing new. The server says whether the
 * path and the evidence allow it (paper-owner spec 7.3), and that comes before every state (P8-D17); the gate and the
 * selection stand beside its word. A block without the word goes by its state, as before.
 */
export function takesEvidence(block: IntakeBlock): boolean {
  if (block.gate?.ready !== true || (block.status === "COMPLETED" && block.readiness?.state === "USABLE")) return false;
  if (typeof block.takesEvidence === "boolean") return block.takesEvidence && (block.selection?.spaceIds ?? []).length > 0;
  return onPaper(block) && !HOLDS_EVIDENCE.has(paperState(block));
}

/** How far a result that lost its owner's confirmation is from coming back (spec 4.11). */
export type RestorationView = "none" | "needs-confirmation" | "needs-check" | "ready";

/**
 * A completed intake reading `OWNER_NOT_CONFIRMED` comes back by a new confirmation, its owner check and a restoration.
 * Restoration checks the gate too, so a held lead resumes first and nothing is offered before that. On paper the evidence
 * takes the place of the confirmation (paper-owner spec 4.9).
 */
export function restorationView(block: IntakeBlock): RestorationView {
  if (block.status !== "COMPLETED" || block.gate?.ready !== true) return "none";
  if (!(block.readiness?.reasons ?? []).includes("OWNER_NOT_CONFIRMED")) return "none";
  if (onPaper(block)) {
    const state = paperState(block);
    // The server restores nothing while a manager has to look at the landlord's record, or before new evidence is checked.
    if (state === "CHECKED") return block.readiness?.reasons?.includes("OWNER_NOT_ELIGIBLE") || takesEvidence(block) ? "none" : "ready";
    return state === "CHECK_REQUIRED" ? "needs-check" : "needs-confirmation";
  }
  if (block.ownerState !== "CONFIRMED") return "needs-confirmation";
  return block.ownerCheck === "DONE" ? "ready" : "needs-check";
}

/** A result from an earlier row: it stays readable with its readiness, ended or not (spec 4.1, 4.11). */
function hasEarlierReadiness(block: IntakeBlock): boolean {
  const state = block.readiness?.state;
  return block.status !== "COMPLETED" && Boolean(block.earlierResult) && state !== undefined && state !== "NONE";
}

/** The steps of the block for a viewer, in order. Only the lead's assignee acts (spec 4.3). */
export function intakeSteps(block: IntakeBlock, viewer: { assignee: boolean }): IntakeStep[] {
  // Null is no paper path either: the result of an account whose home is gone keeps the account's steps (BR-31, spec PL-33).
  return onPaper(block) ? paperSteps(block, viewer) : accountSteps(block, viewer);
}

/** From the target on both paths are the same. */
function laterSteps(block: IntakeBlock, viewer: { assignee: boolean }): IntakeStep[] {
  const act = (name: StepName): IntakeStep => ({ name, mode: viewer.assignee ? "act" : "read" });
  const steps = [act("target")];
  if (block.target) {
    steps.push(act("availability"));
    // On paper, evidence that has to be recorded again carries no completion (PL-44).
    const carried = !onPaper(block) || !takesEvidence(block);
    if (viewer.assignee && carried && availabilityComplete(block)) steps.push(act("preview"));
  }
  return steps;
}

function paperSteps(block: IntakeBlock, viewer: { assignee: boolean }): IntakeStep[] {
  const act = (name: StepName): IntakeStep => ({ name, mode: viewer.assignee ? "act" : "read" });
  const read = (name: StepName): IntakeStep => ({ name, mode: "read" });
  const gateReady = block.gate?.ready === true;

  if (block.status === "COMPLETED") {
    const steps = [read("result"), gateReady ? act("landlord") : read("landlord")];
    return viewer.assignee && restorationView(block) === "ready" ? [...steps, act("restoration")] : steps;
  }
  const earlier = hasEarlierReadiness(block) ? [read("result")] : [];
  if (!gateReady) return earlier;
  if (!block.status) return [...earlier, act("selection")];

  const steps = [...earlier, act("selection"), act("landlord")];
  if (block.status === "CASE_OPEN") return [...steps, read("case")];
  if (block.status !== "OWNER_CONFIRMED" || paperState(block) !== "CHECKED") return steps;
  return [...steps, ...laterSteps(block, viewer)];
}

function accountSteps(block: IntakeBlock, viewer: { assignee: boolean }): IntakeStep[] {
  const act = (name: StepName): IntakeStep => ({ name, mode: viewer.assignee ? "act" : "read" });
  const read = (name: StepName): IntakeStep => ({ name, mode: "read" });

  if (block.status === "COMPLETED") {
    switch (restorationView(block)) {
      case "needs-confirmation":
        return [read("result"), act("owner")];
      case "needs-check":
        return [read("result"), read("ownerCheck")];
      case "ready":
        return viewer.assignee ? [read("result"), act("restoration")] : [read("result")];
      case "none":
        return [read("result")];
    }
  }
  const earlier = hasEarlierReadiness(block) ? [read("result")] : [];
  if (block.gate?.ready !== true) return earlier;
  if (!block.status) return [...earlier, act("selection")];
  const offer = viewer.assignee && takesEvidence(block) ? [act("paperOffer")] : [];
  if (block.status === "DRAFT" || block.status === "AWAITING_OWNER") return [...earlier, act("selection"), act("owner"), ...offer];

  const steps = [...earlier, act("selection"), read("owner"), read("ownerCheck"), ...offer];
  if (block.status === "CASE_OPEN") return [...steps, read("case")];
  if (block.ownerState !== "CONFIRMED" || block.ownerCheck !== "DONE") return steps;
  return [...steps, ...laterSteps(block, viewer)];
}

/**
 * The targets this intake may take: a property the block binds it to leaves only a link to that property (D5-12, spec
 * 4.8), so CREATE is not offered at all.
 */
export function targetModes(block: IntakeBlock): readonly ("CREATE" | "LINK")[] {
  return block.earlierResult?.propertyCode || block.forcedPropertyCode ? ["LINK"] : ["CREATE", "LINK"];
}
