import { Card } from "@/components/ui/card";

import { listingDetailModel } from "../lib/listing-detail-model";
import type { ListingDetailTranslate, PublicListing } from "../types";

/** The id of the section's first heading, which names the section. */
const TITLE_ID = "listing-checks-title";

/** The four points 43Space did not check, in the brief's order (BR-4). */
const UNCHECKED = ["ownership", "condition", "availability", "broker"] as const;

/**
 * Group 8 of a listing page (listing-detail E07-S3 spec E07S3-D13, 6.2; BR-4, BR-5): what 43Space checked (KT-1 only
 * while a reviewed visit holds, then KT-2 and KT-3), the four points it did not check, and the warning. Plain text in
 * neutral colours: no badge, tick, icon or success tone, and every date dd/MM/yyyy.
 */
export function ListingChecksSection({ listing, t }: { listing: PublicListing; t: ListingDetailTranslate }) {
  const model = listingDetailModel(listing, t);
  const checked = [model.surveyedLineOrNull, model.agreementLine, model.confirmedLine].filter(
    (line): line is string => line !== null,
  );
  return (
    <section aria-labelledby={TITLE_ID}>
      <Card padding="lg">
        <h2 id={TITLE_ID} className="text-title font-semibold text-ink">
          {t("checks.title")}
        </h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-body text-ink">
          {checked.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <h2 className="mt-6 text-title font-semibold text-ink">{t("checks.uncheckedTitle")}</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-body text-ink">
          {UNCHECKED.map((point) => (
            <li key={point}>{t(`checks.unchecked.${point}`)}</li>
          ))}
        </ul>
        <h2 className="mt-6 text-title font-semibold text-ink">{t("checks.warningTitle")}</h2>
        <p className="mt-3 text-body text-ink">{t("checks.warning")}</p>
      </Card>
    </section>
  );
}
