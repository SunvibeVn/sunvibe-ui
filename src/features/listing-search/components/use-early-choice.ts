import { type RefObject, useEffectEvent, useLayoutEffect, useRef } from "react";

/** The values of a form's fields, by their names: one text, or the checked values of a group of checkboxes. */
type Value = string | readonly string[];
type Values = Record<string, Value>;
type Chosen<Rendered extends Values> = { [Name in keyof Rendered]: Rendered[Name] extends string ? string : string[] };

/** The same text, or the same checked values in any order. */
const same = (one: Value, other: Value) =>
  one === other || (one.length === other.length && typeof one !== "string" && one.every((value) => other.includes(value)));

/**
 * Keeps a choice made on the server's HTML, before the page's scripts ran. In the commit that hydrates the form, before
 * anything can render it again with the rendered values, its fields are compared with `rendered`; when one differs,
 * `take` gets the values on the screen, once. A form put on the page by the browser never differs.
 *
 * Only for a form with `autoComplete="off"`: into any other the browser may restore old values on Back or a reload, which
 * would look like a choice, although the address says something else. In such a form nothing is taken.
 */
export function useEarlyChoice<Rendered extends Values>(
  rendered: Rendered,
  take: (chosen: Chosen<Rendered>, form: HTMLFormElement) => void,
): RefObject<HTMLFormElement | null> {
  const form = useRef<HTMLFormElement>(null);
  const looked = useRef(false);
  const look = useEffectEvent(() => {
    if (looked.current || form.current === null) return;
    looked.current = true;
    if (form.current.getAttribute("autocomplete") !== "off") return;
    const onScreen = new FormData(form.current);
    const chosen: Values = { ...rendered };
    let differs = false;
    for (const [name, value] of Object.entries(rendered)) {
      const now = (typeof value === "string" ? onScreen.get(name) : onScreen.getAll(name)) as Value | null;
      // None: a disabled field is not in the form's data, and nobody can have changed it.
      if (now === null || same(value, now)) continue;
      chosen[name] = now;
      differs = true;
    }
    if (differs) take(chosen as Chosen<Rendered>, form.current);
  });
  useLayoutEffect(() => look(), []);
  return form;
}
