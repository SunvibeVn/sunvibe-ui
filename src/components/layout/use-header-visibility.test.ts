import { expect, it } from "vitest";

import { headerVisibilityAfterScroll } from "./use-header-visibility";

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
