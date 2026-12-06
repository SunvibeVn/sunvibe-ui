import type { ReactNode } from "react";
import { ErrorCircleIcon, InfoCircleIcon, SuccessCircleIcon, WarningTriangleIcon } from "@/components/icons";

type AlertTone = "error" | "warning" | "success" | "info";

const tones: Record<AlertTone, string> = {
  error: "border-error-line bg-error-surface text-error",
  warning: "border-warning-line bg-warning-surface text-warning",
  success: "border-success-line bg-success-surface text-success",
  info: "border-info-line bg-info-surface text-info",
};

/** One icon per tone, so that the tones differ without colour (design-system-foundation DSF-D10). */
const icons: Record<AlertTone, typeof InfoCircleIcon> = {
  error: ErrorCircleIcon,
  warning: WarningTriangleIcon,
  success: SuccessCircleIcon,
  info: InfoCircleIcon,
};

export function Alert({
  tone = "info",
  title,
  toneLabel,
  children,
}: {
  tone?: AlertTone;
  title?: string;
  /**
   * The word that names the tone in the screen's language ("Warning", "Cảnh báo"). Given, the icon becomes an image
   * with that name for screen readers; without it the icon stays decorative. A new page passes it on a warning, success
   * or info alert whose own text does not say its kind.
   */
  toneLabel?: string;
  children: ReactNode;
}) {
  const ToneIcon = icons[tone];
  const icon = <ToneIcon size={20} data-tone-icon={tone} className="shrink-0" />;
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`flex gap-3 rounded-card border px-4 py-3 text-small ${tones[tone]}`}>
      {toneLabel ? (
        <span role="img" aria-label={toneLabel} className="shrink-0">
          {icon}
        </span>
      ) : (
        icon
      )}
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        <div className={title ? "mt-0.5" : undefined}>{children}</div>
      </div>
    </div>
  );
}
