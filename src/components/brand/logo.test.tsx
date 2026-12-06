import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { siteConfig } from "@/config/site";

import { Logo } from "./logo";

const classTokens = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
/** next/image writes the path into the `url` parameter of its `src`. */
const decodedSrc = (image: Element) => decodeURIComponent(image.getAttribute("src") ?? "");

// A class that would filter, shadow, ring, border, round or crop the owner's image (BR-3).
const ALTERING = /^(filter|blur|drop-shadow|shadow|ring|border|rounded|brightness|contrast|grayscale|invert|saturate|sepia|hue-rotate|opacity|object-)/;

// design-system-foundation spec 4.7, DSF-S7: the owner's white image on the brand surface only, the name as text
// elsewhere, and never the Sunvibe image.
describe("Logo", () => {
  it("logo_brandTone_ownersImageScaledOnly", () => {
    const { container, unmount } = render(<Logo tone="brand" />);
    const image = container.querySelector("img") as HTMLImageElement;
    expect(decodedSrc(image)).toContain(siteConfig.logo);
    expect(image.getAttribute("width")).toBe("640");
    expect(image.getAttribute("height")).toBe("223");
    expect(image.getAttribute("alt")).toBe("43Space");
    const tokens = classTokens(image);
    expect(tokens).toEqual(expect.arrayContaining(["h-8", "w-auto"]));
    expect(tokens).not.toContain("h-9");
    expect(tokens.filter((token) => /^w-/.test(token))).toEqual(["w-auto"]);
    expect(tokens.filter((token) => ALTERING.test(token))).toEqual([]);
    unmount();

    const large = render(<Logo tone="brand" size="lg" />);
    const largeTokens = classTokens(large.container.querySelector("img") as HTMLImageElement);
    expect(largeTokens).toContain("h-9");
    expect(largeTokens).not.toContain("h-8");
  });

  it("logo_brandTone_forcedColorsSwapsImageForName", () => {
    const { container } = render(<Logo tone="brand" />);

    expect(classTokens(container.querySelector("img") as HTMLImageElement)).toContain("forced-colors:hidden");
    const names = Array.from(container.querySelectorAll("span")).filter(
      (span) => span.childElementCount === 0 && span.textContent === "43Space",
    );
    expect(names).toHaveLength(1);
    expect(classTokens(names[0])).toEqual(expect.arrayContaining(["hidden", "forced-colors:inline"]));
  });

  it("logo_textTones_nameWithoutImage", () => {
    const dark = render(<Logo tone="dark" />);
    expect(dark.container.querySelector("img")).toBeNull();
    const darkName = screen.getByText("43Space");
    expect(classTokens(darkName)).toContain("text-brand");
    expect(classTokens(darkName)).not.toContain("text-ink-inverse");
    expect(classTokens(darkName)).toContain("text-heading");
    expect(classTokens(darkName)).not.toContain("text-title");
    dark.unmount();

    const light = render(<Logo tone="light" />);
    expect(light.container.querySelector("img")).toBeNull();
    const lightName = screen.getByText("43Space");
    expect(classTokens(lightName)).toContain("text-ink-inverse");
    expect(classTokens(lightName)).not.toContain("text-brand");
    light.unmount();

    render(<Logo compactBelowSm />);
    const compact = classTokens(screen.getByText("43Space"));
    expect(compact).toEqual(expect.arrayContaining(["text-title", "sm:text-heading"]));
    expect(compact).not.toContain("text-heading");
  });

  it("logo_noTone_showsTheSunvibeImage", () => {
    for (const tone of ["brand", "dark", "light"] as const) {
      const { container, unmount } = render(<Logo tone={tone} />);
      const images = Array.from(container.querySelectorAll("img"));
      expect(images.filter((image) => decodedSrc(image).includes("sunvibe-logo"))).toEqual([]);
      unmount();
    }
  });
});
