import { act, render, screen } from "@testing-library/react";
import { useEffect, useRef, useState } from "react";
import { describe, expect, it } from "vitest";

import { runPendingEffects } from "./pending-effects.test-support";

/** Shows a box when `opened` resolves; the box takes the focus in an effect. */
function LateBox({ opened }: { opened: Promise<void> }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => void opened.then(() => setOpen(true)), [opened]);
  useEffect(() => {
    if (open) box.current?.focus();
  }, [open]);
  return open ? <input ref={box} aria-label="Late" /> : null;
}

describe("runPendingEffects (SV-428)", () => {
  it("runPendingEffects_commitOutsideAct_effectHasRun: the box is on the page before its effect runs, and the helper runs that effect", async () => {
    let openIt: () => void = () => undefined;
    const opened = new Promise<void>((done) => (openIt = done));
    render(<LateBox opened={opened} />);
    await act(async () => undefined);

    // As `findBy` does: no act environment, and awake as soon as the page changes.
    const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    environment.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      const pageChanged = new Promise<void>((done) => new MutationObserver(() => done()).observe(document.body, { childList: true, subtree: true }));
      openIt();
      await pageChanged;
    } finally {
      environment.IS_REACT_ACT_ENVIRONMENT = true;
    }

    const box = screen.getByLabelText("Late");
    expect(document.activeElement).toBe(document.body);
    runPendingEffects();
    expect(document.activeElement).toBe(box);
  });
});
