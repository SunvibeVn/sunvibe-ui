"use client";

import { type ReactNode, useLayoutEffect, useRef } from "react";

/** Kept between the strip and what has the focus, for the focus ring. */
const GAP_PX = 8;

/**
 * A strip that grew over the field in use brings it back into sight. Only a field that was clear of the strip before:
 * one the person scrolled away stays where it is (survey-checklist AS-4). A dialog, the menu, the bar and parts that
 * stick themselves are not moved by scrolling the page.
 */
function uncoverFocus(strip: HTMLElement, endBefore: number): void {
  const focused = document.activeElement;
  if (focused === null || !strip.closest("main")?.contains(focused) || focused.closest("dialog, .sticky") !== null) return;
  const [over, under] = [strip.getBoundingClientRect(), focused.getBoundingClientRect()];
  if (under.top >= endBefore && under.top < over.bottom && under.bottom > over.top) focused.scrollIntoView({ block: "nearest" });
}

/**
 * The strip of the notices that stay in sight over a staff page: below the workspace bar, above the group navigation of a
 * checklist, under the menu drawer. While it shows something the page keeps the focus clear of it (globals.css, SV-422):
 * its height is known only once it is drawn, so its end is measured. Its own buttons lie above that end: their scroll
 * margin takes it back, or the page would scroll for them. A strip that would take more than half of the window scrolls
 * with the page.
 */
export function StickyNotice({ className = "", children }: { className?: string; children: ReactNode }) {
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = strip.current;
    // jsdom has none, and lays nothing out.
    if (box === null || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    /** Where the strip ended at the last look; 0 while it shows nothing or does not stick. */
    let endBefore = 0;
    const measure = () => {
      const height = box.offsetHeight;
      const top = Number.parseFloat(getComputedStyle(box).top) || 0;
      const end = top + height;
      const sticks = end + GAP_PX <= window.innerHeight / 2;
      box.style.position = sticks ? "" : "static";
      if (height === 0 || !sticks) {
        endBefore = 0;
        root.style.removeProperty("--notice-end");
        return;
      }
      root.style.setProperty("--notice-end", `${end + GAP_PX}px`);
      const before = endBefore;
      endBefore = end;
      if (end > before) uncoverFocus(box, before === 0 ? top : before);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      root.style.removeProperty("--notice-end");
    };
  }, []);
  return (
    <div
      ref={strip}
      data-notice-strip=""
      className={`sticky top-16 z-[35] space-y-2 empty:hidden md:top-20 [&_:is(a,button)]:scroll-mt-[calc(-1*var(--notice-end,0px))] [&_:is(a,button)]:scroll-mb-[var(--notice-end,0px)] ${className}`}
    >
      {children}
    </div>
  );
}
