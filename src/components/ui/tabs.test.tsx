import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Tabs } from "./tabs";

const ITEMS = [
  { href: "/workspace/leads?tab=mine", label: "My Leads", current: true },
  { href: "/workspace/leads?tab=all", label: "All Leads", current: false },
  { href: "/workspace/leads?tab=closed", label: "Closed", current: false },
];

// Pin (design-system-foundation spec 6.4): the landmark, the links and the current marker of every tab bar.
describe("Tabs (pin)", () => {
  it("tabs_currentItemMarked", () => {
    render(<Tabs items={ITEMS} label="Lead lists" />);

    const nav = screen.getByRole("navigation", { name: "Lead lists" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual(
      ITEMS.map((item) => [item.label, item.href]),
    );
    expect(links.map((link) => link.getAttribute("aria-current"))).toEqual(["page", null, null]);
  });
});
