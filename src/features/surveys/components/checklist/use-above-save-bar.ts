"use client";

import { type FocusEvent, type MouseEvent, useRef } from "react";

const barOf = (group: HTMLElement) => group.querySelector<HTMLElement>("[data-save-bar]");

/**
 * Leaves room for `control` above the bar at the bottom of the screen: the scroll margin is the measured height, as the
 * status can take several lines. A bar that leaves none (large text on a small screen) scrolls with the page until the
 * next control (SV-422); that moves nothing else, as a sticky part keeps its place in the page. False where no bar sticks.
 */
function makeRoom(group: HTMLElement, control: HTMLElement): boolean {
  const bar = barOf(group);
  if (bar === null || bar.contains(control)) return false;
  bar.removeAttribute("data-in-flow");
  if (getComputedStyle(bar).position !== "sticky") return false;
  const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(document.documentElement);
  const taken = (Number.parseFloat(scrollPaddingTop) || 0) + (Number.parseFloat(scrollPaddingBottom) || 0);
  const covered = bar.offsetHeight + 8;
  const fits = window.innerHeight - taken - covered >= control.offsetHeight;
  bar.toggleAttribute("data-in-flow", !fits);
  group.style.setProperty("--save-bar", `${fits ? covered : 8}px`);
  return true;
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
    // After the tap, so that the bar never comes under the finger or goes from under it.
    onClick({ currentTarget: group }: MouseEvent<HTMLElement>) {
      const { activeElement } = document;
      if (activeElement instanceof HTMLElement && group.contains(activeElement)) makeRoom(group, activeElement);
    },
    onBlur({ currentTarget: group, target, relatedTarget }: FocusEvent<HTMLElement>) {
      kept.current = document.activeElement === target ? target : null;
      if (relatedTarget !== null && !group.contains(relatedTarget)) barOf(group)?.removeAttribute("data-in-flow");
    },
    onFocus(event: FocusEvent<HTMLElement>) {
      const back = kept.current === event.target;
      kept.current = null;
      // The browser alone is not enough (SV-089): for a textarea it scrolls to the caret and skips the scroll margin.
      if (!back && !tapping.current && makeRoom(event.currentTarget, event.target)) event.target.scrollIntoView({ block: "nearest" });
    },
  };
}
