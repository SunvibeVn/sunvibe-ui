import type { ButtonHTMLAttributes, Ref } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "inverse" | "action";
type ButtonSize = "default" | "action";

type VariantLook = {
  /** The normal background and text colours. */
  normal: string;
  /** Hover and press, with plain `hover:` and `active:` so that a link styled as a button keeps them. */
  interactive: string;
  /** The disabled look as plain classes, for `disabled: true`. */
  disabled: string;
  /** The same look behind `disabled:`, for a Button that a disabled fieldset disables. */
  disabledVariant: string;
  /** Only `secondary` has a border; the others show an edge in forced colours only, so no box grows. */
  edge: string;
  focus: string;
};

const looks: Record<ButtonVariant, VariantLook> = {
  primary: {
    normal: "bg-primary text-ink-inverse",
    interactive: "hover:bg-primary-hover active:bg-primary-active",
    disabled: "bg-disabled-surface text-disabled-ink",
    disabledVariant: "disabled:bg-disabled-surface disabled:text-disabled-ink",
    edge: "forced-colors:border",
    focus: "focus-visible:outline-focus",
  },
  secondary: {
    normal: "bg-surface text-ink",
    interactive: "hover:bg-surface-muted active:bg-surface-muted",
    disabled: "bg-disabled-surface text-disabled-ink",
    disabledVariant: "disabled:bg-disabled-surface disabled:text-disabled-ink",
    edge: "border border-line-strong",
    focus: "focus-visible:outline-focus",
  },
  ghost: {
    normal: "bg-transparent text-ink",
    interactive: "hover:bg-surface-muted active:bg-surface-muted",
    disabled: "bg-transparent text-disabled-ink",
    disabledVariant: "disabled:bg-transparent disabled:text-disabled-ink",
    edge: "forced-colors:border",
    focus: "focus-visible:outline-focus",
  },
  inverse: {
    normal: "bg-surface text-ink",
    interactive: "hover:bg-surface-muted active:bg-surface-muted",
    disabled: "bg-disabled-surface text-disabled-ink",
    disabledVariant: "disabled:bg-disabled-surface disabled:text-disabled-ink",
    edge: "forced-colors:border",
    focus: "focus-visible:outline-focus-inverse",
  },
  action: {
    normal: "action-gradient text-ink-inverse",
    interactive: "hover:brightness-105 active:brightness-95",
    disabled: "bg-disabled-surface text-disabled-ink",
    disabledVariant: "disabled:bg-disabled-surface disabled:text-disabled-ink disabled:bg-none disabled:before:hidden disabled:filter-none",
    edge: "forced-colors:border",
    focus: "focus-visible:outline-focus",
  },
};

const sizeClass: Record<ButtonSize, string> = {
  default: "px-6 py-3 text-small",
  action: "h-13 tablet:h-14 [@media(max-width:350px)_and_(max-height:650px)]:h-12 px-6 text-button",
};

/**
 * The class string of a button, for `Button` and for a link that must look like one (BR-8: never colours of its own).
 * The state part depends only on the arguments: by default the hover and press colours and the disabled look behind
 * `disabled:`; `disabled` the plain disabled look in place of the variant's colours; `pending` the variant's colours
 * with a progress cursor. Each output holds one class per CSS property (design-system-foundation spec 4.6).
 */
export function buttonClass({
  variant = "primary",
  size = "default",
  fullWidth = false,
  pending = false,
  disabled = false,
}: { variant?: ButtonVariant; size?: ButtonSize; fullWidth?: boolean; pending?: boolean; disabled?: boolean } = {}): string {
  const look = looks[variant];
  const state = pending
    ? `${look.normal} cursor-progress`
    : disabled
      ? `${look.disabled} cursor-not-allowed`
      : `${look.normal} ${look.interactive} ${look.disabledVariant} disabled:cursor-not-allowed`;
  return [
    `inline-flex items-center justify-center gap-2 rounded-control ${sizeClass[size]} font-semibold`,
    variant === "action" ? "" : "transition-colors",
    "motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2",
    look.focus,
    look.edge,
    fullWidth ? "w-full" : "",
    state,
  ]
    .filter(Boolean)
    .join(" ");
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  pending?: boolean;
  fullWidth?: boolean;
  /** The button element, for a caller that moves the focus to it. */
  ref?: Ref<HTMLButtonElement>;
};

export function Button({
  variant = "primary",
  size = "default",
  pending = false,
  fullWidth = false,
  disabled,
  type = "button",
  className = "",
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      className={`${buttonClass({ variant, size, fullWidth, pending, disabled: Boolean(disabled) })} ${className}`}
      {...props}
    >
      {pending && (
        <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
          <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="4" />
          <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
        </svg>
      )}
      {children}
    </button>
  );
}
