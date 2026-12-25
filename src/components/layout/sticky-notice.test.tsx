import { act, render } from "@testing-library/react";
import { Activity, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StickyNotice } from "./sticky-notice";

// jsdom lays nothing out: the height of the strip and the place of the field are given here. What the browser does with
// the padding is walked in e2e/workspace/survey-checklist.spec.ts.
const TOP = 64;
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
const windowHeight = (height: number) => void vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(height);
const strip = () => document.querySelector("[data-notice-strip]") as HTMLElement;
const field = () => document.querySelector("textarea") as HTMLElement;
/** The strip is `height` px high from now on, with the field in use at `at`. */
const grow = (height: number, at = layout.field) => {
  Object.assign(layout, { strip: height, field: at });
  act(() => resized());
};
const page = (mode: "visible" | "hidden", around: (field: ReactNode) => ReactNode = (inner) => inner) => (
  <Activity mode={mode}>
    <main>
      <StickyNotice>
        <button type="button">Try again</button>
      </StickyNotice>
      {around(<textarea aria-label="Note" />)}
    </main>
  </Activity>
);

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", Observer);
  windowHeight(844);
  // The classes of the page, as far as they count here.
  document.head.innerHTML = `<style>.sticky { position: sticky } .top-16 { top: ${TOP}px } .right-0 { right: 0 }</style>`;
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(() => layout.strip);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function rect(this: Element) {
    return (this.tagName === "TEXTAREA" ? layout.field : { top: TOP, bottom: TOP + layout.strip }) as DOMRect;
  });
  Element.prototype.scrollIntoView = scrolled;
  scrolled.mockClear();
  Object.assign(layout, { strip: 0, field: { top: 0, bottom: 0 } });
});
afterEach(() => {
  document.head.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("StickyNotice (SV-422)", () => {
  it("stickyNotice_whileItShowsSomething_thePageKeepsItsHeightFree", () => {
    const { rerender, unmount } = render(page("visible"));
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
    expect(end()).toBe("172px");
    unmount();
    expect(end()).toBe("");
  });

  it("stickyNotice_moreThanHalfOfTheWindow_scrollsWithThePage", () => {
    render(page("visible"));
    act(() => field().focus());
    grow(400, { top: 90, bottom: 130 });
    expect([strip().style.position, end(), scrolled.mock.calls.length]).toEqual(["static", "", 0]);
    // The window grows, the strip does not: its own size tells nothing.
    windowHeight(1200);
    act(() => void window.dispatchEvent(new Event("resize")));
    expect([strip().style.position, end()]).toEqual(["", "472px"]);
    // The strip lies over the field now, but no notice came: the page stays (AS-4).
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("stickyNotice_theWindowIsTooLowForAnythingToStick_thePageKeepsNothingFree", () => {
    render(page("visible"));
    // As globals.css does in a window at most 20rem high.
    document.head.innerHTML = "<style>.sticky { position: relative }</style>";
    act(() => field().focus());
    grow(100, { top: 90, bottom: 130 });
    expect([end(), scrolled.mock.calls.length]).toEqual(["", 0]);
  });

  it.each([
    ["under the strip", { top: 90, bottom: 130 }, 1],
    ["partly under it", { top: 150, bottom: 300 }, 1],
    ["below it", { top: 164, bottom: 200 }, 0],
    ["scrolled partly away before", { top: -100, bottom: 100 }, 0],
    ["scrolled away above it", { top: -80, bottom: -20 }, 0],
  ])("stickyNotice_comesWhileAFieldHasTheFocus: %s", (_where, at, times) => {
    render(page("visible"));
    act(() => field().focus());
    grow(100, at);
    expect(scrolled).toHaveBeenCalledTimes(times);
    if (times === 1) {
      expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
      expect(scrolled.mock.contexts[0]).toBe(field());
    }
  });

  it.each([
    ["grows over a field that was clear of it", 140, { top: 170, bottom: 210 }, 1],
    ["grows, the field scrolled partly under it before", 140, { top: 120, bottom: 320 }, 0],
    ["shrinks", 60, { top: 100, bottom: 140 }, 0],
    ["changes its width only", 100, { top: 100, bottom: 140 }, 0],
  ])("stickyNotice_onScreen_%s", (_change, height, at, times) => {
    render(page("visible"));
    act(() => field().focus());
    grow(100, { top: 300, bottom: 340 });
    grow(height, at);
    expect(scrolled).toHaveBeenCalledTimes(times);
  });

  it.each([
    ["a dialog", 0, (inner: ReactNode) => <dialog open>{inner}</dialog>],
    ["a part that sticks to the top", 0, (inner: ReactNode) => <nav className="sticky top-16">{inner}</nav>],
    // The last column of the lead table: up and down it goes with the page.
    ["a part that sticks to the side", 1, (inner: ReactNode) => <div className="sticky right-0">{inner}</div>],
  ])("stickyNotice_comesWhileTheFocusIsIn_%s", (_part, times, around) => {
    render(page("visible", around));
    act(() => field().focus());
    grow(100, { top: 90, bottom: 130 });
    expect(scrolled).toHaveBeenCalledTimes(times);
  });

  it("stickyNotice_theFocusIsOnItsOwnButtonOrBesideTheMainArea_nothingMoves", () => {
    render(
      <>
        <aside>
          <textarea aria-label="Menu" />
        </aside>
        {page("visible", () => null)}
      </>,
    );
    act(() => field().focus());
    grow(100, { top: 90, bottom: 130 });
    act(() => strip().querySelector("button")?.focus());
    grow(140);
    expect(scrolled).not.toHaveBeenCalled();
  });
});
