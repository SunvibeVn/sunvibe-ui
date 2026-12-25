/**
 * The `onReset` of a form with an `action` and controlled fields. When the action ends, whatever its result, React calls
 * `form.reset()`: a checkbox or a radio button then shows its first state again and a select its first option, while
 * React still holds the choice and the next press sends it. Without the reset the screen keeps showing what is sent.
 *
 * A form that takes its page's command lock (`useSurveyLock`, `useIntakeLock`) needs none: the page draws it again right
 * after the reset, which puts the choice back.
 */
export function keepFormValues(event: { preventDefault(): void }): void {
  event.preventDefault();
}
