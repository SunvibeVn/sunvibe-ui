import { beforeEach, describe, expect, it, vi } from "vitest";

// The route's exports only, nothing rendered (listing-detail E07-S3 spec E07S3-D15, D22, E07S3-PL8). The edges are
// replaced: the web switch and the contact, Next's not-found answer, the feature's section and the server translator
// (the vi messages).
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
}));
vi.mock("@/features/listing-detail", () => ({ TrustPolicySection: vi.fn() }));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const { default: messages } = await import("@/i18n/messages/vi.json");
  return {
    getTranslations: async (namespace: "ListingDetail") => createTranslator({ locale: "vi", messages, namespace }),
  };
});

import { notFound } from "next/navigation";

import type { ListingCompanyContact } from "@/config/public-env";
import { siteConfig } from "@/config/site";
import { TrustPolicySection } from "@/features/listing-detail";
import messages from "@/i18n/messages/vi.json";

import TrustPolicyPage, { ensureStatic, generateMetadata } from "./page";

describe("the trust policy route (listing-detail E07-S3 spec E07S3-D15)", () => {
  beforeEach(() => {
    flag.enabled = true;
    flag.contact = null;
    vi.mocked(notFound).mockClear();
  });

  it("trustPolicyPage_switchOff_notFound", async () => {
    flag.enabled = false;

    // E07S3-PL8: the head of the root not-found answer, and nothing else (no canonical, share card or robots).
    await expect(generateMetadata()).resolves.toEqual({ title: messages.NotFound.title });
    expect(messages.NotFound.title).toBe("Không tìm thấy trang");
    expect(notFound).not.toHaveBeenCalled();

    await expect(TrustPolicyPage()).rejects.toThrow("notFound called");
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it("trustPolicyPage_metadata_canonicalNoRobots", async () => {
    const metadata = await generateMetadata();

    const title = "Chính sách niềm tin";
    const description = "Những điều 43space kiểm tra và chưa kiểm tra trên mỗi tin cho thuê.";
    // A relative title: the root template adds the site's suffix (E07S3-D22). The share card names the site by
    // siteConfig.metadataName, never a literal.
    expect(metadata.title).toBe(title);
    expect(String(metadata.title)).not.toContain(" | ");
    expect(metadata.robots).toBeUndefined();
    expect(metadata).toEqual({
      title,
      description,
      alternates: { canonical: "/trust-policy" },
      openGraph: {
        type: "website",
        siteName: siteConfig.metadataName,
        locale: siteConfig.locale,
        title,
        description,
        images: ["/opengraph-image.jpg"],
      },
      twitter: { card: "summary_large_image", title, description, images: ["/twitter-image.jpg"] },
    });
  });

  it("trustPolicyPage_switchOn_staticSectionWithContact", async () => {
    expect(ensureStatic).toBe("navigation");

    const page = await TrustPolicyPage();

    expect(notFound).not.toHaveBeenCalled();
    const section = page.props.children;
    expect(section.type).toBe(TrustPolicySection);
    expect(section.props.contact).toBeNull();
    expect(section.props.t("trustPolicy.title")).toBe("Chính sách niềm tin");
  });

  it("trustPolicyPage_contactSet_sectionGetsConfiguredContact: with the company contact set, TrustPolicySection gets that contact (listing-detail US-4 AC-2, SV-371 item 1)", async () => {
    const contact: ListingCompanyContact = { channel: "0236 3 888 999", hours: "8:00 - 20:00", telOrNull: null };
    flag.contact = contact;

    const page = await TrustPolicyPage();

    expect(notFound).not.toHaveBeenCalled();
    const section = page.props.children;
    expect(section.type).toBe(TrustPolicySection);
    expect(section.props.contact).toBe(contact);
  });
});
