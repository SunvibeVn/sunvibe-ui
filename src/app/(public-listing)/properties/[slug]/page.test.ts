import { readdirSync, readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

// The route's exports only, nothing rendered (listing-detail E07-S1 spec U-12 and the order of E07S1-D11). The edges are
// replaced: the web switch, Next's answers, the feature's server code and the server translator.
const { flag } = vi.hoisted(() => ({ flag: { enabled: true, contact: null as ListingCompanyContact | null } }));

vi.mock("@/config/public-env", () => ({
  publicEnv: {
    get listingPublicReadEnabled() {
      return flag.enabled;
    },
    get listingCompanyContact() {
      return flag.contact;
    },
  },
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("notFound called");
  }),
  permanentRedirect: vi.fn(() => {
    throw new Error("permanentRedirect called");
  }),
}));
vi.mock("@/features/listing-detail", () => ({
  decideListingPage: vi.fn(),
  lookupListing: vi.fn(),
  listingMetadata: vi.fn(),
  ListingSummarySection: vi.fn(),
  ListingTermsSection: vi.fn(),
  ListingDescriptionSection: vi.fn(),
  ListingChecksSection: vi.fn(),
  ListingContactPanel: vi.fn(),
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn() }));

import { notFound, permanentRedirect } from "next/navigation";
import type { ReactElement } from "react";

import type { ListingCompanyContact } from "@/config/public-env";
import {
  decideListingPage,
  ListingContactPanel,
  listingMetadata,
  lookupListing,
  type PublicListing,
} from "@/features/listing-detail";

import ListingPage, { ensureStatic, generateMetadata, generateStaticParams, instant } from "./page";

type ListingPageProps = PageProps<"/properties/[slug]">;
type SlugParams = Awaited<ListingPageProps["params"]>;

let paramsRead = false;

/** The route's params, noting when the page or its metadata awaits them. */
class TrackedParams extends Promise<SlugParams> {
  override then<TResult1 = SlugParams, TResult2 = never>(
    onFulfilled?: ((value: SlugParams) => TResult1 | PromiseLike<TResult1>) | null,
    onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    paramsRead = true;
    return super.then(onFulfilled, onRejected);
  }
}

function props(): ListingPageProps {
  return {
    params: new TrackedParams((resolve) => resolve({ slug: "td-2222-2222" })),
    searchParams: Promise.resolve({}),
  };
}

/** The size a JPEG file states in its frame header (SOF0 to SOF2). */
function jpegSize(file: Buffer): { width: number; height: number } {
  for (let at = 2; at < file.length; at += 2 + file.readUInt16BE(at + 2)) {
    const marker = file[at + 1];
    if (marker >= 0xc0 && marker <= 0xc2) return { width: file.readUInt16BE(at + 7), height: file.readUInt16BE(at + 5) };
  }
  throw new Error("no frame header");
}

describe("the listing route (listing-detail E07-S1 spec E07S1-D11, E07S1-P4, E07S1-P9)", () => {
  beforeEach(() => {
    flag.enabled = true;
    flag.contact = null;
    paramsRead = false;
    vi.mocked(notFound).mockClear();
    vi.mocked(permanentRedirect).mockClear();
    vi.mocked(decideListingPage).mockReset();
    vi.mocked(lookupListing).mockReset();
  });

  it("listingRoute_segmentConfig_staticLevelInstantOffPlaceholder", () => {
    expect(ensureStatic).toBe("navigation");
    expect(instant).toBe(false);
    expect(generateStaticParams()).toEqual([{ slug: "placeholder" }]);
  });

  it("listingRoute_noLoadingFile", () => {
    // A loading file would start the stream before the status is decided (public-read.mdc, ADR-012).
    const files = readdirSync(new URL("../..", import.meta.url), { recursive: true, encoding: "utf8" }).map((file) =>
      file.replaceAll("\\", "/"),
    );
    expect(files).toContain("properties/[slug]/page.tsx");
    expect(files.filter((file) => /(^|\/)loading\.(tsx|ts|jsx|js)$/.test(file))).toEqual([]);
  });

  it("listingPage_switchOff_notFoundBeforeParams", async () => {
    flag.enabled = false;

    await expect(ListingPage(props())).rejects.toThrow("notFound called");

    expect(paramsRead).toBe(false);
    expect(decideListingPage).not.toHaveBeenCalled();
    expect(lookupListing).not.toHaveBeenCalled();
  });

  it("listingMetadata_switchOff_notFoundTitleBeforeParams", async () => {
    flag.enabled = false;

    await expect(generateMetadata(props())).resolves.toEqual({ title: "Không tìm thấy tin đăng" });

    expect(paramsRead).toBe(false);
    expect(notFound).not.toHaveBeenCalled();
    expect(decideListingPage).not.toHaveBeenCalled();
    expect(lookupListing).not.toHaveBeenCalled();
  });

  it("listingMetadata_notFound_titleOnlyNeverNotFound", async () => {
    vi.mocked(decideListingPage).mockResolvedValue({ kind: "not-found" });

    await expect(generateMetadata(props())).resolves.toEqual({ title: "Không tìm thấy tin đăng" });

    expect(paramsRead).toBe(true);
    expect(decideListingPage).toHaveBeenCalledWith({ enabled: true, segment: "td-2222-2222", lookup: lookupListing });
    expect(notFound).not.toHaveBeenCalled();
  });

  it("listingMetadata_shown_siteShareImagesAsTheirFiles: a shown listing's share images are the site's files, with the size and the text those files hold (spec G-2, BR-8, SV-350)", async () => {
    vi.mocked(decideListingPage).mockResolvedValue({ kind: "show", listing: { code: "TD-7K3M-Q9TX" } as PublicListing });
    vi.mocked(listingMetadata).mockReturnValue({ title: "T", description: "D", canonicalPath: "/properties/x" });

    const metadata = await generateMetadata(props());

    for (const [name, images] of [
      ["opengraph-image", metadata.openGraph?.images],
      ["twitter-image", metadata.twitter?.images],
    ] as const) {
      const size = jpegSize(readFileSync(`src/app/${name}.jpg`));
      const alt = readFileSync(`src/app/${name}.alt.txt`, "utf8").trim();
      expect(images).toEqual([{ url: `/${name}.jpg`, ...size, alt }]);
    }
  });

  it("listingRoute_redirect_permanentToCanonical", async () => {
    const path = "/properties/can-ho-td-2222-2222";
    vi.mocked(decideListingPage).mockResolvedValue({ kind: "redirect", path });

    await expect(ListingPage(props())).rejects.toThrow("permanentRedirect called");
    await expect(generateMetadata(props())).rejects.toThrow("permanentRedirect called");

    expect(vi.mocked(permanentRedirect).mock.calls).toEqual([[path], [path]]);
    expect(notFound).not.toHaveBeenCalled();
  });

  it("listingPage_shown_contactPanelGetsConfiguredContactAndCode: a shown listing gives ListingContactPanel the configured company contact and its code (listing-detail US-4 AC-2, AC-5, SV-371 item 1)", async () => {
    const listing = { code: "TD-7K3M-Q9TX" } as PublicListing;
    const contact: ListingCompanyContact = { channel: "0236 3 888 999", hours: "8:00 - 20:00", telOrNull: "02363888999" };
    flag.contact = contact;
    vi.mocked(decideListingPage).mockResolvedValue({ kind: "show", listing });

    const page = await ListingPage(props());

    const children = page.props.children as ReactElement<{ code?: string; contact?: ListingCompanyContact | null }>[];
    const panels = children.filter((child) => child.type === ListingContactPanel);
    expect(panels).toHaveLength(1);
    expect(panels[0].props.contact).toBe(contact);
    expect(panels[0].props.code).toBe(listing.code);
    expect(notFound).not.toHaveBeenCalled();
  });
});
