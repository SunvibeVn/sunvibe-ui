import { act, render } from "@testing-library/react";
import { Activity, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StickyNotice } from "./sticky-notice";

// jsdom lays nothing out: the height of the strip and the place of the field are given here. What the browser does with
// the padding is not tested here.
const layout = { strip: 0, field: { top: 0, bottom: 0 } };
let resized: () => void = () => undefined;
class Observer {
  constructor(callback: () => void) {
    resized = callback;
  }
  observe() {}
  disconnect() {}
}
const scrolled = vi.fn();
const end = () => document.documentElement.style.getPropertyValue("--notice-end");
/** The strip is `height` px high from now on. */
const grow = (height: number) => {
  layout.strip = height;
  act(() => resized());
};
const page = (mode: "visible" | "hidden", notice: ReactNode = <p>No connection</p>) => (
  <Activity mode={mode}>
    <StickyNotice>
      {notice}
      <button type="button">Try again</button>
    </StickyNotice>
    <textarea aria-label="Note" />
  </Activity>
);

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", Observer);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(() => layout.strip);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function rect(this: Element) {
    const { top, bottom } = this.tagName === "TEXTAREA" ? layout.field : { top: 64, bottom: 64 + layout.strip };
    return { top, bottom } as DOMRect;
  });
  Element.prototype.scrollIntoView = scrolled;
  scrolled.mockClear();
  Object.assign(layout, { strip: 0, field: { top: 0, bottom: 0 } });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("StickyNotice (SV-422)", () => {
  it("stickyNotice_whileItShowsSomething_thePageKeepsItsHeightFree", () => {
    const { rerender, unmount } = render(page("visible"));
    // The strip sticks 64 px from the top on a phone.
    (document.querySelector(".sticky") as HTMLElement).style.top = "64px";
    grow(100);
    expect(end()).toBe("172px");
    grow(140);
    expect(end()).toBe("212px");
    grow(0);
    expect(end()).toBe("");
    grow(100);
    act(() => rerender(page("hidden")));
    expect(end()).toBe("");
    act(() => rerender(page("visible")));
    grow(100);
    unmount();
    expect(end()).toBe("");
  });

  it.each([
    ["under the strip", { top: 90, bottom: 130 }, 1],
    ["partly under it", { top: 150, bottom: 300 }, 1],
    ["below it", { top: 164, bottom: 200 }, 0],
    ["scrolled away above it", { top: -80, bottom: -20 }, 0],
  ])("stickyNotice_comesWhileAFieldHasTheFocus: %s", (_where, field, times) => {
    render(page("visible"));
    act(() => document.querySelector("textarea")?.focus());
    layout.field = field;
    grow(100);
    expect(scrolled).toHaveBeenCalledTimes(times);
    if (times === 1) {
      expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
      expect(scrolled.mock.contexts[0]).toBe(document.querySelector("textarea"));
    }
  });

  it("stickyNotice_itsOwnButtonOrNothingHasTheFocus_nothingMoves", () => {
    render(page("visible"));
    grow(100);
    act(() => document.querySelector("button")?.focus());
    grow(140);
    expect(scrolled).not.toHaveBeenCalled();
  });
});
