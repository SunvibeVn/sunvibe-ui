import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// The web switch, read through a getter so a test can turn it off; on by default, as in a test run without the mock.
const { flag } = vi.hoisted(() => ({ flag: { enabled: true } }));
vi.mock("@/config/public-env", () => ({
  publicEnv: {
    get listingPublicReadEnabled() {
      return flag.enabled;
    },
  },
}));

import ListingNotFound, { metadata } from "./not-found";

// The not-found answer of a listing page (listing-detail E07-S1 spec BR-6, E07S1-D11): the listing's own words, inside
// the group's site frame, whose SiteShell holds the page's one `main`.
describe("the listing page's not-found answer", () => {
  it("listingNotFound_br6Texts_noSecondMain", () => {
    const { container } = render(<ListingNotFound />);

    const heading = screen.getByRole("heading", { level: 1, name: "Không tìm thấy tin đăng" });
    expect(heading.closest('[lang="vi"]')).not.toBeNull();
    expect(screen.getByText("Đường dẫn có thể không đúng, hoặc tin không còn hiển thị trên 43space.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Về trang chủ" }).getAttribute("href")).toBe("/");
    expect(container.querySelector("main")).toBeNull();
  });

  it("listingNotFound_metadataTitle", () => {
    expect(metadata.title).toBe("Không tìm thấy tin đăng");
  });

  // listing-search E07-S8 spec 3.8 (E07S8-D16; S8-AC-31): "Tìm căn thuê" to the search page after "Về trang chủ", only
  // while the switch is on. The file reads only the build-time switch, never the request, so the detail route stays as
  // static as it is.
  describe("the search link", () => {
    afterEach(() => {
      flag.enabled = true;
    });

    it("listingNotFound_switchOn_searchLink", () => {
      const on = render(<ListingNotFound />);
      expect(screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
        ["Về trang chủ", "/"],
        ["Tìm căn thuê", "/rentals/long-term"],
      ]);
      on.unmount();

      flag.enabled = false;
      render(<ListingNotFound />);
      expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(["Về trang chủ"]);
      expect(screen.queryByText("Tìm căn thuê")).toBeNull();

      // The folder from this file's path: Vite turns a literal `new URL(".", import.meta.url)` into an http asset URL.
      const source = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "not-found.tsx"), "utf8");
      expect(source).not.toMatch(/next\/headers|headers\(|cookies\(|searchParams|connection\(|params/);
    });
  });
});
