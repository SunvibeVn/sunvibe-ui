// Public entry point for Client Components: what the workspace keeps in the memory of this tab (the drafts, the list's
// one-shot notice, the last list URL), the session coming back after an outage, the notice of a page that could not be
// read, the focus of a button that leaves the page, and what a form does after an outcome nobody knows. The root layout never imports this file: see session-sync.ts.
export { ReadFailureNotice } from "./components/read-failure-notice";
export {
  createTabMemory,
  type DraftKey,
  type DraftStore,
  lastListUrl,
  listFlash,
  readFormDraft,
  tabDrafts,
  useDraft,
  useDraftSessionSync,
  useFormDraft,
  writeFormDraft,
} from "./lib/drafts";
export type { ListFlashKind } from "./lib/list-flash";
export { useFocusHandover } from "./lib/use-focus-handover";
export { useSessionReturn } from "./lib/use-session-return";
export { type UnsureAnswer, useUnsureAnswer } from "./lib/use-unsure-answer";
