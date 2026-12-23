import { render } from "@testing-library/react";

/**
 * Runs the effects of every commit already on screen, before a check that something did NOT happen, such as the focus
 * staying where it was. A change that `findBy` or `waitFor` waits for commits outside `act`: its text is on the page
 * before its `useEffect` runs, so such a check could pass too early, and `waitFor` would pass at once and prove nothing.
 * React runs all pending effects before it renders, whatever root it renders; this one is empty and off the page.
 *
 * To check that the focus DID move, use `await waitFor(() => expect(document.activeElement).toBe(...))`.
 */
export function runPendingEffects(): void {
  render(null, { container: document.createElement("div") }).unmount();
}
