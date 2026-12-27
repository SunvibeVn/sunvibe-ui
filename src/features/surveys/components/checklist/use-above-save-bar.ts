"use client";

import { type FocusEvent, type FormEvent, type MouseEvent, useRef } from "react";

const overlap = (one: HTMLElement, other: HTMLElement) => {
  const [a, b] = [one.getBoundingClientRect(), other.getBoundingClientRect()];
  return a.top < b.bottom && b.top < a.bottom;
};
const barOf = (group: HTMLElement) => group.querySelector<HTMLElement>("[data-save-bar]");
/** What must be seen with `control`: a money field goes with the line under it (SV-269). */
const wholeOf = (control: HTMLElement) => control.closest<HTMLElement>("[data-seen-whole]") ?? control;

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
  const below = Math.ceil(wholeOf(control).getBoundingClientRect().bottom - control.getBoundingClientRect().bottom);
  const covered = bar.offsetHeight + 8 + below;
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
    onClick({ currentTarget: group, target }: MouseEvent<HTMLElement>) {
      const { activeElement } = document;
      const bar = barOf(group);
      // A tap on Save may leave the focus in the field: its result is shown where it was tapped (SV-193).
      if (bar === null || bar.contains(target as Node) || !(activeElement instanceof HTMLElement) || !group.contains(activeElement)) return;
      const inFlow = bar.hasAttribute("data-in-flow");
      makeRoom(group, activeElement);
      if (!inFlow || !overlap(bar, activeElement)) return;
      // The bar would come back over the control that was just tapped.
      bar.setAttribute("data-in-flow", "");
      group.style.setProperty("--save-bar", "8px");
    },
    // The line of a money field may be behind the bar after a tap, which moves nothing, or when it takes a second row:
    // typing brings it up, once the line of this key is drawn.
    onInput({ currentTarget: group, target }: FormEvent<HTMLElement>) {
      if (!(target instanceof HTMLElement) || wholeOf(target) === target) return;
      requestAnimationFrame(() => {
        const bar = barOf(group);
        if (bar === null || bar.hasAttribute("data-in-flow") || document.activeElement !== target) return;
        if (overlap(bar, wholeOf(target)) && makeRoom(group, target)) target.scrollIntoView({ block: "nearest" });
      });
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
