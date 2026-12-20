import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const { default: messages } = await import("@/i18n/messages/vi.json");
  return {
    getTranslations: vi.fn(async (namespace: "Home") => createTranslator({ locale: "vi", messages, namespace })),
  };
});

import { ServiceSection } from "./service-section";

// The service band (marketing-landing home V9-19 spec 2.3, AC-B5; texts confirmed by the owner, OP-8).
describe("ServiceSection", () => {
  it("serviceSection_titleAndThreeItems", async () => {
    render(await ServiceSection());

    const title = screen.getByRole("heading", { level: 2, name: "Đồng hành cùng bạn." });
    const section = title.closest("section");
    expect(section?.id).toBe("home-service");
    const items = [...(section?.querySelectorAll("li") ?? [])].map((item) => [
      item.querySelector("strong")?.textContent,
      item.querySelector("strong + *")?.textContent,
    ]);
    expect(items).toEqual([
      ["Khảo sát thực tế", "Thông tin rõ ràng trước khi xem nhà."],
      ["Hỗ trợ xem nhà", "Đội ngũ 43space hỗ trợ đặt lịch."],
      ["Hỗ trợ thủ tục thuê", "Đồng hành cùng bạn trong quá trình thuê nhà."],
    ]);
  });

  it("serviceSection_iconsDecorative", async () => {
    const { container } = render(await ServiceSection());

    const icons = [...container.querySelectorAll("svg")];
    expect(icons).toHaveLength(3);
    for (const icon of icons) {
      expect(icon.getAttribute("aria-hidden")).toBe("true");
      expect(icon.getAttribute("stroke-width")).toBe("1.6");
      expect(icon.classList.contains("text-accent")).toBe(true);
    }
    expect(within(container).queryAllByRole("img")).toHaveLength(0);
  });

  it("serviceSection_noSunvibeText", async () => {
    const { container } = render(await ServiceSection());

    expect(container.textContent).not.toMatch(/sunvibe/i);
  });
});
