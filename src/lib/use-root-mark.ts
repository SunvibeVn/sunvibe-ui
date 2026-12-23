"use client";

import { useLayoutEffect } from "react";

/**
 * Keeps the attribute `name` on `<html>` while the caller is on screen, for a style that only the root can carry
 * (globals.css: the scroll padding under a sticky part). Next keeps a route that was left in the page, hidden
 * (Activity): a `:has()` rule would still find it there, while an effect ends with it.
 */
export function useRootMark(name: `data-${string}`): void {
  useLayoutEffect(() => {
    document.documentElement.setAttribute(name, "");
    return () => document.documentElement.removeAttribute(name);
  }, [name]);
}
