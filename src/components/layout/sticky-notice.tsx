"use client";

import { type ReactNode, useLayoutEffect, useRef } from "react";

/** Kept between the strip and what has the focus, for the focus ring. */
const GAP_PX = 8;

/** Whether scrolling the page moves `element`: not in a dialog, nor in a part that sticks to the top or the bottom. */
function scrollsWithThePage(element: Element): boolean {
  for (let node: Element | null = element; node !== null; node = node.parentElement) {
    const { position, top, bottom } = getComputedStyle(node);
    if (node.tagName === "DIALOG" || (position === "sticky" && [top, bottom].some((edge) => !Number.isNaN(Number.parseFloat(edge))))) return false;
  }
  return true;
}

/**
 * A strip that grew over the field in use brings it back into sight. Only a field of the page that was clear of the
 * strip before: one the person scrolled away stays where it is (survey-checklist AS-4).
 */
function uncoverFocus(strip: HTMLElement, endBefore: number): void {
  const focused = document.activeElement;
  if (focused === null || !strip.closest("main")?.contains(focused) || !scrollsWithThePage(focused)) return;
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
    let heightBefore = 0;
    /** Where the strip ended at the last look; null while it shows nothing or does not stick. */
    let endBefore: number | null = null;
    const place = () => {
      box.style.position = "";
      const { position, top } = getComputedStyle(box);
      const start = Number.parseFloat(top) || 0;
      const end = start + box.offsetHeight;
      // The height of the page's own window: a phone's address bar comes and goes without changing it.
      const small = end + GAP_PX <= root.clientHeight / 2;
      if (!small) box.style.position = "static";
      // In a very low window the strip does not stick at all (globals.css).
      const sticks = small && position === "sticky" && box.offsetHeight > 0;
      if (sticks) root.style.setProperty("--notice-end", `${end + GAP_PX}px`);
      else root.style.removeProperty("--notice-end");
      const before = endBefore ?? start;
      endBefore = sticks ? end : null;
      return { sticks, before };
    };
    const resize = () => {
      const grew = box.offsetHeight > heightBefore;
      heightBefore = box.offsetHeight;
      const { sticks, before } = place();
      if (grew && sticks) uncoverFocus(box, before);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(box);
    // Another window is no notice: it moves nothing.
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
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
