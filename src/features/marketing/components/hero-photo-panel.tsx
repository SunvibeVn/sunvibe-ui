"use client";

import Image from "next/image";
import { useRef, useState, useSyncExternalStore, type CSSProperties, type TouchEvent } from "react";

export type HeroPhoto = { src: string; alt: string };

type HeroPhotoPanelProps = {
  photos: HeroPhoto[];
  /** The live region's text for each photo, e.g. "01 / 03", made on the server from the `Home` texts. */
  positions: string[];
  previousLabel: string;
  nextLabel: string;
};

type View = { index: number; previous: number | null; direction: 1 | -1; moves: number; animate: boolean };

/** A swipe moves one photo when the finger travels more than this (spec 2.1). */
const SWIPE_MIN_PX = 50;
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const subscribeNever = () => () => {};

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

function ChevronIcon({ direction }: { direction: "left" | "right" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="size-4 tablet:size-[22px] tablet:drop-shadow-[0_1px_2px_color-mix(in_srgb,var(--color-ink)_50%,transparent)]"
    >
      <path d={direction === "left" ? "m15 5-7 7 7 7" : "m9 5 7 7-7 7"} />
    </svg>
  );
}

/**
 * The hero's photo carousel (marketing-landing home V9-19 spec 2.1): the photo area and, once hydrated, the two buttons,
 * as two children of the hero's grid; a polite live region says the position. The first photo is rendered on the server;
 * another loads when it is first shown. No autoplay; a 420 ms slide-and-fade, none under reduced motion.
 */
export function HeroPhotoPanel({ photos, positions, previousLabel, nextLabel }: HeroPhotoPanelProps) {
  const hydrated = useSyncExternalStore(subscribeNever, () => true, () => false);
  const [view, setView] = useState<View>({ index: 0, previous: null, direction: 1, moves: 0, animate: false });
  const touchStartX = useRef<number | null>(null);

  function move(step: 1 | -1) {
    const animate = !window.matchMedia?.(REDUCED_MOTION).matches;
    setView((current) => ({
      index: (current.index + step + photos.length) % photos.length,
      previous: animate ? current.index : null,
      direction: step,
      moves: current.moves + 1,
      animate,
    }));
  }

  function onTouchStart(event: TouchEvent) {
    touchStartX.current = event.touches[0]?.clientX ?? null;
  }

  function onTouchEnd(event: TouchEvent) {
    const start = touchStartX.current;
    const end = event.changedTouches[0]?.clientX;
    touchStartX.current = null;
    if (start === null || end === undefined) return;
    const travel = end - start;
    if (Math.abs(travel) > SWIPE_MIN_PX) move(travel < 0 ? 1 : -1);
  }

  const active = photos[view.index];
  const outgoing = view.previous === null ? null : photos[view.previous];
  const enter = view.animate && view.moves > 0;

  return (
    <>
      <div
        data-hero-media
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        className="relative col-start-1 row-start-1 isolate h-[190px] overflow-hidden bg-surface-muted max-[350px]:h-[170px] [@media(max-width:350px)_and_(max-height:650px)]:h-[130px] tablet:h-auto tablet:min-h-[340px]"
      >
        {outgoing && (
          <Image
            key={`out-${view.moves}`}
            src={outgoing.src}
            alt=""
            aria-hidden="true"
            fill
            sizes="(min-width: 760px) 58vw, 100vw"
            className="pointer-events-none z-0 object-cover object-[center_51%]"
          />
        )}
        <Image
          key={`in-${view.moves}`}
          src={active.src}
          alt={active.alt}
          fill
          priority={view.moves === 0}
          sizes="(min-width: 760px) 58vw, 100vw"
          onAnimationEnd={() => setView((current) => ({ ...current, previous: null }))}
          style={enter ? ({ "--hero-photo-from": `${view.direction * 8}%` } as CSSProperties) : undefined}
          className={`z-[1] object-cover object-[center_51%] ${enter ? "hero-photo-enter" : ""}`}
        />
      </div>
      <div className="col-start-1 row-start-2 mt-1 mr-[calc(var(--layout-gutter)-10px)] flex items-center self-start justify-self-end z-[1] tablet:pointer-events-none tablet:row-start-1 tablet:m-0 tablet:justify-between tablet:self-center tablet:justify-self-stretch tablet:px-[clamp(18px,2vw,32px)]">
        <span aria-live="polite" className="sr-only">
          {positions[view.index]}
        </span>
        {hydrated && (
          <>
            <button
              type="button"
              aria-label={previousLabel}
              onClick={() => move(-1)}
              className={`grid size-11 place-items-center rounded-xs text-ink hover:bg-surface-muted ${FOCUS} tablet:pointer-events-auto tablet:rounded-none tablet:text-ink-inverse tablet:opacity-50 tablet:transition-opacity tablet:duration-[180ms] tablet:hover:bg-transparent tablet:hover:opacity-100 tablet:focus-visible:opacity-100 tablet:focus-visible:outline-focus-inverse motion-reduce:transition-none [@media(hover:none)]:tablet:opacity-85`}
            >
              <ChevronIcon direction="left" />
            </button>
            <button
              type="button"
              aria-label={nextLabel}
              onClick={() => move(1)}
              className={`grid size-11 place-items-center rounded-xs text-ink hover:bg-surface-muted ${FOCUS} tablet:pointer-events-auto tablet:rounded-none tablet:text-ink-inverse tablet:opacity-50 tablet:transition-opacity tablet:duration-[180ms] tablet:hover:bg-transparent tablet:hover:opacity-100 tablet:focus-visible:opacity-100 tablet:focus-visible:outline-focus-inverse motion-reduce:transition-none [@media(hover:none)]:tablet:opacity-85`}
            >
              <ChevronIcon direction="right" />
            </button>
          </>
        )}
      </div>
    </>
  );
}
