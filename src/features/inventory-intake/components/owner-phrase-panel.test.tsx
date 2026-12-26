import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { inWorkspace, press } from "./intake-page.test-support";
import { OwnerPhrasePanel } from "./owner-phrase-panel";

describe("OwnerPhrasePanel", () => {
  it("ownerPhrasePanel_shown_takesFocusAndSaysHowToReadIt", async () => {
    const onDone = vi.fn();
    render(inWorkspace(<OwnerPhrasePanel value={{ kind: "shown", phrase: "RIVER-42", expiresAt: "2026-12-27T03:00:00Z" }} onDone={onDone} />));

    const panel = screen.getByRole("status");
    expect(document.activeElement).toBe(panel);
    for (const text of [
      "Read this phrase to the person who answers",
      "RIVER-42",
      "Please enter this code yourself on your 43space account page. Don't give it to anyone, including the Sale. If you have no account or can't find where to enter it, tell me.",
      "Say this in Vietnamese, from the script managers hold. Never ask for anything back.",
    ]) {
      expect(panel.textContent).toContain(text);
    }
    await press("I've read it out");
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
