// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { act, createElement } from "react";
import { expect, it, vi } from "vitest";

import { SiteHeader } from "./site-header";
import { headerVisibilityAfterScroll } from "./use-header-visibility";

it("useHeaderVisibility_hidesWhenMountedScrolled", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(64);
  vi.useFakeTimers();

  try {
    for (const { y, focused, hidden } of [
      { y: 300, focused: false, hidden: true },
      { y: 40, focused: false, hidden: false },
      { y: 300, focused: true, hidden: false },
    ]) {
      vi.stubGlobal("scrollY", y);
      const action = createElement("button", { autoFocus: focused, type: "button" }, "Header action");
      const view = render(createElement(SiteHeader, { actions: action }));
      try {
        if (focused) expect(document.activeElement).toBe(screen.getByRole("button", { name: "Header action" }));

        act(() => vi.advanceTimersToNextFrame());
        expect(screen.getByRole("banner").getAttribute("data-header-hidden"), `scrollY=${y}, focused=${focused}`).toBe(String(hidden));
      } finally {
        view.unmount();
      }
    }
  } finally {
    vi.useRealTimers();
    height.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("useHeaderVisibility_hidesAfterThreshold", () => {
  const state = { hidden: false, focused: false, height: 64, y: 128 };

  expect(headerVisibilityAfterScroll({ ...state, delta: 11 })).toBe(false);
  expect(headerVisibilityAfterScroll({ ...state, delta: 12, y: 64 })).toBe(false);
  expect(headerVisibilityAfterScroll({ ...state, delta: 12 })).toBe(true);
  expect(headerVisibilityAfterScroll({ ...state, delta: -11, hidden: true })).toBe(true);
  expect(headerVisibilityAfterScroll({ ...state, delta: -12, hidden: true })).toBe(false);
});

it("useHeaderVisibility_neverHiddenAtTopOrWithFocus", () => {
  const state = { hidden: true, focused: false, height: 64, y: 128, delta: 40 };

  expect(headerVisibilityAfterScroll({ ...state, y: 0 })).toBe(false);
  expect(headerVisibilityAfterScroll({ ...state, focused: true })).toBe(false);
});
