import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Badge } from "./badge";

const classTokens = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);

// Pin (design-system-foundation spec 6.4): the text and the wrapping that 4.6 keeps.
describe("Badge (pin)", () => {
  it("badge_rendersChildrenWrapOrNot", () => {
    render(
      <>
        <Badge wrap>A long confirmation cause that wraps</Badge>
        <Badge tone="success">Active</Badge>
      </>,
    );

    const wrapping = screen.getByText("A long confirmation cause that wraps");
    expect(classTokens(wrapping)).toEqual(expect.arrayContaining(["whitespace-normal", "max-w-full"]));
    expect(classTokens(wrapping)).not.toContain("whitespace-nowrap");
    const single = screen.getByText("Active");
    expect(classTokens(single)).toContain("whitespace-nowrap");
    expect(classTokens(single)).not.toContain("whitespace-normal");
  });
});

// design-system-foundation spec 4.6 "Badge": one shape and one tone's classes per badge, on the tokens.
const BADGE_TONES = {
  neutral: ["border-line", "bg-surface-muted", "text-ink-muted"],
  info: ["border-info-line", "bg-info-surface", "text-info"],
  success: ["border-success-line", "bg-success-surface", "text-success"],
  warning: ["border-warning-line", "bg-warning-surface", "text-warning"],
  danger: ["border-error-line", "bg-error-surface", "text-error"],
} as const;

describe("Badge looks", () => {
  it("badge_shapeAndToneExclusive", () => {
    render(
      <>
        <Badge wrap>Wrapping</Badge>
        <Badge>Single</Badge>
      </>,
    );
    expect(classTokens(screen.getByText("Wrapping"))).toContain("rounded-control");
    expect(classTokens(screen.getByText("Wrapping"))).not.toContain("rounded-pill");
    expect(classTokens(screen.getByText("Single"))).toContain("rounded-pill");
    expect(classTokens(screen.getByText("Single"))).not.toContain("rounded-control");

    for (const [tone, own] of Object.entries(BADGE_TONES)) {
      const { unmount } = render(<Badge tone={tone as keyof typeof BADGE_TONES}>Tone {tone}</Badge>);
      const tokens = classTokens(screen.getByText(`Tone ${tone}`));
      expect(tokens).toEqual(expect.arrayContaining([...own]));
      const others: string[] = Object.entries(BADGE_TONES)
        .filter(([other]) => other !== tone)
        .flatMap(([, classes]): string[] => [...classes])
        .filter((token) => !(own as readonly string[]).includes(token));
      expect(tokens.filter((token) => others.includes(token))).toEqual([]);
      unmount();
    }
  });
});
