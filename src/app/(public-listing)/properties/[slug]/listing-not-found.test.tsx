import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import ListingNotFound, { metadata } from "./not-found";

// The not-found answer of a listing page (listing-detail E07-S1 spec BR-6, E07S1-D11): the listing's own words, inside
// the group's site frame, whose SiteShell holds the page's one `main`.
describe("the listing page's not-found answer", () => {
  it("listingNotFound_br6Texts_noSecondMain", () => {
    const { container } = render(<ListingNotFound />);

    const heading = screen.getByRole("heading", { level: 1, name: "Không tìm thấy tin đăng" });
    expect(heading.closest('[lang="vi"]')).not.toBeNull();
    expect(screen.getByText("Đường dẫn có thể không đúng, hoặc tin không còn hiển thị trên Sunvibe.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Về trang chủ" }).getAttribute("href")).toBe("/");
    expect(container.querySelector("main")).toBeNull();
  });

  it("listingNotFound_metadataTitle", () => {
    expect(metadata.title).toBe("Không tìm thấy tin đăng");
  });
});
