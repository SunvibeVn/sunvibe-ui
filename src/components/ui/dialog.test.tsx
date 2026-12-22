import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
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
