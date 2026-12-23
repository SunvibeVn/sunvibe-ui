import { readChecklistDraft } from "./checklist-draft";

/**
 * True while any group draft of the checklist holds edits, or a save of it has no answer yet (`unanswered`,
 * survey-checklist AS-D7b): leaving the page or the tab asks first (spec 6.2).
 */
export function hasUnsavedChanges(drafts: readonly string[], unanswered = ""): boolean {
  if (unanswered !== "") return true;
  return drafts.some((text) => {
    const draft = readChecklistDraft(text);
    return draft !== null && Object.keys(draft.edits).length > 0;
  });
}
