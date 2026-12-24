import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";

import { chooseAsBrowser, openServerHtml } from "./early-choice.test-support";
import { useEarlyChoice } from "./use-early-choice";

// A choice made on the server's HTML (listing-search E07-S9 spec 3.3; E07S9-D7), at the level of the hook: the forms'
// own tests hold what each form does with it.
const take = vi.fn();

function Form({ autoComplete }: { autoComplete?: "off" }) {
  const form = useEarlyChoice({ a: "", b: "2" }, (chosen) => take(chosen));
  return (
    <form ref={form} autoComplete={autoComplete}>
      {["a", "b"].map((name) => (
        <select key={name} name={name} aria-label={name} value={name === "a" ? "" : "2"} onChange={() => {}}>
          <option value="">none</option>
          <option value="1">one</option>
          <option value="2">two</option>
        </select>
      ))}
    </form>
  );
}
const select = (name: string) => document.querySelector(`select[name="${name}"]`) as HTMLSelectElement;

describe("useEarlyChoice", () => {
  it("useEarlyChoice_oneSelectChanged_allValuesOnce", async () => {
    take.mockReset();
    const opened = openServerHtml(() => <Form autoComplete="off" />);

    chooseAsBrowser(select("a"), "1");
    await opened.hydrate();

    expect(take.mock.calls).toEqual([[{ a: "1", b: "2" }]]);
  });

  it("useEarlyChoice_effectRunsTwice_takenOnce: Strict Mode runs every effect twice", async () => {
    take.mockReset();
    const opened = openServerHtml(() => (
      <StrictMode>
        <Form autoComplete="off" />
      </StrictMode>
    ));

    chooseAsBrowser(select("a"), "1");
    await opened.hydrate();

    expect(take).toHaveBeenCalledTimes(1);
  });

  it("useEarlyChoice_formTheBrowserMayRestore_notTaken: a restored value looks the same as a choice", async () => {
    take.mockReset();
    const opened = openServerHtml(() => <Form />);

    chooseAsBrowser(select("a"), "1");
    await opened.hydrate();

    expect(take).not.toHaveBeenCalled();
  });
});
