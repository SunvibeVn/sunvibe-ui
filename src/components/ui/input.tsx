import type { InputHTMLAttributes, Ref } from "react";

import { controlClass } from "./control-class";

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  invalid?: boolean;
  /** Smaller box with tighter padding, used by the auth cards and compact rows. */
  compact?: boolean;
  ref?: Ref<HTMLInputElement>;
};

export function Input({ invalid = false, compact = false, className = "", ...props }: InputProps) {
  return (
    <input
      aria-invalid={invalid || undefined}
      className={`${controlClass({ invalid, compact, readOnly: Boolean(props.readOnly) })} ${className}`}
      {...props}
    />
  );
}
