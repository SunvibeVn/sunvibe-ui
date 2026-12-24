"use client";

import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode, type SyntheticEvent } from "react";

const CONTROLS = "a[href], button, input, select, textarea, summary";

/**
 * The place of `opener` among the controls of the page. The function it gives puts a focus that nothing has on the next
 * control after it that takes one, else on the nearest before (`returnNear`).
 */
function placeOf(opener: HTMLElement): () => void {
  const area = opener.closest<HTMLElement>("main") ?? document.body;
  const controls = [...area.querySelectorAll<HTMLElement>(CONTROLS)];
  const at = controls.indexOf(opener);
  return () => {
    // Still there and enabled, but without the focus: hidden with its route, which Next keeps in the same main area.
    if (at < 0 || (opener.isConnected && !opener.matches(":disabled"))) return;
    for (const control of [...controls.slice(at + 1), ...controls.slice(0, at).reverse()]) {
      if (document.activeElement !== null && document.activeElement !== document.body) return;
      if (control.isConnected) control.focus();
    }
  };
}

type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Accessible name of the corner close button; the button is omitted when not given. */
  closeLabel?: string;
  /**
   * For a dialog that may close by itself and leave its opener gone or disabled (SV-422): the focus then goes to a control
   * near the opener. Not for a page that hands the focus on itself in a later read, as the near control would keep it.
   */
  returnNear?: boolean;
};

/**
 * Modal built on the native dialog element: showModal() gives the focus trap, inert page and top layer.
 * Controlled by `open`; Esc and a click on the backdrop call `onClose`. Focus returns to the opener on close.
 * The parent decides: a dialog the browser closed by itself shows again when `onClose` leaves `open` true (SV-158).
 */
export function Dialog({ open, onClose, title, children, footer, closeLabel, returnNear = false }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  const returnNearRef = useRef(returnNear);
  /** Counts the times the browser closed the dialog by itself. */
  const [browserCloses, setBrowserCloses] = useState(0);

  useEffect(() => {
    onCloseRef.current = onClose;
    returnNearRef.current = returnNear;
  });

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusNear = returnNearRef.current && opener !== null ? placeOf(opener) : null;
    // The browser may close the dialog by itself (Esc without fresh user activation, the third Esc in a row).
    // The listener is removed before our own close() below, so it only fires when the parent still thinks it is open.
    // The close event is queued as a task: the one our own close() below queues in a development double effect (Strict
    // Mode) fires after the next effect has opened the dialog again. A dialog that is open was not closed: ignore it.
    const handleNativeClose = () => {
      if (dialog.open) return;
      onCloseRef.current();
      setBrowserCloses((count) => count + 1);
    };
    dialog.addEventListener("close", handleNativeClose);
    if (!dialog.open) dialog.showModal();
    return () => {
      dialog.removeEventListener("close", handleNativeClose);
      if (dialog.open) dialog.close();
      if (opener?.isConnected) opener.focus();
      // After the effects of this change: a title or a result that takes the focus goes first.
      if (focusNear !== null) queueMicrotask(focusNear);
    };
  }, [open]);

  // Rendered together with what `onClose` changed: still open here means that the parent keeps it open (a save runs).
  useEffect(() => {
    const dialog = ref.current;
    if (browserCloses > 0 && open && dialog && !dialog.open) dialog.showModal();
  }, [browserCloses, open]);

  function handleCancel(event: SyntheticEvent<HTMLDialogElement>) {
    // Keep the state in the parent: let it decide to close instead of the browser closing behind its back.
    event.preventDefault();
    onClose();
  }

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) onClose();
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={handleCancel}
      onClick={handleBackdropClick}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-control border border-line bg-surface p-0 text-ink shadow-raised backdrop:bg-ink/50"
    >
      <div className="flex max-h-[85vh] flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <h2 id={titleId} className="font-serif text-base font-normal">
            {title}
          </h2>
          {closeLabel && (
            <button
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
              className="-m-1 rounded-pill p-1 text-ink-muted transition-colors motion-reduce:transition-none hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </div>
        <div className="overflow-y-auto px-5 py-4 text-small">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </dialog>
  );
}
