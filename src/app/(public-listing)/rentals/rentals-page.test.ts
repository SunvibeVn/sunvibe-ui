import { readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

// The route's exports only, nothing rendered (listing-search E07-S8 spec 3.1; E07S8-D1, P10). The edges are replaced:
// the web switch and Next's answers.
const { flag } = vi.hoisted(() => ({ flag: { enabled: true } }));

vi.mock("@/config/public-env", () => ({
  publicEnv: {
    get listingPublicReadEnabled() {
      return flag.enabled;
    },
  },
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("notFound called");
  }),
  redirect: vi.fn(() => {
    throw new Error("redirect called");
  }),
  permanentRedirect: vi.fn(() => {
    throw new Error("permanentRedirect called");
  }),
}));

import { notFound, permanentRedirect, redirect } from "next/navigation";

import RentalsPage from "./page";

// /rentals (US-1 AC-1, BR-1, BR-12; S8-AC-11): with the switch on a temporary redirect to the long-term search page,
// without the query; with it off the not-found answer; both during the prerender.
describe("the /rentals route", () => {
  beforeEach(() => {
    flag.enabled = true;
    vi.mocked(notFound).mockClear();
    vi.mocked(redirect).mockClear();
    vi.mocked(permanentRedirect).mockClear();
  });

  it("rentalsPage_switchOn_temporaryRedirectWithoutQuery", () => {
    // The page takes nothing of the request, so it is decided during the prerender: a real 307 (`redirect` without a type).
    expect(RentalsPage).toHaveLength(0);
    expect(readFileSync(new URL("./page.tsx", import.meta.url), "utf8")).not.toContain("searchParams");
    expect(() => RentalsPage()).toThrow("redirect called");
    expect(vi.mocked(redirect).mock.calls).toEqual([["/rentals/long-term"]]);
    expect(permanentRedirect).not.toHaveBeenCalled();
    expect(notFound).not.toHaveBeenCalled();
  });

  it("rentalsPage_switchOff_notFound", () => {
    flag.enabled = false;

    expect(() => RentalsPage()).toThrow("notFound called");

    expect(redirect).not.toHaveBeenCalled();
    expect(permanentRedirect).not.toHaveBeenCalled();
  });
});
