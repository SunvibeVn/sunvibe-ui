"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { startTransition, useEffect, useRef } from "react";

import { SiteErrorPanel } from "@/components/layout/site-error-panel";

type SearchErrorProps = { error: Error & { digest?: string }; retry: () => void; reset: () => void };

/**
 * The failure answer of the search page (listing-search E07-S8 spec 3.3, 3.4; BR-9; E07S8-D5): any failed read, a 429
 * included, ends here, inside a 200 with `noindex` (ADR-012 D12-14), never as "no listing" and with no list, count or
 * order. It renders inside the group's site frame, asks search engines not to index it and never shows the thrown error.
 * Nothing here imports the feature's server code.
 *
 * It answers one address. Next ends an error page when the path changes, and Back from a failed search changes the query
 * alone (US-6 AC-2), so the page ends itself then: `reset` shows what the router holds for the new address and, unlike
 * `retry`, starts no read of its own. As a transition, so this page stays until that content is ready.
 */
export default function SearchError({ retry, reset }: SearchErrorProps) {
  const t = useTranslations("ListingDetail");
  const query = useSearchParams().toString();
  const failedQuery = useRef(query);

  useEffect(() => {
    if (failedQuery.current === query) return;
    failedQuery.current = query;
    startTransition(reset);
  }, [query, reset]);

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
