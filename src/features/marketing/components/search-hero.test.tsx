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
