"use client";

import { useTranslations } from "next-intl";

import { SiteErrorPanel } from "@/components/layout/site-error-panel";

/**
 * The failure answer of the search page (listing-search E07-S8 spec 3.3, 3.4; BR-9; E07S8-D5): any failed read, a 429
 * included, ends here, inside a 200 with `noindex` (ADR-012 D12-14), never as "no listing" and with no list, count or
 * order. It renders inside the group's site frame, asks search engines not to index it and never shows the thrown error.
 * Nothing here imports the feature's server code.
 */
export default function SearchError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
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
