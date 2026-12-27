import { readdirSync } from "node:fs";
import path from "node:path";

import { render, screen } from "@testing-library/react";
import { act, Activity, memo, type ReactNode, Suspense, use, useState, useTransition } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { describePage, describeTimes, pathOf, readPageFacts, readPageTimes, ROUTE_WORDS } from "../e2e/support/page-facts";

// The lines a failed workspace test leaves behind (SV-532): which element carries the loading mark and what React does
// above it. The browser side (boxes, a held page, the run itself) is in e2e/failed-page-report.spec.ts.

/** Made-up values in every place a page can hold one. None may be in a line. */
const PRIVATE = ["Nguyen Van Kin", "0901234567", "12 Duong Bi Mat", "TOKEN-made-up-9f3", "SV-SECR-ET01", "kin@example.test"];
const [NAME, PHONE, ADDRESS, TOKEN, CODE, EMAIL] = PRIVATE as [string, string, string, string, string, string];

const never = new Promise<never>(() => undefined);
function Waits(): never {
  return use(never);
}

function LoadingRows() {
  return (
    <div
      role="status"
      aria-busy="true"
      className="space-y-3 text-sm"
      id={`row-${CODE}`}
      title={ADDRESS}
      aria-label={NAME}
      data-phone={PHONE}
    >
      Loading {NAME} {PHONE}
    </div>
  );
}

const lines = () => describePage(readPageFacts());
const about = (all: string[], start: string) => all.filter((line) => line.trimStart().startsWith(start));
const reactLines = () => about(lines(), "React:").map((line) => line.trim());

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the facts of a page after a failed test", () => {
  it("names the element of a mark, its classes and its parents", async () => {
    render(
      <main className="mx-auto">
        <section className="p-4">
          <LoadingRows />
        </section>
      </main>,
    );

    const all = lines();

    expect(about(all, "mark ")).toEqual(["  mark 1 of 1: div role=status aria-busy, class space-y-3 text-sm"]);
    expect(about(all, "parents:")).toEqual(["    parents: section.p-4 < main.mx-auto < div < body"]);
  });

  it("puts the marks that count as loading before the quiet status lines", async () => {
    render(
      <>
        {Array.from({ length: 14 }, (_, index) => (
          <p key={index} role="status" />
        ))}
        <LoadingRows />
      </>,
    );

    expect(about(lines(), "mark ")[0]).toBe("  mark 1 of 15: div role=status aria-busy, class space-y-3 text-sm");
  });

  it("says that a mark is the fallback of a suspended boundary, and which component holds the boundary", async () => {
    function LeadPage() {
      return (
        <Suspense fallback={<LoadingRows />}>
          <Waits />
        </Suspense>
      );
    }
    await act(async () => void render(<LeadPage />));

    expect(reactLines()).toEqual(["React: LoadingRows < Suspense (this is its fallback) < LeadPage"]);
  });

  it("tells a mark of the content from one of a fallback, and a hidden route from the one on screen", async () => {
    const page = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <Suspense fallback={null}>
          <LoadingRows />
        </Suspense>
      </Activity>
    );
    const { rerender } = render(page("visible"));
    expect(reactLines()).toEqual(["React: LoadingRows < Suspense (content) < Activity (shown)"]);

    rerender(page("hidden"));
    const all = lines();
    expect(about(all, "React:")).toEqual(["    React: LoadingRows < Suspense (content) < Activity (hidden)"]);
    expect(about(all, "hidden by:")).toEqual(["    hidden by: display none on itself"]);
    expect(about(all, "not on screen: display none, visibility visible")).toHaveLength(1);
  });

  it("says that content which was drawn is hidden behind the fallback again", async () => {
    function Page() {
      const [waits, setWaits] = useState(false);
      return (
        <Suspense fallback={null}>
          <button onClick={() => setWaits(true)}>go</button>
          <LoadingRows />
          {waits && <Waits />}
        </Suspense>
      );
    }
    render(<Page />);
    await act(async () => screen.getByRole("button").click());

    expect(reactLines()).toEqual(["React: LoadingRows < Suspense (content, hidden behind its fallback) < Page"]);
  });

  it("says that a transition above the mark is still waiting", async () => {
    function SaveButton({ pending, onClick }: { pending: boolean; onClick: () => void }) {
      return (
        <button aria-busy={pending || undefined} onClick={onClick}>
          {NAME}
        </button>
      );
    }
    function Form() {
      const [pending, startTransition] = useTransition();
      return <SaveButton pending={pending} onClick={() => startTransition(() => never)} />;
    }
    render(<Form />);
    await act(async () => screen.getByRole("button").click());

    expect(reactLines()).toEqual(["React: SaveButton (pending) < Form (an update waits)"]);
  });

  it("names a memo component once", async () => {
    const Rows = memo(LoadingRows, () => true);
    render(<Rows />);

    expect(reactLines()).toEqual(["React: LoadingRows"]);
  });

  describe("HTML of the server that React has not taken over", () => {
    let root: Root | undefined;
    afterEach(async () => {
      await act(async () => root?.unmount());
      document.body.replaceChildren();
    });

    /** `state` is the comment the server writes before a boundary: `$` complete, `$?` its content is still to come. */
    async function hydrate(state: "$" | "$?", content: ReactNode) {
      const box = document.createElement("div");
      box.innerHTML = `<!--$--><p>before</p><!--/$--><!--${state}--><template id="B:0"></template><section><div role="status" aria-busy="true">x</div></section><!--/$-->`;
      if (state === "$") box.querySelector("template")?.remove();
      document.body.append(box);
      function Shell() {
        return (
          <>
            <Suspense>
              <p>before</p>
            </Suspense>
            <Suspense>{content}</Suspense>
          </>
        );
      }
      await act(async () => {
        root = hydrateRoot(box, <Shell />, { onRecoverableError: () => undefined });
      });
    }

    it("says that the boundary around a mark still waits for the server", async () => {
      vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
      await hydrate("$?", <Waits />);

      const all = lines();
      expect(about(all, "page:")[0]).toContain("streamed content: 1 awaited, 0 not placed");
      expect(about(all, "React:")).toEqual(["    React: HTML of the server in Suspense (waits for the server) < Shell"]);
    });

    it("says that a boundary was never hydrated", async () => {
      await hydrate("$", <Waits />);

      expect(reactLines()).toEqual(["React: HTML of the server in Suspense (not hydrated) < Shell"]);
    });
  });

  it("names the boundaries inside HTML of the server too", async () => {
    const box = document.createElement("div");
    box.innerHTML = `<!--$--><section><!--$?--><template id="B:1"></template><div role="status" aria-busy="true">x</div><!--/$--></section><!--/$-->`;
    document.body.append(box);
    let root: Root | undefined;
    await act(async () => {
      root = hydrateRoot(
        box,
        <Suspense>
          <Waits />
        </Suspense>,
        { onRecoverableError: () => undefined },
      );
    });

    expect(reactLines()).toEqual(["React: HTML of the server in Suspense (waits for the server) < Suspense (not hydrated)"]);
    await act(async () => root?.unmount());
    box.remove();
  });

  it("says that React holds a finished render back", () => {
    const { container } = render(<p>drawn</p>);
    const key = Object.keys(container).find((name) => name.startsWith("__reactContainer$"))!;
    const { stateNode } = (container as unknown as Record<string, { stateNode: { timeoutHandle: unknown } }>)[key]!;
    // Only marks lead to a root that is not the document's.
    container.setAttribute("aria-busy", "true");
    expect(about(lines(), "React root:")[0]).toMatch(/a finished render held back: no$/);

    stateNode.timeoutHandle = 7;
    const held = lines();
    stateNode.timeoutHandle = -1;
    expect(about(held, "React root:")[0]).toMatch(/a finished render held back: yes$/);
  });

  it("says that an element with a mark is not React's", async () => {
    render(<p>drawn</p>);
    const left = document.createElement("div");
    left.setAttribute("aria-busy", "true");
    document.body.append(left);
    try {
      expect(reactLines()).toEqual(["React: this element is in no React tree"]);
    } finally {
      left.remove();
    }
  });

  it("says so when no mark is on the page any more", async () => {
    render(<p>{NAME}</p>);
    expect(about(lines(), "no loading mark")).toEqual(["  no loading mark on the page now"]);
  });

  it("keeps the other facts when one part cannot be read", async () => {
    render(<LoadingRows />);
    vi.spyOn(window, "getComputedStyle").mockImplementation(() => {
      throw new Error(NAME);
    });

    const all = lines();
    expect(about(all, "could not be read:")).toEqual(["  could not be read: marks"]);
    expect(about(all, "page:")).toHaveLength(1);
    expect(all.join("\n")).not.toContain(NAME);
  });
});

describe("a React tree that cannot be read", () => {
  it("is not taken for an element without React", () => {
    render(<LoadingRows />);
    Object.defineProperty(LoadingRows, "displayName", {
      get: () => {
        throw new Error(NAME);
      },
      configurable: true,
    });
    const all = lines();
    delete (LoadingRows as { displayName?: string }).displayName;

    expect(about(all, "React:")).toEqual(["    React: not known"]);
    expect(about(all, "could not be read:")).toEqual(["  could not be read: React"]);
    expect(about(all, "mark ")).toHaveLength(1);
  });
});

describe("what held the page", () => {
  type Entry = { startTime: number; duration: number; responseEnd?: number; scripts?: Partial<Record<string, unknown>>[] };
  /** jsdom keeps no long tasks: a browser's list, with the number of entries it had no room for. */
  function browserKeeps(lists: Record<string, Entry[]>, dropped = 0) {
    class Observer {
      static supportedEntryTypes = Object.keys(lists);
      constructor(private readonly tell: (list: unknown, observer: unknown, options: unknown) => void) {}
      observe({ type }: { type: string }) {
        const entries = lists[type] ?? [];
        if (entries.length > 0) setTimeout(() => this.tell({ getEntries: () => entries }, this, { droppedEntriesCount: dropped }), 0);
      }
      disconnect() {}
    }
    vi.stubGlobal("PerformanceObserver", Observer);
  }

  const NOW = 30_000;
  const times = async (at = { now: NOW, origin: performance.timeOrigin }) => describeTimes(await readPageTimes(at));

  it("names the script of a long task", async () => {
    browserKeeps({
      longtask: [
        { startTime: 1_000, duration: 90 },
        { startTime: 5_000, duration: 22_000 },
      ],
      "long-animation-frame": [
        {
          startTime: 4_990,
          duration: 22_050,
          scripts: [
            { startTime: 5_000, duration: 21_900, invokerType: "user-callback", sourceFunctionName: "drawRows", sourceURL: `http://x/${TOKEN}`, invoker: `DIV#${CODE}.onclick` },
            { startTime: 5_001, duration: 20, invokerType: "event-listener", sourceFunctionName: "" },
          ],
        },
      ],
    });

    const all = await times();
    expect(about(all, "the page was")).toEqual([
      "  the page was held for 22.0 s, until 3.0 s ago; scripts: user-callback drawRows 21.9 s, event-listener without a name 0.0 s",
    ]);
    expect(all.join("\n")).not.toMatch(new RegExp(`${TOKEN}|${CODE}`));
  });

  it("does not count its own reading, nor a time after it", async () => {
    browserKeeps({
      longtask: [
        { startTime: NOW - 0.4, duration: 400 },
        { startTime: NOW - 300, duration: 301 },
      ],
      resource: [{ startTime: NOW - 50, duration: 90, responseEnd: NOW + 40 }],
    });

    expect(await times()).toEqual(["  the page was held for 0.3 s, until 0.0 s ago; scripts: not known", "  1 finished requests, the last ended 0.0 s ago"]);
  });

  it("does not say that the page was never held when the browser's list was full", async () => {
    browserKeeps({ longtask: [{ startTime: 1_000, duration: 90 }] }, 7);

    expect(await times()).toEqual(["  the browser's list of long tasks was full: the last 7 are not known", "  0 finished requests"]);
  });

  it("does not say when the last request ended when the browser's list was full", async () => {
    browserKeeps({ resource: [{ startTime: 1_000, duration: 90, responseEnd: 1_090 }] }, 40);

    expect(await times()).toEqual([
      "  the page was never held for long",
      "  at least 1 finished requests",
      "  the browser's list of requests was full: the last 40 are not known",
    ]);
  });

  it("says that it was never held when the list is complete", async () => {
    browserKeeps({ longtask: [{ startTime: 1_000, duration: 90 }] });
    expect(about(await times(), "the page was")).toEqual(["  the page was never held for long"]);
  });

  it("does not speak for another document", async () => {
    browserKeeps({ longtask: [{ startTime: 1_000, duration: 9_000 }] });
    expect(await times({ now: NOW, origin: 1 })).toEqual(["  what held it is not known: another document is on the page now"]);
  });
});

describe("what stays out", () => {
  it("writes none of the page's text, labels, ids or values", async () => {
    window.localStorage.setItem("token", TOKEN);
    document.cookie = `made=${TOKEN}`;
    // Ids are put together here, so that the secret scan does not take them for real ones.
    const ulid = "01JQ" + "8Z4K7M2N".repeat(2) + "5P6R8S";
    const uuid = [..."5914"].map((digit, index) => `${digit}f0c`.repeat(index === 0 ? 2 : 1)).join("-");
    const words = [PHONE, "0901-234-567", EMAIL, "Nguyễn", ...NAME.split(" "), CODE, `row-${CODE}`, TOKEN, ulid, uuid];
    // Small letters and a harmless start: only the rules for numbers, codes and long runs can refuse these.
    words.push("row-0901-234-567", "row-0901_234_567", "row-0901/234/567", `row-${uuid}`, `row-${ulid.toLowerCase()}`, `row-${CODE.toLowerCase()}`, `row_${CODE.toLowerCase()}`, "td-abcd-2345");
    function Holder({ label }: { label: string }) {
      return (
        <div className={["p-2", ...words].join(" ")} aria-label={label}>
          <LoadingRows />
          <input defaultValue={PHONE} aria-busy="true" role={NAME.toLowerCase()} name={EMAIL} className={words.join(" ")} />
          <a href={`/workspace/owner-leads/${CODE}?q=${PHONE}`}>{ADDRESS}</a>
        </div>
      );
    }
    // The one place where a name could pass is a component's own: it is written in the code, never made from data.
    Object.defineProperty(LoadingRows, "displayName", { value: `Row of ${NAME}`, configurable: true });
    render(<Holder label={NAME} />);

    const all = lines();
    delete (LoadingRows as { displayName?: string }).displayName;

    expect(about(all, "mark ")[1]).toBe(`  mark 2 of 2: input role=? aria-busy, class ${words.map(() => "?").join(" ")}`);
    expect(about(all, "React:")[0]).toBe("    React: ? < Holder");
    for (const value of [...PRIVATE, ...words, NAME.toLowerCase()]) expect(all.join("\n")).not.toContain(value);
  });

  it("keeps the words of the routes of an address and drops everything else", () => {
    expect(pathOf(`http://localhost:3000/workspace/owner-leads/01JE2EHEAD0000000000000010?code=${CODE}#x`)).toBe("/workspace/owner-leads/?");
    expect(pathOf("http://localhost:3000/phong-tro/12-duong-bi-mat")).toBe("/?/?");
    expect(pathOf(`http://localhost:3000/login?token=${TOKEN}`)).toBe("/login");
    expect(pathOf("about:blank")).toBe("another address");
  });

  it("knows the words of every route, and no other", () => {
    const app = path.join(process.cwd(), "src", "app");
    const words = readdirSync(app, { recursive: true, encoding: "utf8" })
      .filter((file) => path.basename(file) === "page.tsx")
      .flatMap((file) => path.dirname(file).split(path.sep))
      .filter((part) => /^[a-z]/.test(part));

    expect([...ROUTE_WORDS].sort()).toEqual([...new Set(words)].sort());
  });
});
