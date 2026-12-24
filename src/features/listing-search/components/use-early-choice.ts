import { type RefObject, useEffectEvent, useLayoutEffect, useRef } from "react";

/** The values of a form's selects, by their names. */
type Choices<Name extends string> = Record<Name, string>;

/**
 * Keeps a choice made on the server's HTML, before the page's scripts ran. In the commit that hydrates the form, before
 * anything can render it again with the rendered values, its selects are compared with `rendered`; when one differs,
 * `take` gets the values on the screen, once. A form put on the page by the browser never differs.
 *
 * Only for a form with `autoComplete="off"`: into any other the browser may restore old values on Back or a reload, which
 * would look like a choice, although the address says something else. In such a form nothing is taken.
 */
export function useEarlyChoice<Name extends string>(
  rendered: Choices<Name>,
  take: (chosen: Choices<Name>, form: HTMLFormElement) => void,
): RefObject<HTMLFormElement | null> {
  const form = useRef<HTMLFormElement>(null);
  const looked = useRef(false);
  const look = useEffectEvent(() => {
    if (looked.current || form.current === null) return;
    looked.current = true;
    if (form.current.getAttribute("autocomplete") !== "off") return;
    const chosen = { ...rendered };
    let differs = false;
    for (const name of Object.keys(rendered) as Name[]) {
      const select = form.current.elements.namedItem(name);
      if (!(select instanceof HTMLSelectElement) || select.value === rendered[name]) continue;
      chosen[name] = select.value;
      differs = true;
    }
    if (differs) take(chosen, form.current);
  });
  useLayoutEffect(() => look(), []);
  return form;
}
