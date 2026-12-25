"use client";

import { type ReactNode, useLayoutEffect, useRef } from "react";

/** Kept between the strip and what has the focus, for the focus ring. */
const GAP_PX = 8;

/**
 * The strip of the notices that stay in sight over a staff page: below the workspace bar, above the group navigation of a
 * checklist, under the menu drawer. While it shows something the page keeps the focus clear of it (globals.css, SV-422):
 * its height is known only once it is drawn, so its end is measured. A notice comes by itself: a field it would cover,
 * with the person still in it, is brought below it.
 */
export function StickyNotice({ className = "", children }: { className?: string; children: ReactNode }) {
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = strip.current;
    // jsdom has none, and lays nothing out.
    if (box === null || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const measure = () => {
      if (box.offsetHeight === 0) return root.style.removeProperty("--notice-end");
      root.style.setProperty("--notice-end", `${Number.parseFloat(getComputedStyle(box).top) + box.offsetHeight + GAP_PX}px`);
      const focused = document.activeElement;
      if (focused === null || focused === document.body || box.contains(focused)) return;
      const [over, under] = [box.getBoundingClientRect(), focused.getBoundingClientRect()];
      if (under.top < over.bottom && under.bottom > over.top) focused.scrollIntoView({ block: "nearest" });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--notice-end");
    };
  }, []);
  return (
    <div ref={strip} className={`sticky top-16 z-[35] space-y-2 empty:hidden md:top-20 ${className}`}>
      {children}
    </div>
  );
}
