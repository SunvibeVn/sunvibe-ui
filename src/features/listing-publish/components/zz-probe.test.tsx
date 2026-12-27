// Throwaway probe, never committed: which effects run when a boundary above a shown page suspends again.
import { act, render, screen } from "@testing-library/react";
import { Activity, StrictMode, Suspense, use, useEffect, useLayoutEffect, useState, version } from "react";
import { expect, it } from "vitest";

const log: string[] = [];

function Page() {
  const [model, setModel] = useState("loading");
  useEffect(() => {
    log.push("passive mount");
    let dropped = false;
    void Promise.resolve().then(() => {
      if (!dropped) setModel("ready");
    });
    return () => {
      dropped = true;
      log.push("passive cleanup");
    };
  }, []);
  useLayoutEffect(() => {
    log.push("layout mount");
    return () => {
      log.push("layout cleanup");
      setModel("loading");
    };
  }, []);
  return <p>{model}</p>;
}

function Gate({ on }: { on: Promise<void> | null }) {
  if (on) use(on);
  return null;
}

for (const strict of [false, true]) {
  const Wrap = strict ? StrictMode : ({ children }: { children: React.ReactNode }) => <>{children}</>;

  it(`suspense, strict=${strict}, react ${version}`, async () => {
    log.length = 0;
    const tree = (on: Promise<void> | null) => (
      <Wrap>
        <Suspense fallback={<p>fallback</p>}>
          <Page />
          <Gate on={on} />
        </Suspense>
      </Wrap>
    );
    const view = render(tree(null));
    await act(async () => {});
    expect(screen.getByText("ready")).toBeTruthy();
    log.push("--- suspend");
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    await act(async () => view.rerender(tree(gate)));
    log.push("--- resolve");
    await act(async () => open());
    console.log(`SUSPENSE strict=${strict}`, document.body.textContent, "\n  " + log.join("\n  "));
  });

  it(`activity, strict=${strict}`, async () => {
    log.length = 0;
    const tree = (mode: "visible" | "hidden") => (
      <Wrap>
        <Activity mode={mode}>
          <Page />
        </Activity>
      </Wrap>
    );
    const view = render(tree("visible"));
    await act(async () => {});
    log.push("--- hide");
    await act(async () => view.rerender(tree("hidden")));
    log.push("--- show");
    await act(async () => view.rerender(tree("visible")));
    console.log(`ACTIVITY strict=${strict}`, document.body.textContent, "\n  " + log.join("\n  "));
  });
}
