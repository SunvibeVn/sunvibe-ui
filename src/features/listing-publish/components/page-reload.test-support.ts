import { render } from "@testing-library/react";
import { createElement, type ReactNode, useEffect, useState } from "react";
import { vi } from "vitest";

/**
 * A section of the listing page inside a page that owns its re-read counter, as the listing page does, to time a
 * command's answer against a re-read the section did not ask for (SV-471 item 2). `onListingChanged` moves the counter.
 */
export function renderInPage(section: (refresh: number, onListingChanged: () => void) => ReactNode) {
  const onListingChanged = vi.fn<() => void>();
  let readAgain: () => void = () => undefined;

  function Page() {
    const [refresh, setRefresh] = useState(0);
    useEffect(() => {
      readAgain = () => setRefresh((count) => count + 1);
    }, []);
    const changed = () => {
      onListingChanged();
      readAgain();
    };
    return createElement("div", { "data-refresh": refresh }, section(refresh, changed));
  }

  const { container } = render(createElement(Page));

  /**
   * The page reads again for a reason of its own, and `answer` runs right after that draw, before its passive effects
   * (useEffect) ran. The caller ends with `vi.unstubAllGlobals()`.
   */
  const answerAsAReloadIsDrawn = (answer: () => void) => {
    // Outside `act` React runs its passive effects in a later task, as in a browser; the observer runs before that task.
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
    const observer = new MutationObserver(() => {
      observer.disconnect();
      answer();
    });
    observer.observe(container.firstElementChild as Element, { attributes: true });
    readAgain();
  };

  return { onListingChanged, answerAsAReloadIsDrawn };
}
