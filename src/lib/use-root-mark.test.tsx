import { render } from "@testing-library/react";
import { Activity } from "react";
import { expect, it } from "vitest";

import { useRootMark } from "./use-root-mark";

const marked = () => document.documentElement.hasAttribute("data-test-mark");

function Part() {
  useRootMark("data-test-mark");
  return null;
}

it("the mark is on <html> only while the part is on screen, not while Next keeps its route hidden", () => {
  const at = (mode: "visible" | "hidden") => (
    <Activity mode={mode}>
      <Part />
    </Activity>
  );
  const { rerender, unmount } = render(at("visible"));
  expect(marked()).toBe(true);
  rerender(at("hidden"));
  expect(marked()).toBe(false);
  rerender(at("visible"));
  expect(marked()).toBe(true);
  unmount();
  expect(marked()).toBe(false);
});

it("a route that takes the place of another in one step keeps the mark", () => {
  const at = (shown: "a" | "b") =>
    ["a", "b"].map((route) => (
      <Activity key={route} mode={route === shown ? "visible" : "hidden"}>
        <Part />
      </Activity>
    ));
  const { rerender } = render(<>{at("a")}</>);
  rerender(<>{at("b")}</>);
  expect(marked()).toBe(true);
  rerender(<>{at("a")}</>);
  expect(marked()).toBe(true);
});
