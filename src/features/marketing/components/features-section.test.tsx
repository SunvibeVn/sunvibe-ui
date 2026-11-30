import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { features } from "../data/content";
import { FeaturesSection } from "./features-section";

// Pin (design-system-foundation spec 6.4, U-27): the "#features" anchor and every text of the section (DSF-D12).
describe("FeaturesSection (pin)", () => {
  it("featuresSection_idAndTexts", () => {
    const { container } = render(<FeaturesSection />);

    const section = container.querySelector("section") as HTMLElement;
    expect(section.id).toBe("features");
    expect(within(section).getByText("AI at the core")).toBeTruthy();
    expect(within(section).getByRole("heading", { level: 2 }).textContent).toBe(
      "Renting, reimagined with intelligent automation",
    );
    expect(
      within(section).getByText(
        "Sunvibe replaces slow, manual leasing with AI that matches, automates, and responds, so landlords and tenants " +
          "can focus on what matters.",
      ),
    ).toBeTruthy();
    const articles = within(section).getAllByRole("article");
    expect(
      articles.map((article) => [
        within(article).getByRole("heading", { level: 3 }).textContent,
        article.querySelector("p")?.textContent,
      ]),
    ).toEqual(features.map((feature) => [feature.title, feature.description]));
    expect(screen.getAllByRole("article")).toHaveLength(3);
  });
});
