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
