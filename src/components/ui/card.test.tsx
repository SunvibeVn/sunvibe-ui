import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Card } from "./card";

const classTokens = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
const PADDING = /^(sm:)?p[xytrbl]?-/;

// design-system-foundation spec 4.6 "Card", DSF-D9, DSF-S6: hover and focus only when the whole card is a link.
describe("Card", () => {
  it("card_plain_noInteractiveStates", () => {
    const { container } = render(
      <Card as="section">
        <h3>Search</h3>
      </Card>,
    );

    const card = container.firstElementChild as HTMLElement;
    expect(card.tagName).toBe("SECTION");
    expect(screen.queryByRole("link")).toBeNull();
    expect(classTokens(card).filter((token) => /^(hover|focus|focus-visible|group-hover):|^cursor-/.test(token))).toEqual([]);
    expect(classTokens(card)).toEqual(expect.arrayContaining(["rounded-card", "border", "border-line", "text-ink"]));
  });

  it("card_linked_wholeCardIsOneLink", () => {
    const { container } = render(
      <Card as="li" href="/listings/td-1" className="col-span-2">
        <h3>Apartment in Hai Chau</h3>
        <p>2 bedrooms</p>
      </Card>,
    );

    const outer = container.firstElementChild as HTMLElement;
    expect(outer.tagName).toBe("LI");
    expect(classTokens(outer)).toEqual(["col-span-2"]);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe("/listings/td-1");
    expect(links[0].textContent).toBe("Apartment in Hai Chau2 bedrooms");
    expect(classTokens(links[0])).toEqual(
      expect.arrayContaining([
        "rounded-card",
        "border-line",
        "hover:border-ink",
        "focus-visible:outline-2",
        "focus-visible:outline-offset-2",
        "focus-visible:outline-focus",
      ]),
    );
  });

  it("card_reducedMotion", () => {
    render(<Card href="/listings/td-1">Listing</Card>);

    const tokens = classTokens(screen.getByRole("link"));
    expect(tokens).toEqual(expect.arrayContaining(["transition-colors", "motion-reduce:transition-none"]));
    expect(tokens.filter((token) => /(^|:)-?(translate|scale|rotate)-/.test(token))).toEqual([]);
  });

  it("card_tileRadiusAndShadowOption", () => {
    const { container } = render(<Card radius="tile" shadow="card">Listing</Card>);
    const tokens = classTokens(container.firstElementChild!);
    expect(tokens).toEqual(expect.arrayContaining(["rounded-tile", "shadow-card"]));
    expect(tokens).not.toContain("rounded-card");
    expect(tokens).not.toContain("shadow-raised");
  });

  it("card_tonePaddingAndElevationExclusive", () => {
    const plain = classTokens(render(<Card>Default</Card>).container.firstElementChild as HTMLElement);
    expect(plain).toEqual(expect.arrayContaining(["bg-surface", "p-4", "sm:p-5", "text-ink"]));
    expect(plain).not.toContain("bg-surface-muted");
    expect(plain.filter((token) => token.startsWith("shadow-"))).toEqual([]);

    const muted = classTokens(render(<Card tone="muted">Muted</Card>).container.firstElementChild as HTMLElement);
    expect(muted).toContain("bg-surface-muted");
    expect(muted).not.toContain("bg-surface");

    const large = classTokens(render(<Card padding="lg">Large</Card>).container.firstElementChild as HTMLElement);
    expect(large).toEqual(expect.arrayContaining(["p-6", "sm:p-8"]));
    expect(large.filter((token) => token === "p-4" || token === "sm:p-5")).toEqual([]);

    const flat = classTokens(render(<Card padding="none">None</Card>).container.firstElementChild as HTMLElement);
    expect(flat.filter((token) => PADDING.test(token))).toEqual([]);

    const raised = classTokens(render(<Card raised>Raised</Card>).container.firstElementChild as HTMLElement);
    expect(raised).toContain("shadow-raised");

    const placed = classTokens(render(<Card className="mt-4 lg:mt-10">Placed</Card>).container.firstElementChild as HTMLElement);
    expect(placed).toEqual(expect.arrayContaining(["mt-4", "lg:mt-10", "rounded-card"]));
  });

  // HOME-V9 (marketing-landing home V9-19 spec 2.5): the listing tiles of one grid row share its height.
  it("card_fill_fillsItsCell", () => {
    const linked = render(
      <Card href="/properties/x" fill>
        Linked
      </Card>,
    );
    const outer = linked.container.firstElementChild as HTMLElement;
    expect(classTokens(outer)).toContain("h-full");
    expect(classTokens(screen.getByRole("link"))).toContain("h-full");
    linked.unmount();

    const plain = render(<Card fill>Plain</Card>);
    expect(classTokens(plain.container.firstElementChild as HTMLElement)).toContain("h-full");
    plain.unmount();

    const usual = render(<Card href="/properties/x">Usual</Card>);
    expect(classTokens(usual.container.firstElementChild as HTMLElement)).not.toContain("h-full");
    expect(classTokens(screen.getByRole("link"))).not.toContain("h-full");
  });
});
