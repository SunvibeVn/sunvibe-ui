import type { ButtonHTMLAttributes } from "react";

/** `inverse` is the action on the brand surface only (the site header and footer, the CTA box). */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "inverse";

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
    interactive: "hover:bg-primary-hover active:bg-primary-hover",
    disabled: "bg-disabled-surface text-disabled-ink",
    disabledVariant: "disabled:bg-disabled-surface disabled:text-disabled-ink",
    edge: "forced-colors:border",
    focus: "focus-visible:outline-focus",
  },
  secondary: {
    normal: "bg-surface text-ink",
    interactive: "hover:bg-brand-tint active:bg-brand-tint",
    disabled: "bg-disabled-surface text-disabled-ink",
    disabledVariant: "disabled:bg-disabled-surface disabled:text-disabled-ink",
    edge: "border border-line-strong",
    focus: "focus-visible:outline-focus",
  },
  ghost: {
    normal: "bg-transparent text-link",
    interactive: "hover:bg-brand-tint active:bg-brand-tint",
    disabled: "bg-transparent text-disabled-ink",
    disabledVariant: "disabled:bg-transparent disabled:text-disabled-ink",
    edge: "forced-colors:border",
    focus: "focus-visible:outline-focus",
  },
  inverse: {
    normal: "bg-surface text-brand",
    interactive: "hover:bg-brand-tint active:bg-brand-tint",
    disabled: "bg-disabled-surface text-disabled-ink",
    disabledVariant: "disabled:bg-disabled-surface disabled:text-disabled-ink",
    edge: "forced-colors:border",
    focus: "focus-visible:outline-focus-inverse",
  },
};

/**
 * The class string of a button, for `Button` and for a link that must look like one (BR-8: never colours of its own).
 * The state part depends only on the arguments: by default the hover and press colours and the disabled look behind
 * `disabled:`; `disabled` the plain disabled look in place of the variant's colours; `pending` the variant's colours
 * with a progress cursor. Each output holds one class per CSS property (design-system-foundation spec 4.6).
 */
export function buttonClass({
  variant = "primary",
  fullWidth = false,
  pending = false,
  disabled = false,
}: { variant?: ButtonVariant; fullWidth?: boolean; pending?: boolean; disabled?: boolean } = {}): string {
  const look = looks[variant];
  const state = pending
    ? `${look.normal} cursor-progress`
    : disabled
      ? `${look.disabled} cursor-not-allowed`
      : `${look.normal} ${look.interactive} ${look.disabledVariant} disabled:cursor-not-allowed`;
  return [
    "inline-flex items-center justify-center gap-2 rounded-control px-6 py-3 text-small font-semibold",
    "transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2",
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
  pending?: boolean;
  fullWidth?: boolean;
};

export function Button({
  variant = "primary",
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
      className={`${buttonClass({ variant, fullWidth, pending, disabled: Boolean(disabled) })} ${className}`}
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
