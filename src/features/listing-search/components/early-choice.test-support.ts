import { type ReactElement, act } from "react";
import { type Root, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { expect, onTestFinished, vi } from "vitest";

// A page part as a browser gets it: the server's HTML first, its hydration when the test says so. A choice made in
// between comes before the page's scripts, whatever the speed of the machine.

/** A choice as a browser makes it: the value, then `input`, then `change`. */
export function chooseAsBrowser(select: HTMLSelectElement, value: string): void {
  expect(select.disabled, "a browser takes a choice on an enabled select only").toBe(false);
  select.value = value;
  select.dispatchEvent(new Event("input", { bubbles: true }));
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

/** A text as a browser takes it: the value, then `input`. */
export function typeAsBrowser(field: HTMLInputElement, value: string): void {
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

/** The server's HTML of `node` on the page, with its hydration still to come. */
export function openServerHtml(node: () => ReactElement) {
  const container = document.createElement("div");
  container.innerHTML = renderToString(node());
  document.body.append(container);
  let root: Root | null = null;
  const close = async () => {
    vi.unstubAllGlobals();
    await act(async () => root?.unmount());
    root = null;
    container.remove();
  };
  onTestFinished(close);
  return {
    /** Hydrates the whole page and lets every effect run. */
    hydrate: async () => {
      await act(async () => {
        root = hydrateRoot(container, node());
      });
    },
    /** Starts the hydration and returns before any part of it has run. */
    startHydration: () => {
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
      root = hydrateRoot(container, node());
    },
    /** Takes the page away; the end of the test does it too. */
    close,
  };
}
