import { render, screen } from "@testing-library/react";
import { Activity, Suspense, use, useTransition, act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { describePage, pathOf, readPageFacts } from "../e2e/support/page-facts";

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

const lines = async () => describePage(await readPageFacts());
const about = (all: string[], start: string) => all.filter((line) => line.trimStart().startsWith(start));

afterEach(() => {
  document.body.className = "";
  vi.restoreAllMocks();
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

    const all = await lines();

    expect(about(all, "mark ")).toHaveLength(1);
    expect(about(all, "mark ")[0]).toContain("mark 1 of 1: div role=status aria-busy, class space-y-3 text-sm");
    expect(about(all, "parents:")[0]).toMatch(/parents: section\.p-4 < main\.mx-auto < div < body$/);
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

    expect(about(await lines(), "React:")[0]).toMatch(/React: LoadingRows < Suspense \(this is its fallback\) < LeadPage$/);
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
    expect(about(await lines(), "React:")[0]).toMatch(/LoadingRows < Suspense \(content\) < Activity \(shown\)$/);

    rerender(page("hidden"));
    const all = await lines();
    expect(about(all, "React:")[0]).toMatch(/LoadingRows < Suspense \(content\) < Activity \(hidden\)$/);
    expect(about(all, "hidden by:")[0]).toContain("hidden by: display none on itself");
    expect(about(all, "not on screen: display none, visibility visible")).toHaveLength(1);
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

    expect(about(await lines(), "React:")[0]).toMatch(/React: SaveButton \(pending\) < Form \(an update waits\)$/);
  });

  it("says that an element with a mark is not React's", async () => {
    render(<p>drawn</p>);
    const left = document.createElement("div");
    left.setAttribute("aria-busy", "true");
    document.body.append(left);
    try {
      expect(about(await lines(), "React:")[0]).toBe("    React: this element is in no React tree");
    } finally {
      left.remove();
    }
  });

  it("says so when no mark is on the page any more", async () => {
    render(<p>{NAME}</p>);
    expect(about(await lines(), "no loading mark")).toEqual(["  no loading mark on the page now"]);
  });

  it("writes none of the page's text, labels, ids or values", async () => {
    window.localStorage.setItem("token", TOKEN);
    document.cookie = `made=${TOKEN}`;
    // Nothing a page can put into these places is trusted: a word that is not one of the expected kind is a "?".
    function Holder({ label }: { label: string }) {
      return (
        <div className={`p-2 ${PHONE} ${EMAIL} Nguyễn`} aria-label={label}>
          <LoadingRows />
          <input defaultValue={PHONE} aria-busy="true" role={PHONE} name={EMAIL} />
          <a href={`/workspace/owner-leads/${CODE}?q=${PHONE}`}>{ADDRESS}</a>
        </div>
      );
    }
    Object.defineProperty(LoadingRows, "displayName", { value: `Row of ${NAME}`, configurable: true });
    render(<Holder label={NAME} />);

    const text = (await lines()).join("\n");
    delete (LoadingRows as { displayName?: string }).displayName;

    expect(text).toContain("mark 2 of 2: input role=? aria-busy");
    expect(text).toContain("React: ? < Holder");
    for (const value of [...PRIVATE, ...NAME.split(" "), "Nguyễn"]) expect(text).not.toContain(value);
  });
});

describe("the address of a page", () => {
  it("keeps the words of the routes and drops everything else", () => {
    expect(pathOf(`http://localhost:3000/workspace/owner-leads/01JE2EHEAD0000000000000010?code=${CODE}#x`)).toBe("/workspace/owner-leads/?");
    expect(pathOf("http://localhost:3000/phong-tro/12-duong-bi-mat")).toBe("/?/?");
    expect(pathOf(`http://localhost:3000/login?token=${TOKEN}`)).toBe("/login");
    expect(pathOf("about:blank")).toBe("another address");
  });
});
