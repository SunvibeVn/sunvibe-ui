"use client";

import { useTranslations } from "next-intl";

import { SiteErrorPanel } from "@/components/layout/site-error-panel";

/**
 * The failure answer of a listing page (listing-detail E07-S1 spec U-5, BR-6): any failed read, a 429 included, ends
 * here with the status 500, never as "no listing". It renders inside the group's site frame, asks search engines not
 * to index it and never shows the thrown error. Nothing here imports the feature's server code.
 */
export default function ListingError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const t = useTranslations("ListingDetail");
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-16 sm:px-6">
      <meta name="robots" content="noindex" />
      <SiteErrorPanel
        texts={{ title: t("error.title"), message: t("error.message"), retry: t("error.retry"), home: t("error.home") }}
        retry={retry}
        lang="vi"
      />
    </div>
  );
}
