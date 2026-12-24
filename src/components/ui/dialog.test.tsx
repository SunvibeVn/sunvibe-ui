import { act, fireEvent, render, screen } from "@testing-library/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { Dialog } from "./dialog";

const showModal = vi.fn(function showModal(this: HTMLDialogElement) {
  this.open = true;
});

// jsdom has the dialog element but not its methods (as activation-form.test.tsx stubs them).
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = showModal;
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

beforeEach(() => {
  showModal.mockClear();
});

// Pins (design-system-foundation spec 6.4): the behaviour of every Dialog caller.
describe("Dialog (pins)", () => {
  it("dialog_controlRadiusAndSerifTitle", () => {
    render(<Dialog open onClose={() => {}} title="Assign the lead">Body</Dialog>);

    const dialog = screen.getByRole("dialog", { name: "Assign the lead" });
    expect([...dialog.classList]).toEqual(expect.arrayContaining(["rounded-control", "border-line"]));
    expect(screen.getByRole("heading", { name: "Assign the lead" }).classList.contains("font-serif")).toBe(true);
  });

  it("dialog_opensModalLabelledByTitle", () => {
    const { container } = render(
      <Dialog open onClose={() => {}} title="Assign the lead">
        Body
      </Dialog>,
    );

    expect(showModal).toHaveBeenCalledTimes(1);
    const dialog = container.querySelector("dialog") as HTMLDialogElement;
    const title = screen.getByRole("heading", { name: "Assign the lead" });
    expect(dialog.getAttribute("aria-labelledby")).toBe(title.id);
    expect(title.id).not.toBe("");
  });

  it("dialog_closeButtonEscAndBackdropCallOnClose", () => {
    const withoutButton = render(
      <Dialog open onClose={() => {}} title="No corner button">
        Body
      </Dialog>,
    );
    expect(withoutButton.container.querySelector("button")).toBeNull();
    withoutButton.unmount();

    const onClose = vi.fn();
    const Harness = ({ open }: { open: boolean }) => (
      <>
        <button type="button">Opener</button>
        <Dialog open={open} onClose={onClose} title="Assign the lead" closeLabel="Close">
          <p>Body</p>
        </Dialog>
      </>
    );
    const { container, rerender } = render(<Harness open={false} />);
    const opener = screen.getByRole("button", { name: "Opener" });
    opener.focus();
    rerender(<Harness open />);
    const dialog = container.querySelector("dialog") as HTMLDialogElement;

    const close = screen.getByRole("button", { name: "Close" });
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(3);

    fireEvent.click(screen.getByText("Body"));
    expect(onClose).toHaveBeenCalledTimes(3);

    close.focus();
    rerender(<Harness open={false} />);
    expect(document.activeElement).toBe(opener);
  });

  // design-system-foundation spec 4.5, 4.6 "Dialog": the close button's focus outline on the tokens.
  it("dialog_closeButtonFocusOutline", () => {
    render(
      <Dialog open onClose={() => {}} title="Assign the lead" closeLabel="Close">
        Body
      </Dialog>,
    );

    const tokens = (screen.getByRole("button", { name: "Close" }).getAttribute("class") ?? "").split(/\s+/);
    expect(tokens).toEqual(expect.arrayContaining(["focus-visible:outline-2", "focus-visible:outline-focus"]));
    expect(tokens).not.toContain("focus-visible:outline-violet-600");
  });
});

// SV-158: Chromium closes a dialog by itself at the third Esc in a row, also when each cancel event was refused.
describe("Dialog closed by the browser", () => {
  const closedByBrowser = (dialog: HTMLDialogElement) => act(async () => dialog.close());

  it("dialog_browserClosesIt_ownerKeepsItOpen_showsAgainEachTime", async () => {
    const onClose = vi.fn();
    render(<Dialog open onClose={onClose} title="Requalify">Body</Dialog>);
    const dialog = screen.getByRole<HTMLDialogElement>("dialog");
    await closedByBrowser(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(dialog.open).toBe(true);
    await closedByBrowser(dialog);
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(dialog.open).toBe(true);
  });

  it("dialog_browserClosesIt_ownerCloses_staysClosedAndGivesFocusBack", async () => {
    function Owner() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Opener</button>
          <Dialog open={open} onClose={() => setOpen(false)} title="Requalify">Body</Dialog>
        </>
      );
    }
    const { container } = render(<Owner />);
    const opener = screen.getByRole("button", { name: "Opener" });
    opener.focus();
    fireEvent.click(opener);
    const dialog = container.querySelector("dialog") as HTMLDialogElement;
    expect(showModal).toHaveBeenCalledTimes(1);
    await closedByBrowser(dialog);
    expect(dialog.open).toBe(false);
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(opener);
  });
});

// SV-422 (b): a dialog that closes by itself often takes its opener along (a photo that left the grid) or finds it
// disabled (a bulk assignment on its way). The focus stays near that place instead of falling to the top of the page.
describe("Dialog whose opener cannot take the focus back", () => {
  type Row = { name: string; disabled?: boolean };

  function Page({ rows, open, returnNear = true, children }: { rows: readonly Row[]; open: boolean; returnNear?: boolean; children?: ReactNode }) {
    return (
      <>
        <a href="#top">Header link</a>
        <main tabIndex={-1}>
          {rows.map((row) => (
            <button key={row.name} type="button" disabled={row.disabled}>
              {row.name}
            </button>
          ))}
          {children}
          {open && <Dialog open onClose={() => {}} title="Photo" returnNear={returnNear}>Body</Dialog>}
        </main>
      </>
    );
  }

  const ALL: readonly Row[] = [{ name: "One" }, { name: "Two" }, { name: "Three" }];

  /** Opens the dialog from the button `from`, then closes it as `after` says. */
  async function closeWith(from: string, after: Parameters<typeof Page>[0]) {
    const { rerender } = render(<Page rows={ALL} open={false} />);
    screen.getByRole("button", { name: from }).focus();
    rerender(<Page rows={ALL} open returnNear={after.returnNear} />);
    // What the browser does in a modal dialog; the stub of showModal does not.
    act(() => (document.activeElement as HTMLElement).blur());
    rerender(<Page {...after} />);
    await act(async () => undefined);
  }

  it("dialog_openerGone_focusOnTheNextControl", async () => {
    await closeWith("Two", { rows: [{ name: "One" }, { name: "Three" }], open: false });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Three" }));
  });

  it("dialog_lastOpenerGone_focusOnTheOneBefore", async () => {
    await closeWith("Three", { rows: [{ name: "One" }, { name: "Two" }], open: false });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Two" }));
  });

  it("dialog_openerDisabled_focusOnTheNextUsableControl", async () => {
    await closeWith("One", { rows: [{ name: "One", disabled: true }, { name: "Two", disabled: true }, { name: "Three" }], open: false });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Three" }));
  });

  // The page read again is about to say where the focus goes: the main area must not hold it meanwhile.
  it("dialog_everyControlGone_focusLeftToThePage", async () => {
    await closeWith("Two", { rows: [], open: false });
    expect(document.activeElement).toBe(document.body);
  });

  // As survey-section.tsx, status-banner.tsx and agreement-detail-view.tsx do: a title takes the focus nobody has.
  it("dialog_openerGone_pageTitleTakesTheFocus_wins", async () => {
    function Title() {
      const title = useRef<HTMLHeadingElement>(null);
      useEffect(() => {
        if (document.activeElement === document.body) title.current?.focus();
      }, []);
      return <h1 ref={title} tabIndex={-1}>Saved</h1>;
    }
    await closeWith("Two", { rows: [{ name: "One" }, { name: "Three" }], open: false, children: <Title /> });
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Saved" }));
  });

  // Next keeps a route that was left in the same main area, hidden: its opener is there and takes no focus, and the
  // controls near it are those of another page.
  it("dialog_openerHiddenWithItsRoute_noOtherControlTakesTheFocus", async () => {
    const { rerender } = render(<Page rows={ALL} open={false} />);
    const opener = screen.getByRole("button", { name: "Two" });
    opener.focus();
    rerender(<Page rows={ALL} open />);
    act(() => (document.activeElement as HTMLElement).blur());
    opener.focus = () => undefined;
    rerender(<Page rows={ALL} open={false} />);
    await act(async () => undefined);
    expect(document.activeElement).toBe(document.body);
  });

  it("dialog_openerGone_notAsked_focusLeftToThePage", async () => {
    await closeWith("Two", { rows: [{ name: "One" }, { name: "Three" }], open: false, returnNear: false });
    expect(document.activeElement).toBe(document.body);
  });

  it("dialog_openerGone_focusAlreadyTaken_leftThere", async () => {
    // As the result of a bulk assignment does: it takes the focus when it shows.
    const Result = () => <section ref={(node) => node?.focus()} tabIndex={-1} aria-label="Result" />;
    await closeWith("Two", { rows: [{ name: "One" }], open: false, children: <Result /> });
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Result" }));
  });
});
