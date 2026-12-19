"use client";

import { useEffect, useState, type RefObject } from "react";

const SCROLL_THRESHOLD = 12;

export function headerVisibilityAfterScroll({
  hidden, focused, height, y, delta,
}: { hidden: boolean; focused: boolean; height: number; y: number; delta: number }) {
  if (y <= height || focused || delta <= -SCROLL_THRESHOLD) return false;
  return hidden || delta >= SCROLL_THRESHOLD;
}

export function useHeaderVisibility(ref: RefObject<HTMLElement | null>) {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const header = ref.current;
    if (!header) return;

    let frame: number | undefined;
    let previousY = 0;
    let directionStart = 0;
    let direction = 0;

    function update() {
      frame = undefined;
      if (!header) return;
      const y = Math.max(0, window.scrollY);
      const nextDirection = Math.sign(y - previousY);
      if (nextDirection !== 0 && nextDirection !== direction) {
        directionStart = previousY;
        direction = nextDirection;
      }
      previousY = y;
      const delta = y - directionStart;
      const height = header.offsetHeight;
      const focusedInside = header.contains(document.activeElement);
      setHidden((current) => headerVisibilityAfterScroll({ hidden: current, focused: focusedInside, height, y, delta }));
      if (Math.abs(delta) >= SCROLL_THRESHOLD || y <= height || focusedInside) directionStart = y;
    }

    function onScroll() {
      frame ??= window.requestAnimationFrame(update);
    }

    let focusFrame: number | undefined;
    function onFocus(event: FocusEvent) {
      if (!(event.target instanceof HTMLElement) || !header) return;
      const target = event.target;
      if (header.contains(target)) {
        setHidden(false);
        directionStart = window.scrollY;
        return;
      }

      if (!target.matches(":focus-visible")) return;
      if (focusFrame !== undefined) window.cancelAnimationFrame(focusFrame);
      focusFrame = window.requestAnimationFrame(() => {
        focusFrame = undefined;
        if (target !== document.activeElement || !header) return;
        const top = target.getBoundingClientRect().top;
        const bottom = header.getBoundingClientRect().bottom;
        if (top >= 0 && top < bottom) {
          window.scrollBy({ top: top - header.offsetHeight - 2, behavior: "instant" });
        }
      });
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("focusin", onFocus);
    // A restored scroll position can precede hydration and send no new scroll event.
    frame = window.requestAnimationFrame(update);
    return () => {
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("focusin", onFocus);
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      if (focusFrame !== undefined) window.cancelAnimationFrame(focusFrame);
    };
  }, [ref]);

  return hidden;
}
