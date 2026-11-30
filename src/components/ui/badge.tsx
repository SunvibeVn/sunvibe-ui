import type { ReactNode } from "react";

const tones = {
  neutral: "border-line bg-surface-muted text-ink-muted",
  info: "border-info-line bg-info-surface text-info",
  success: "border-success-line bg-success-surface text-success",
  warning: "border-warning-line bg-warning-surface text-warning",
  danger: "border-error-line bg-error-surface text-error",
};

export type BadgeTone = keyof typeof tones;

type BadgeProps = {
  tone?: BadgeTone;
  /** Long text (a confirmation cause, a flag) wraps inside its container instead of overflowing a phone screen. */
  wrap?: boolean;
  children: ReactNode;
};

export function Badge({ tone = "neutral", wrap = false, children }: BadgeProps) {
  // One shape or the other: with both, rounded-pill would win by Tailwind's order and a wrapping badge become a pill.
  const shape = wrap ? "max-w-full whitespace-normal rounded-control text-left" : "whitespace-nowrap rounded-pill";
  return (
    <span className={`inline-flex items-center border px-2.5 py-0.5 text-caption font-semibold ${shape} ${tones[tone]}`}>
      {children}
    </span>
  );
}
