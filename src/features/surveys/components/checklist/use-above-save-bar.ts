"use client";

import { type FocusEvent, useRef } from "react";

/**
 * While the bar is at the bottom of the screen, whatever takes the focus is brought above it (SV-089). The browser alone
 * is not enough: for a textarea it scrolls to the caret and skips the field's scroll margin, and the status can take
 * several lines, so the margin is the measured height. A bar that leaves no room for the control (large text on a small
 * screen) scrolls with the page meanwhile (SV-422); that moves nothing, as a sticky part keeps its place in the page.
 */
function showAboveSaveBar({ currentTarget: group, target }: FocusEvent<HTMLElement>): void {
  const bar = group.querySelector<HTMLElement>("[data-save-bar]");
  if (bar === null || bar.contains(target)) return;
  bar.removeAttribute("data-in-flow");
  if (getComputedStyle(bar).position !== "sticky") return;
  const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(document.documentElement);
  const taken = (Number.parseFloat(scrollPaddingTop) || 0) + (Number.parseFloat(scrollPaddingBottom) || 0);
  const covered = bar.offsetHeight + 8;
  const fits = window.innerHeight - taken - covered >= target.offsetHeight;
  bar.toggleAttribute("data-in-flow", !fits);
  group.style.setProperty("--save-bar", `${fits ? covered : 8}px`);
  target.scrollIntoView({ block: "nearest" });
}

/** The handlers of a group's section that keep the focus out from under its bar, without moving the page on a tap. */
export function useAboveSaveBar() {
  /** Set while the browser answers a mousedown: a focus given meanwhile comes from a tap or a click. */
  const tapping = useRef(false);
  /** The control that kept the focus while the window lost it: getting it back is no move of the user. */
  const kept = useRef<EventTarget | null>(null);
  return {
    // The browser gives a tapped control the focus right after mousedown: the page must not move before the click.
    onMouseDownCapture() {
      tapping.current = true;
      setTimeout(() => (tapping.current = false));
    },
    onBlur({ target }: FocusEvent<HTMLElement>) {
      kept.current = document.activeElement === target ? target : null;
    },
    onFocus(event: FocusEvent<HTMLElement>) {
      const back = kept.current === event.target;
      kept.current = null;
      if (!back && !tapping.current) showAboveSaveBar(event);
    },
  };
}
