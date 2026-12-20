import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HeroPhotoPanel } from "./hero-photo-panel";

// The hero carousel (marketing-landing home V9-19 spec 2.1, AC-B2): buttons move one photo, a polite live region says the
// position, a swipe over 50 px moves, no autoplay, no motion under reduced motion.
const PHOTOS = [
  { src: "/images/home/hero-1.jpg", alt: "Ảnh một" },
  { src: "/images/home/hero-2.jpg", alt: "Ảnh hai" },
  { src: "/images/home/hero-3.jpg", alt: "Ảnh ba" },
];
const POSITIONS = ["01 / 03", "02 / 03", "03 / 03"];

function renderPanel() {
  return render(
    <div>
      <HeroPhotoPanel photos={PHOTOS} positions={POSITIONS} previousLabel="Ảnh trước" nextLabel="Ảnh sau" />
    </div>,
  );
}

const shownAlt = () => screen.getByRole("img").getAttribute("alt");
const liveRegion = () => {
  const region = document.querySelector('[aria-live="polite"]');
  if (!region) throw new Error("no live region");
  return region;
};
const media = () => {
  const area = screen.getByRole("img").closest("[data-hero-media]");
  if (!area) throw new Error("no photo area");
  return area;
};
const swipe = (from: number, to: number) => {
  fireEvent.touchStart(media(), { touches: [{ clientX: from, clientY: 100 }] });
  fireEvent.touchEnd(media(), { changedTouches: [{ clientX: to, clientY: 100 }] });
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("HeroPhotoPanel", () => {
  it("heroPhotoPanel_nextAndPreviousMoveOnePhoto", () => {
    renderPanel();
    expect(shownAlt()).toBe("Ảnh một");

    fireEvent.click(screen.getByRole("button", { name: "Ảnh sau" }));
    expect(shownAlt()).toBe("Ảnh hai");
    fireEvent.click(screen.getByRole("button", { name: "Ảnh trước" }));
    expect(shownAlt()).toBe("Ảnh một");
    fireEvent.click(screen.getByRole("button", { name: "Ảnh trước" }));
    expect(shownAlt()).toBe("Ảnh ba");
  });

  it("heroPhotoPanel_liveRegionSaysPosition", () => {
    renderPanel();
    expect(liveRegion().textContent).toBe("01 / 03");

    fireEvent.click(screen.getByRole("button", { name: "Ảnh sau" }));
    expect(liveRegion().textContent).toBe("02 / 03");
    fireEvent.click(screen.getByRole("button", { name: "Ảnh sau" }));
    expect(liveRegion().textContent).toBe("03 / 03");
  });

  it("heroPhotoPanel_swipeOver50pxMoves", () => {
    renderPanel();

    swipe(200, 140);
    expect(shownAlt()).toBe("Ảnh hai");
    swipe(100, 160);
    expect(shownAlt()).toBe("Ảnh một");
  });

  it("heroPhotoPanel_swipeUnder50pxStays", () => {
    renderPanel();

    swipe(200, 151);
    expect(shownAlt()).toBe("Ảnh một");
    swipe(100, 150);
    expect(shownAlt()).toBe("Ảnh một");
  });

  it("heroPhotoPanel_reducedMotionNoAnimation", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query }));
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Ảnh sau" }));
    expect(shownAlt()).toBe("Ảnh hai");
    expect(screen.getByRole("img").classList.contains("hero-photo-enter")).toBe(false);
    expect(document.querySelectorAll("img")).toHaveLength(1);

    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query }));
    fireEvent.click(screen.getByRole("button", { name: "Ảnh sau" }));
    expect(screen.getByRole("img").classList.contains("hero-photo-enter")).toBe(true);
  });

  it("heroPhotoPanel_altTextFollowsPhoto", () => {
    renderPanel();

    for (const alt of ["Ảnh hai", "Ảnh ba", "Ảnh một"]) {
      fireEvent.click(screen.getByRole("button", { name: "Ảnh sau" }));
      expect(shownAlt()).toBe(alt);
      // The outgoing photo, kept under the incoming one during the move, is hidden from assistive technology.
      for (const image of document.querySelectorAll("img")) {
        if (image.getAttribute("alt") !== alt) expect(image.getAttribute("aria-hidden")).toBe("true");
      }
    }
  });

  it("heroPhotoPanel_noAutoplay", () => {
    vi.useFakeTimers();
    renderPanel();

    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(liveRegion().textContent).toBe("01 / 03");
    expect(shownAlt()).toBe("Ảnh một");
  });

  // R-6 of the impact assessment, measured at the Task B7 review [DEL-11]: a white chevron at 50 % opacity on the photo
  // fell under 3:1 and a white-only focus outline was not visible on the bright window. From 760 px each button is an
  // opaque white chevron on a translucent ink disc, and its focus is the two-colour pair (ink band, white band).
  it("heroPhotoPanel_buttonsReadableOnPhoto", () => {
    renderPanel();

    for (const name of ["Ảnh trước", "Ảnh sau"]) {
      const classes = [...screen.getByRole("button", { name }).classList];
      expect(classes).toEqual(
        expect.arrayContaining([
          "tablet:rounded-full",
          "tablet:bg-ink/55",
          "tablet:text-ink-inverse",
          "tablet:focus-visible:outline-focus-inverse",
          "tablet:focus-visible:ring-4",
          "tablet:focus-visible:ring-focus",
        ]),
      );
      expect(classes.filter((token) => /opacity-(50|85)$/.test(token))).toEqual([]);
    }
  });
});
