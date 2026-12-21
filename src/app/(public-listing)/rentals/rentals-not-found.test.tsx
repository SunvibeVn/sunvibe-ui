import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// The web switch, read through a getter so a test can turn it off; and Next's not-found answer, which throws as Next's
// does.
const { flag } = vi.hoisted(() => ({ flag: { enabled: true } }));
vi.mock("@/config/public-env", () => ({
  publicEnv: {
    get listingPublicReadEnabled() {
      return flag.enabled;
    },
  },
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  notFound: vi.fn(() => {
    throw new Error("notFound called");
  }),
}));

import { notFound } from "next/navigation";

import RentalsNotFound, { metadata } from "./not-found";
import ShortTermPage from "./short-term/page";

// The not-found answer of the /rentals pages (listing-search E07-S8 spec 3.1, 3.8; BR-1, BR-12; E07S8-D16; S8-AC-26,
// AC-27): the listing's not-found words (listing-detail BR-6), inside the group's site frame, with "Tìm căn thuê" to the
// search page after "Về trang chủ" only while the switch is on. /rentals/short-term always answers it.
const TITLE = "Không tìm thấy tin đăng";
const MESSAGE = "Đường dẫn có thể không đúng, hoặc tin không còn hiển thị trên Sunvibe.";

function linksOf(container: HTMLElement) {
  return Array.from(container.querySelectorAll("a"), (link) => [link.textContent, link.getAttribute("href")]);
}

describe("the /rentals not-found answer", () => {
  afterEach(() => {
    flag.enabled = true;
    vi.mocked(notFound).mockClear();
  });

  it("rentalsNotFound_switchOn_br6TextsAndSearchLink", () => {
    const { container } = render(<RentalsNotFound />);

    const heading = screen.getByRole("heading", { level: 1, name: TITLE });
    expect(heading.closest('[lang="vi"]')).not.toBeNull();
    expect(screen.getByText(MESSAGE)).toBeTruthy();
    expect(linksOf(container)).toEqual([
      ["Về trang chủ", "/"],
      ["Tìm căn thuê", "/rentals/long-term"],
    ]);
    expect(container.querySelector("main")).toBeNull();
    expect(metadata.title).toBe(TITLE);
  });

  it("rentalsNotFound_switchOff_noSearchLink", () => {
    flag.enabled = false;
    const { container } = render(<RentalsNotFound />);

    expect(screen.getByRole("heading", { level: 1, name: TITLE })).toBeTruthy();
    expect(linksOf(container)).toEqual([["Về trang chủ", "/"]]);
  });

  it("shortTermPage_alwaysNotFound", () => {
    for (const enabled of [true, false]) {
      flag.enabled = enabled;
      expect(() => ShortTermPage(), String(enabled)).toThrow("notFound called");
    }
    expect(notFound).toHaveBeenCalledTimes(2);
  });
});
