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

import RentalsPage, { instant } from "./page";

type Query = Record<string, string | string[] | undefined>;

let queryRead = false;

/** The page's search parameters, noting when the page awaits them. */
function tracked(query: Query): Promise<Query> {
  const answer = Promise.resolve(query);
  return {
    then: (...args: Parameters<typeof answer.then>) => ((queryRead = true), answer.then(...args)),
  } as unknown as Promise<Query>;
}

function props(query: Query): PageProps<"/rentals"> {
  return { params: Promise.resolve({}), searchParams: tracked(query) };
}

// /rentals (US-1 AC-1, BR-1, BR-12; S8-AC-11): with the switch on a temporary redirect to the long-term search page
// that keeps the query as it came; with the switch off the not-found answer, the query never read.
describe("the /rentals route", () => {
  beforeEach(() => {
    flag.enabled = true;
    queryRead = false;
    vi.mocked(notFound).mockClear();
    vi.mocked(redirect).mockClear();
    vi.mocked(permanentRedirect).mockClear();
  });

  it("rentalsPage_switchOn_temporaryRedirectKeepsQuery", async () => {
    expect(instant).toBe(false);

    await expect(RentalsPage(props({ province: "48", ward: "20194", x: "1" }))).rejects.toThrow("redirect called");
    await expect(RentalsPage(props({ ward: ["20242", "20194"], sort: "rent-asc", page: "x" }))).rejects.toThrow(
      "redirect called",
    );
    await expect(RentalsPage(props({}))).rejects.toThrow("redirect called");

    // `redirect` with no type: a 307 from a page, so the next request keeps its method (a temporary move, BR-1).
    expect(vi.mocked(redirect).mock.calls).toEqual([
      ["/rentals/long-term?province=48&ward=20194&x=1"],
      ["/rentals/long-term?ward=20242&ward=20194&sort=rent-asc&page=x"],
      ["/rentals/long-term"],
    ]);
    expect(permanentRedirect).not.toHaveBeenCalled();
    expect(notFound).not.toHaveBeenCalled();
  });

  it("rentalsPage_switchOff_notFound", async () => {
    flag.enabled = false;

    await expect(RentalsPage(props({ province: "48" }))).rejects.toThrow("notFound called");

    expect(queryRead).toBe(false);
    expect(redirect).not.toHaveBeenCalled();
    expect(permanentRedirect).not.toHaveBeenCalled();
  });
});
