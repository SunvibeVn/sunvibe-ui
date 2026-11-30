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

const classTokens = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
const OTHER_ITEM = ["border-transparent", "text-ink-muted", "hover:border-line-strong", "hover:text-ink"];
const isViolet = (token: string) => token.includes("violet-");

// design-system-foundation spec 4.6 "Tabs", BR-14 DSF-D19, DSF-S23: the workspace keeps the owner's violet current tab
// (owner 2026-10-22, decision 4); other pages use the standard's brand look.
describe("Tabs variants", () => {
  it("tabs_workspaceVariant_keepsTheOwnersVioletCurrent", () => {
    render(<Tabs items={ITEMS} label="Lead lists" variant="workspace" />);

    const [current, ...others] = screen.getAllByRole("link");
    const tokens = classTokens(current);
    expect(tokens).toEqual(expect.arrayContaining(["border-violet-600", "text-violet-700"]));
    expect(tokens.filter((token) => [...OTHER_ITEM, "border-brand", "text-brand"].includes(token))).toEqual([]);
    for (const other of others) {
      const otherTokens = classTokens(other);
      expect(otherTokens).toEqual(expect.arrayContaining(OTHER_ITEM));
      expect(otherTokens.filter((token) => token === "border-brand" || token === "text-brand" || isViolet(token))).toEqual([]);
    }
    for (const link of [current, ...others]) {
      expect(classTokens(link)).toContain("focus-visible:outline-focus");
      expect(classTokens(link).filter((token) => token.startsWith("focus-visible:outline-") && isViolet(token))).toEqual([]);
    }
  });

  it("tabs_standardVariant_currentUsesTheBrand", () => {
    render(<Tabs items={ITEMS} label="Account lists" />);

    const [current, ...others] = screen.getAllByRole("link");
    const tokens = classTokens(current);
    expect(tokens).toEqual(expect.arrayContaining(["border-brand", "text-brand"]));
    expect(tokens.filter((token) => OTHER_ITEM.includes(token) || isViolet(token))).toEqual([]);
    for (const other of others) {
      expect(
        classTokens(other).filter((token) => token === "border-brand" || token === "text-brand" || isViolet(token)),
      ).toEqual([]);
    }
  });
});
