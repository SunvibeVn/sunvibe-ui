/** Border colours by validity, one set or the other (an invalid control keeps its error border on hover and focus). */
const VALID_BORDER = "border-line-strong hover:border-ink-muted focus:border-focus";
const INVALID_BORDER = "border-error focus:border-error";

/**
 * The two-colour focus of every control (design-system-foundation spec 4.5): a 2px green outline next to the control
 * covers the inner half of a 4px white ring, so it reads on light surfaces and the white band on dark ones (the navy
 * filter bar, the brand surface). In forced colours the ring is dropped and the outline stays. The same indicator is
 * written for :focus-within, because a date or datetime-local input has a focus stop inside the control (Chromium's
 * calendar button) where the input matches :focus-within but not :focus; on every other control the two match together.
 */
const FOCUS =
  "focus:outline-2 focus:outline-offset-0 focus:outline-focus focus:ring-4 focus:ring-surface " +
  "focus-within:outline-2 focus-within:outline-offset-0 focus-within:outline-focus focus-within:ring-4 focus-within:ring-surface";

/**
 * Box styling shared by Input, Select and Textarea. Font size stays 16px on phones: iOS Safari zooms smaller inputs.
 * `readOnly` (Input and Textarea only: a select always matches `:read-only`) adds the read-only look behind its variant;
 * the disabled look, written later, wins over it on a control that is both.
 */
export function controlClass({
  invalid = false,
  compact = false,
  readOnly = false,
}: { invalid?: boolean; compact?: boolean; readOnly?: boolean } = {}) {
  return [
    "block w-full rounded-control border bg-surface text-ink placeholder:text-ink-subtle text-body sm:text-small",
    "transition-colors motion-reduce:transition-none",
    compact ? "px-3 py-2" : "px-4 py-3",
    invalid ? INVALID_BORDER : VALID_BORDER,
    FOCUS,
    readOnly ? "read-only:bg-surface-muted read-only:text-ink-muted" : "",
    "disabled:cursor-not-allowed disabled:bg-disabled-surface disabled:text-disabled-ink disabled:border-line",
  ]
    .filter(Boolean)
    .join(" ");
}
