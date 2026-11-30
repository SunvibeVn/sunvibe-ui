import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  propertySearchTypes,
  searchAreas,
  searchPriceMaxOptions,
  searchPriceMinOptions,
} from "../data/content";
import { SearchHero, SignUpPrompt } from "./search-hero";

const optionPairs = (select: HTMLSelectElement) =>
  Array.from(select.options).map((option) => [option.value, option.textContent]);

// Pins (design-system-foundation spec 6.4, U-24, U-25): the search card keeps every field, value, order, default and
// behaviour (US-4 AC-2, owner 2026-11-29: "giữ lại form đó"); only its look changes.
describe("SearchHero (pins)", () => {
  it("searchHero_formFieldsValuesAndOrder", () => {
    render(<SearchHero />);

    const form = screen.getByRole("search") as HTMLFormElement;
    expect(form.tagName).toBe("FORM");
    expect(form.getAttribute("method")).toBe("get");
    expect(form.getAttribute("action")).toBe("/");

    const radios = within(form).getAllByRole("radio") as HTMLInputElement[];
    expect(radios.map((radio) => [radio.name, radio.value, radio.closest("label")?.textContent])).toEqual(
      propertySearchTypes.map((type) => ["type", type.value, type.label]),
    );
    expect(radios.map((radio) => radio.checked)).toEqual(radios.map((_, index) => index === 0));

    const area = within(form).getByLabelText("Location") as HTMLSelectElement;
    expect(area.id).toBe("search-area");
    expect(area.name).toBe("area");
    expect(area.options[0].disabled).toBe(true);
    expect(optionPairs(area)).toEqual([
      ["", "Select area"],
      ...searchAreas.map((option) => [option.value, option.label]),
    ]);
    expect(area.value).toBe("");

    const min = within(form).getByLabelText("Price") as HTMLSelectElement;
    expect(min.name).toBe("minPrice");
    expect(optionPairs(min)).toEqual([["", "Min"], ...searchPriceMinOptions.map((option) => [option.value, option.label])]);
    expect(min.value).toBe("");

    const max = within(form).getByRole("combobox", { name: "Maximum price" }) as HTMLSelectElement;
    expect(max.getAttribute("aria-label")).toBe("Maximum price");
    expect(max.name).toBe("maxPrice");
    expect(optionPairs(max)).toEqual([["", "Max"], ...searchPriceMaxOptions.map((option) => [option.value, option.label])]);
    expect(max.value).toBe("");

    expect(within(form).getAllByRole("combobox")).toEqual([area, min, max]);
  });

  it("searchHero_submitButton", () => {
    render(<SearchHero />);

    const form = screen.getByRole("search");
    const buttons = within(form).getAllByRole("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0].getAttribute("type")).toBe("submit");
    expect(within(form).getByRole("button", { name: "Search" })).toBe(buttons[0]);
  });

  it("signUpPrompt_textAndLinks", () => {
    const { container } = render(<SignUpPrompt />);

    expect(container.textContent).toBe("Find the right home faster: sign up or log in");
    expect(screen.getByRole("link", { name: "sign up" }).getAttribute("href")).toBe("/sign-up");
    expect(screen.getByRole("link", { name: "log in" }).getAttribute("href")).toBe("/login");
  });
});

const classTokens = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
const ancestor = (element: Element, levels: number) => {
  let current: Element = element;
  for (let level = 0; level < levels; level += 1) current = current.parentElement as Element;
  return current;
};

// design-system-foundation spec 4.5 "200% zoom", 4.9 "Home": only the search card's look changes (US-4 AC-2).
describe("SearchHero on the 43Space standard", () => {
  it("searchHero_typeLabelsShowFocus", () => {
    render(<SearchHero />);

    for (const radio of within(screen.getByRole("search")).getAllByRole("radio")) {
      const label = radio.nextElementSibling as HTMLElement;
      expect(radio.closest("label")?.contains(label)).toBe(true);
      expect(classTokens(label)).toEqual(
        expect.arrayContaining(["peer-focus-visible:outline-2", "peer-focus-visible:outline-focus", "peer-checked:bg-primary"]),
      );
    }
  });

  it("searchHero_controlsKeepTheir44px", () => {
    render(<SearchHero />);

    const selects = within(screen.getByRole("search")).getAllByRole("combobox");
    expect(selects).toHaveLength(3);
    for (const select of selects) expect(classTokens(select)).toEqual(expect.arrayContaining(["min-h-11", "px-3", "py-2"]));
    expect(classTokens(selects[0])).toContain("pl-9");
    expect(classTokens(screen.getByRole("button", { name: "Search" }))).toEqual(
      expect.arrayContaining(["h-11", "w-full", "px-8!", "sm:w-11", "sm:px-0!"]),
    );
  });

  it("searchHero_locationOwnRowFromSmToLg", () => {
    const { container } = render(<SearchHero />);

    const locationWrapper = ancestor(container.querySelector("#search-area") as Element, 2);
    const row = locationWrapper.parentElement as HTMLElement;
    expect(row.contains(screen.getByRole("button", { name: "Search" }))).toBe(true);
    expect(classTokens(row)).toEqual(expect.arrayContaining(["sm:flex-row", "sm:flex-wrap", "lg:flex-nowrap"]));
    expect(classTokens(locationWrapper)).toEqual(expect.arrayContaining(["sm:basis-full", "lg:basis-0"]));
    const priceGrid = ancestor(container.querySelector("#search-price-min") as Element, 2);
    expect(classTokens(priceGrid)).toEqual(expect.arrayContaining(["sm:flex-1", "lg:w-[16.5rem]", "lg:flex-none"]));
    expect(classTokens(priceGrid)).not.toContain("sm:w-[16.5rem]");
  });
});
