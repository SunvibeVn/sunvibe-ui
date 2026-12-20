import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const { default: messages } = await import("@/i18n/messages/vi.json");
  return {
    getTranslations: vi.fn(async (namespace: "Home") => createTranslator({ locale: "vi", messages, namespace })),
  };
});

import { HeroSection } from "./hero-section";

// The V9-19 hero (marketing-landing home V9-19 spec 2.1, AC-B2): the page's one h1 in two parts and the eyebrow.
describe("HeroSection", () => {
  it("heroSection_oneH1WithBothTitleParts", async () => {
    const { container } = render(await HeroSection());

    expect(container.querySelectorAll("h1")).toHaveLength(1);
    const title = screen.getByRole("heading", { level: 1 });
    expect(title.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "Tìm không gian phù hợp tại Đà Nẵng nhanh chóng và dễ dàng",
    );
    const parts = [...title.querySelectorAll("span")].map((part) => part.textContent);
    expect(parts).toEqual(["Tìm không gian phù hợp tại Đà Nẵng", "nhanh chóng và dễ dàng"]);
    expect(title.classList.contains("font-serif")).toBe(true);
  });

  it("heroSection_eyebrowText", async () => {
    render(await HeroSection());

    const hero = screen.getByRole("region", { name: "Khám phá không gian sống" });
    const eyebrow = within(hero).getByText("43space");
    expect(eyebrow.textContent).toBe("43space");
    expect(eyebrow.classList.contains("tracking-[0.18em]")).toBe(true);
    // The first photo is rendered on the server with its alt text (spec 2.1).
    expect(within(hero).getByRole("img").getAttribute("alt")).toBe(
      "Phòng khách căn hộ với ánh sáng tự nhiên và ban công nhìn ra thành phố",
    );
  });
});
