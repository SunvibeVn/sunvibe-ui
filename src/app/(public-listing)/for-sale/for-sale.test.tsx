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

import ForSaleNotFound, { metadata } from "./not-found";
import ForSalePage from "./page";

// /for-sale (listing-search E07-S8 spec 3.1, 3.8; BR-1, BR-12; E07S8-D16; S8-AC-26): no sale listing is shown in this
// slice, so the page always answers the not-found answer, the listing's words with "Tìm căn thuê" to the long-term
// search page after "Về trang chủ" only while the switch is on.
const TITLE = "Không tìm thấy tin đăng";

function linksOf(container: HTMLElement) {
  return Array.from(container.querySelectorAll("a"), (link) => [link.textContent, link.getAttribute("href")]);
}

describe("the /for-sale route", () => {
  afterEach(() => {
    flag.enabled = true;
    vi.mocked(notFound).mockClear();
  });

  it("forSalePage_alwaysNotFound", () => {
    for (const enabled of [true, false]) {
      flag.enabled = enabled;
      expect(() => ForSalePage(), String(enabled)).toThrow("notFound called");
    }
    expect(notFound).toHaveBeenCalledTimes(2);
  });

  it("forSaleNotFound_br6TextsAndSearchLinkWhenOn", () => {
    const on = render(<ForSaleNotFound />);
    expect(screen.getByRole("heading", { level: 1, name: TITLE }).closest('[lang="vi"]')).not.toBeNull();
    expect(linksOf(on.container)).toEqual([
      ["Về trang chủ", "/"],
      ["Tìm căn thuê", "/rentals/long-term"],
    ]);
    expect(on.container.querySelector("main")).toBeNull();
    expect(metadata.title).toBe(TITLE);
    on.unmount();

    flag.enabled = false;
    const off = render(<ForSaleNotFound />);
    expect(screen.getByRole("heading", { level: 1, name: TITLE })).toBeTruthy();
    expect(linksOf(off.container)).toEqual([["Về trang chủ", "/"]]);
  });
});
